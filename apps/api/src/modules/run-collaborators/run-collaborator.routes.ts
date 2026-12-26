import type { FastifyPluginAsync, FastifyRequest } from 'fastify';

import { overlayEventBus } from '../run-overlays/overlay-events.js';

import {
  collaboratorParamsSchema,
  collaboratorRunParamsSchema,
  invitationParamsSchema,
  invitationTokenParamsSchema,
} from './run-collaborator.schemas.js';

import type { RunCollaboratorService } from './run-collaborator.service.js';

type CollaboratorOperations = Pick<
  RunCollaboratorService,
  | 'createInvitation'
  | 'list'
  | 'revokeInvitation'
  | 'removeCollaborator'
  | 'leave'
  | 'preview'
  | 'accept'
>;

export interface RunCollaboratorRoutesDependencies {
  service: CollaboratorOperations;
  resolveActorId: (request: FastifyRequest) => string | null | Promise<string | null>;
}

export function createRunCollaboratorRoutes({
  service,
  resolveActorId,
}: RunCollaboratorRoutesDependencies): FastifyPluginAsync {
  return async function runCollaboratorRoutes(app) {
    app.addHook('preHandler', async (request, reply) => {
      // Las respuestas llevan enlaces de un solo uso: nada se guarda en caché.
      reply.header('Cache-Control', 'no-store');

      const actorId = await resolveActorId(request);

      if (!actorId) {
        return reply.code(401).send({
          error: 'UNAUTHORIZED',
          message: 'Authentication required',
        });
      }

      request.actorId = actorId;
    });

    app.post('/api/runs/:runId/invitations', async (request, reply) => {
      const params = collaboratorRunParamsSchema.safeParse(request.params);

      if (!params.success) {
        return reply.code(400).send({ error: 'INVALID_RUN_ID' });
      }

      const result = await service.createInvitation(request.actorId!, params.data.runId);

      switch (result.status) {
        case 'RUN_NOT_FOUND':
          return reply.code(404).send({ error: 'RUN_NOT_FOUND' });
        case 'RUN_FULL':
          return reply.code(409).send({ error: 'RUN_FULL' });
        case 'TOO_MANY_INVITATIONS':
          return reply.code(409).send({ error: 'TOO_MANY_INVITATIONS' });
        case 'CREATED':
          return reply.code(201).send({
            invitationId: result.invitation.id,
            token: result.token,
            expiresAt: result.invitation.expiresAt,
          });
      }
    });

    app.get('/api/runs/:runId/collaborators', async (request, reply) => {
      const params = collaboratorRunParamsSchema.safeParse(request.params);

      if (!params.success) {
        return reply.code(400).send({ error: 'INVALID_RUN_ID' });
      }

      const result = await service.list(request.actorId!, params.data.runId);

      if (!result.found) {
        return reply.code(404).send({ error: 'RUN_NOT_FOUND' });
      }

      return reply.code(200).send({
        collaborators: result.collaborators,
        invitations: result.invitations,
      });
    });

    app.delete('/api/runs/:runId/invitations/:invitationId', async (request, reply) => {
      const params = invitationParamsSchema.safeParse(request.params);

      if (!params.success) {
        return reply.code(400).send({ error: 'VALIDATION_ERROR' });
      }

      const revoked = await service.revokeInvitation(
        request.actorId!,
        params.data.runId,
        params.data.invitationId,
      );

      if (!revoked) {
        return reply.code(404).send({ error: 'INVITATION_NOT_FOUND' });
      }

      return reply.code(204).send();
    });

    app.delete('/api/runs/:runId/collaborators/:userId', async (request, reply) => {
      const params = collaboratorParamsSchema.safeParse(request.params);

      if (!params.success) {
        return reply.code(400).send({ error: 'VALIDATION_ERROR' });
      }

      const removed = await service.removeCollaborator(
        request.actorId!,
        params.data.runId,
        params.data.userId,
      );

      if (!removed) {
        return reply.code(404).send({ error: 'COLLABORATOR_NOT_FOUND' });
      }

      // Si la persona tenía la partida abierta, se le cierra el canal en vivo.
      overlayEventBus.removeMember(params.data.runId, params.data.userId);

      return reply.code(204).send();
    });

    app.post('/api/runs/:runId/leave', async (request, reply) => {
      const params = collaboratorRunParamsSchema.safeParse(request.params);

      if (!params.success) {
        return reply.code(400).send({ error: 'INVALID_RUN_ID' });
      }

      const left = await service.leave(request.actorId!, params.data.runId);

      if (!left) {
        return reply.code(404).send({ error: 'RUN_NOT_FOUND' });
      }

      // Igual que al expulsar a alguien: sus pestañas abiertas dejan de recibir avisos.
      overlayEventBus.removeMember(params.data.runId, request.actorId!);

      return reply.code(204).send();
    });

    app.get('/api/invitations/:token', async (request, reply) => {
      const params = invitationTokenParamsSchema.safeParse(request.params);

      const preview = params.success ? await service.preview(params.data.token) : null;

      if (!preview) {
        return reply.code(404).send({ error: 'INVITATION_INVALID' });
      }

      return reply.code(200).send(preview);
    });

    app.post('/api/invitations/:token/accept', async (request, reply) => {
      const params = invitationTokenParamsSchema.safeParse(request.params);

      if (!params.success) {
        return reply.code(404).send({ error: 'INVITATION_INVALID' });
      }

      const result = await service.accept(request.actorId!, params.data.token);

      switch (result.status) {
        case 'INVALID':
          return reply.code(404).send({ error: 'INVITATION_INVALID' });
        case 'ALREADY_MEMBER':
          return reply.code(409).send({ error: 'ALREADY_MEMBER' });
        case 'RUN_FULL':
          return reply.code(409).send({ error: 'RUN_FULL' });
        case 'ACCEPTED':
          return reply.code(200).send({ runId: result.runId });
      }
    });
  };
}
