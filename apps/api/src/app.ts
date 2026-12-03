import Fastify from 'fastify';

import { createAuthRoutes, type AuthRoutesOptions } from './modules/auth/auth.routes.js';

import { createRunRoutes, type RunRoutesDependencies } from './modules/runs/run.routes.js';

import {
  createRunEventsRoutes,
  type RunEventsRoutesDependencies,
} from './modules/runs/run-events.routes.js';

import {
  createRunConfigurationRoutes,
  type RunConfigurationRoutesDependencies,
} from './modules/run-configuration/run-configuration.routes.js';

import {
  createRunBadgeRoutes,
  type RunBadgeRoutesDependencies,
} from './modules/run-badges/run-badge.routes.js';

import {
  createRunCollaboratorRoutes,
  type RunCollaboratorRoutesDependencies,
} from './modules/run-collaborators/run-collaborator.routes.js';

import {
  createRunPokemonRoutes,
  type RunPokemonRoutesDependencies,
} from './modules/run-pokemon/run-pokemon.routes.js';

import {
  createRunPokemonPublicationRoutes,
  type RunPokemonPublicationRoutesDependencies,
} from './modules/run-pokemon/run-pokemon-publication.routes.js';

import {
  createRunOverlayRoutes,
  type RunOverlayRoutesDependencies,
} from './modules/run-overlays/run-overlay.routes.js';

import {
  createObsOverlayAccessRoutes,
  createPublicObsOverlayRoutes,
  type ObsOverlayRoutesDependencies,
} from './modules/run-overlays/obs-overlay.routes.js';

import { createCorsHook } from './security/cors.js';
import { securityErrorHandler } from './security/error-handler.js';
import { createRateLimitHook, type RateLimitOptions } from './security/rate-limit.js';
import {
  createSecurityHeadersHook,
  type SecurityHeadersOptions,
} from './security/security-headers.js';

export interface BuildAppOptions {
  auth?: AuthRoutesOptions;
  runs?: RunRoutesDependencies;
  runEvents?: RunEventsRoutesDependencies;
  runConfiguration?: RunConfigurationRoutesDependencies;
  runBadges?: RunBadgeRoutesDependencies;
  runCollaborators?: RunCollaboratorRoutesDependencies;
  runPokemon?: RunPokemonRoutesDependencies;
  pokemonPublication?: RunPokemonPublicationRoutesDependencies;
  runOverlays?: RunOverlayRoutesDependencies;
  obsOverlays?: ObsOverlayRoutesDependencies;
  allowedOrigins?: readonly string[];
  /**
   * Límite de solicitudes por IP. Sin esta opción no se limita nada (como en las pruebas);
   * el servidor real siempre la activa.
   */
  rateLimit?: RateLimitOptions;
  /**
   * Cuántos proxies de confianza hay delante de la API. Define de dónde sale la IP real
   * del cliente: sin esto, detrás de un proxy todos compartirían la misma IP.
   */
  trustProxy?: boolean | number;
  /** Headers de seguridad comunes a todas las respuestas (HSTS solo en producción). */
  securityHeaders?: SecurityHeadersOptions;
  /** Destino de los logs. Por defecto, stdout. Las pruebas lo usan para verificar qué se registra. */
  logStream?: NodeJS.WritableStream;
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Fastify ignora `trustProxy` cuando es un número: `request.ip` seguiría siendo la del
 * proxy y todos los clientes compartirían el mismo contador de límites. La forma de
 * función sí lo respeta, así que "N proxies" se traduce a "confiar en los primeros N saltos".
 */
function toTrustProxySetting(
  value: boolean | number,
): boolean | ((address: string, hop: number) => boolean) {
  if (typeof value === 'number') {
    return value > 0 ? (_address, hop) => hop < value : false;
  }

  return value;
}

function safeLogPath(url: string): string {
  const path = url.split('?')[0] ?? '';

  if (path.startsWith('/api/obs/overlays/')) {
    return '/api/obs/overlays/[REDACTED]';
  }

  // El enlace de invitación es un secreto de un solo uso: no se registra.
  if (path.startsWith('/api/invitations/')) {
    return '/api/invitations/[REDACTED]';
  }

  return path;
}

export function buildApp(options: BuildAppOptions = {}) {
  const app = Fastify({
    ...(options.trustProxy !== undefined && {
      trustProxy: toTrustProxySetting(options.trustProxy),
    }),

    logger: {
      level: 'info',
      ...(options.logStream && { stream: options.logStream }),

      serializers: {
        req(request) {
          return {
            method: request.method,
            path: safeLogPath(request.url),
          };
        },
      },

      redact: {
        paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
        censor: '[REDACTED]',
      },
    },
  });

  // CORS va primero: así también un 429 o un 403 llevan los headers y el frontend en otro
  // origen puede leer el motivo en vez de ver un error de red opaco.
  if (options.allowedOrigins) {
    app.addHook('onRequest', createCorsHook({ allowedOrigins: options.allowedOrigins }));
  }

  if (options.rateLimit) {
    app.addHook('onRequest', createRateLimitHook(options.rateLimit));
  }

  app.setErrorHandler(securityErrorHandler);

  // El 404 por defecto de Fastify registra `Route GET:<url> not found` y repite la URL cruda
  // en el cuerpo: con tokens de OBS o de invitación, y con el query de OAuth. Este handler
  // responde lo mismo en código y forma, sin la URL.
  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).send({
      message: 'Route not found',
      error: 'Not Found',
      statusCode: 404,
    });
  });

  app.addHook('onSend', createSecurityHeadersHook(options.securityHeaders));

  // Toda escritura exige un Origin permitido, sin mirar la ruta. Decidir por la URL cruda
  // dejaba pasar rutas codificadas (`/api/%72uns`), que Fastify decodifica al enrutar.
  app.addHook('onRequest', async (request, reply) => {
    if (!WRITE_METHODS.has(request.method)) {
      return;
    }

    const origin = request.headers.origin;

    if (!origin || !options.allowedOrigins?.includes(origin)) {
      return reply.code(403).send({
        error: 'INVALID_REQUEST_ORIGIN',
      });
    }
  });

  app.get('/api/health', async () => ({
    status: 'ok',
    service: 'runvista-api',
  }));

  if (options.auth) {
    app.register(createAuthRoutes(options.auth));
  }

  if (options.runs) {
    app.register(createRunRoutes(options.runs));
  }

  if (options.runEvents) {
    app.register(createRunEventsRoutes(options.runEvents));
  }

  if (options.runConfiguration) {
    app.register(createRunConfigurationRoutes(options.runConfiguration));
  }

  if (options.runBadges) {
    app.register(createRunBadgeRoutes(options.runBadges));
  }

  if (options.runCollaborators) {
    app.register(createRunCollaboratorRoutes(options.runCollaborators));
  }

  if (options.runPokemon) {
    app.register(createRunPokemonRoutes(options.runPokemon));
  }

  if (options.pokemonPublication) {
    app.register(createRunPokemonPublicationRoutes(options.pokemonPublication));
  }

  if (options.runOverlays) {
    app.register(createRunOverlayRoutes(options.runOverlays));
  }

  if (options.obsOverlays) {
    app.register(createObsOverlayAccessRoutes(options.obsOverlays));

    app.register(createPublicObsOverlayRoutes(options.obsOverlays));
  }

  return app;
}
