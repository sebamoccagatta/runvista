import type { FastifyPluginAsync, FastifyRequest } from 'fastify';

import { z } from 'zod';

import { streamConnectionLimiter } from '../../security/connection-limit.js';
import { overlayEventBus } from '../run-overlays/overlay-events.js';
import { createOverlayStream } from '../run-overlays/overlay-stream.js';
import { OVERLAY_STREAM_CONFIG } from '../run-overlays/overlay-stream.config.js';

import type { RunService } from './run.service.js';

type RunEventsOperations = Pick<RunService, 'canView'>;

export interface RunEventsRoutesDependencies {
  service: RunEventsOperations;
  resolveActorId: (request: FastifyRequest) => string | null | Promise<string | null>;
}

const paramsSchema = z.strictObject({
  runId: z.uuid(),
});

/**
 * Canal en vivo para quienes tienen la partida abierta (dueño y colaboradores). Avisa
 * cuando otra persona cambia los Pokémon o las medallas, para que la página se actualice
 * sin recargar. No lleva datos: el cliente vuelve a pedir lo que necesita, con su sesión.
 */
export function createRunEventsRoutes({
  service,
  resolveActorId,
}: RunEventsRoutesDependencies): FastifyPluginAsync {
  return async function runEventsRoutes(app) {
    let closing = false;

    app.addHook('preClose', async () => {
      closing = true;
      overlayEventBus.shutdown();
    });

    app.get('/api/runs/:runId/events', async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      reply.header('X-Content-Type-Options', 'nosniff');

      const actorId = await resolveActorId(request);

      if (!actorId) {
        return reply.code(401).send({
          error: 'UNAUTHORIZED',
          message: 'Authentication required',
        });
      }

      const params = paramsSchema.safeParse(request.params);

      // Un run inexistente y uno ajeno responden igual.
      if (!params.success || !(await service.canView(actorId, params.data.runId))) {
        return reply.code(404).send({
          error: 'RUN_NOT_FOUND',
        });
      }

      const { runId } = params.data;

      // Se comprueba después de validar: el servidor pudo empezar a cerrarse mientras tanto
      // y ese aviso ya pasó. Un stream abierto ahora no se enteraría y trabaría el cierre.
      if (closing) {
        reply.header('Connection', 'close');
        reply.header('Retry-After', String(OVERLAY_STREAM_CONFIG.retryAfterSeconds));

        return reply.code(503).send({
          error: 'SERVER_SHUTTING_DOWN',
        });
      }

      if (
        overlayEventBus.getMemberSubscriberCount(runId) >=
          OVERLAY_STREAM_CONFIG.maxMemberConnectionsPerRun ||
        overlayEventBus.getTotalMemberSubscriberCount() >=
          OVERLAY_STREAM_CONFIG.maxMemberConnectionsTotal
      ) {
        reply.header('Retry-After', String(OVERLAY_STREAM_CONFIG.retryAfterSeconds));

        return reply.code(503).send({
          error: 'RUN_EVENTS_CONNECTION_LIMIT',
        });
      }

      // Tope por usuario y por IP, para que una sola cuenta no ocupe el cupo de todos.
      const releaseConnection = streamConnectionLimiter.tryAcquire([
        [`ip:${request.ip}`, OVERLAY_STREAM_CONFIG.maxConnectionsPerIp],
        [`member:${actorId}`, OVERLAY_STREAM_CONFIG.maxMemberConnectionsPerUser],
      ]);

      if (!releaseConnection) {
        reply.header('Retry-After', String(OVERLAY_STREAM_CONFIG.retryAfterSeconds));

        return reply.code(429).send({
          error: 'RUN_EVENTS_CONNECTION_LIMIT',
        });
      }

      reply.hijack();

      // Desde acá el stream es dueño del cupo: lo libera al cerrarse.
      const stream = createOverlayStream({
        response: reply.raw,
        runId,
        actorId,
        onClose: releaseConnection,
      });

      if (stream.isClosed()) {
        return;
      }

      try {
        reply.raw.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',

          'Cache-Control': 'no-cache, no-store, no-transform',

          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
          'X-Content-Type-Options': 'nosniff',
        });

        // Volvemos a validar después de suscribirnos: si le quitaron el acceso justo
        // en el medio, la conexión no queda abierta.
        const stillAllowed = await service.canView(actorId, runId);

        if (stream.isClosed()) {
          return;
        }

        if (!stillAllowed) {
          stream.revoke();
          return;
        }

        stream.sendConnected();
      } catch {
        // La respuesta ya es SSE: no se puede devolver un error HTTP convencional.
        stream.close();
      }
    });
  };
}
