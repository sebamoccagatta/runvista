import { QuotaExceededError } from '../../security/quotas.js';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';

import {
  createRunPokemonSchema,
  moveRunPokemonSchema,
  runPokemonIdParamsSchema,
  runPokemonParamsSchema,
  updateRunPokemonSchema,
} from './run-pokemon.schemas.js';

import { overlayEventBus } from '../run-overlays/overlay-events.js';
import { IdConflictError } from '../runs/id-conflict.js';

import {
  InvalidPokemonVarietyError,
  TeamSlotOccupiedError,
  type RunPokemonService,
} from './run-pokemon.service.js';

type PokemonOperations = Pick<RunPokemonService, 'list' | 'create' | 'update' | 'move'>;

export interface RunPokemonRoutesDependencies {
  service: PokemonOperations;
  resolveActorId: (request: FastifyRequest) => string | null | Promise<string | null>;
  /**
   * Se llama después de guardar un cambio autorizado que puede alterar el equipo. Publica en
   * OBS solo si lo visible cambió, sin volver a mirar los permisos de quien lo hizo: nunca
   * debe llamarse por un pedido rechazado. Sin esta dependencia, el equipo no se publica solo.
   */
  onTeamMayHaveChanged?: (runId: string) => Promise<void>;
}

export function createRunPokemonRoutes({
  service,
  resolveActorId,
  onTeamMayHaveChanged,
}: RunPokemonRoutesDependencies): FastifyPluginAsync {
  return async function runPokemonRoutes(app) {
    // Un fallo al publicar no debe romper la acción del usuario: el cambio ya se guardó.
    async function syncOverlay(request: FastifyRequest, runId: string) {
      if (!onTeamMayHaveChanged) {
        return;
      }

      try {
        await onTeamMayHaveChanged(runId);
      } catch (error) {
        request.log.error({ err: error }, 'Automatic team publication failed');
      }
    }

    app.addHook('preHandler', async (request, reply) => {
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

    app.get('/api/runs/:runId/pokemon', async (request, reply) => {
      const params = runPokemonParamsSchema.safeParse(request.params);

      if (!params.success) {
        return reply.code(400).send({
          error: 'INVALID_RUN_ID',
        });
      }

      const result = await service.list(request.actorId!, params.data.runId);

      if (!result.found) {
        return reply.code(404).send({
          error: 'RUN_NOT_FOUND',
        });
      }

      return reply.code(200).send({
        pokemon: result.pokemon,
      });
    });

    app.post('/api/runs/:runId/pokemon', async (request, reply) => {
      const params = runPokemonParamsSchema.safeParse(request.params);

      const body = createRunPokemonSchema.safeParse(request.body);

      if (!params.success || !body.success) {
        return reply.code(400).send({
          error: 'VALIDATION_ERROR',
          details: [
            ...(!params.success ? params.error.issues : []),
            ...(!body.success ? body.error.issues : []),
          ],
        });
      }

      try {
        const result = await service.create(request.actorId!, params.data.runId, body.data);

        if (!result.found) {
          return reply.code(404).send({
            error: 'RUN_NOT_FOUND',
          });
        }

        // También si ya existía: la primera respuesta pudo perderse antes de avisar y publicar.
        overlayEventBus.notifyPokemon(params.data.runId);

        await syncOverlay(request, params.data.runId);

        return reply.code(result.created ? 201 : 200).send({
          pokemon: result.pokemon,
        });
      } catch (error) {
        if (error instanceof IdConflictError) {
          return reply.code(409).send({ error: 'ID_CONFLICT' });
        }

        if (error instanceof TeamSlotOccupiedError) {
          return reply.code(409).send({
            error: 'TEAM_SLOT_OCCUPIED',
          });
        }

        if (error instanceof QuotaExceededError) {
          return reply.code(409).send({
            error: 'QUOTA_EXCEEDED',
            resource: error.resource,
            limit: error.limit,
          });
        }

        throw error;
      }
    });

    app.patch('/api/runs/:runId/pokemon/:pokemonId', async (request, reply) => {
      const params = runPokemonIdParamsSchema.safeParse(request.params);

      const body = updateRunPokemonSchema.safeParse(request.body);

      if (!params.success || !body.success) {
        return reply.code(400).send({
          error: 'VALIDATION_ERROR',
          details: [
            ...(!params.success ? params.error.issues : []),
            ...(!body.success ? body.error.issues : []),
          ],
        });
      }

      try {
        const result = await service.update(
          request.actorId!,
          params.data.runId,
          params.data.pokemonId,
          body.data,
        );

        if (!result.found) {
          return reply.code(404).send({
            error: 'POKEMON_NOT_FOUND',
          });
        }

        overlayEventBus.notifyPokemon(params.data.runId);

        await syncOverlay(request, params.data.runId);

        return reply.code(200).send({
          pokemon: result.pokemon,
        });
      } catch (error) {
        if (error instanceof InvalidPokemonVarietyError) {
          return reply.code(400).send({
            error: 'INVALID_POKEMON_VARIETY',
            message: error.message,
          });
        }

        throw error;
      }
    });

    app.patch('/api/runs/:runId/pokemon/:pokemonId/move', async (request, reply) => {
      const params = runPokemonIdParamsSchema.safeParse(request.params);

      const body = moveRunPokemonSchema.safeParse(request.body);

      if (!params.success || !body.success) {
        return reply.code(400).send({
          error: 'VALIDATION_ERROR',
          details: [
            ...(!params.success ? params.error.issues : []),
            ...(!body.success ? body.error.issues : []),
          ],
        });
      }

      try {
        const result = await service.move(
          request.actorId!,
          params.data.runId,
          params.data.pokemonId,
          body.data,
        );

        if (!result.found) {
          return reply.code(404).send({
            error: 'POKEMON_NOT_FOUND',
          });
        }

        overlayEventBus.notifyPokemon(params.data.runId);

        await syncOverlay(request, params.data.runId);

        return reply.code(200).send({
          pokemon: result.pokemon,
        });
      } catch (error) {
        if (error instanceof TeamSlotOccupiedError) {
          return reply.code(409).send({
            error: 'TEAM_SLOT_OCCUPIED',
          });
        }

        throw error;
      }
    });
  };
}
