import type { FastifyReply, FastifyRequest } from 'fastify';

export interface SecurityHeadersOptions {
  /**
   * Agrega `Strict-Transport-Security`. Solo tiene sentido cuando la API se sirve por HTTPS
   * (producción); en desarrollo con HTTP el navegador lo ignora, pero no aporta nada.
   */
  hsts?: boolean;
}

const HSTS_VALUE = 'max-age=31536000';

/**
 * La API solo devuelve JSON y eventos SSE: nada de eso debe interpretarse como HTML,
 * enmarcarse, ni guardarse en cachés compartidas. Una ruta puede fijar su propio
 * `Cache-Control` y se respeta.
 */
export function createSecurityHeadersHook(options: SecurityHeadersOptions = {}) {
  return async function securityHeaders(
    _request: FastifyRequest,
    reply: FastifyReply,
    payload: unknown,
  ): Promise<unknown> {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    reply.header('Cross-Origin-Opener-Policy', 'same-origin');

    if (!reply.hasHeader('Cache-Control')) {
      reply.header('Cache-Control', 'no-store');
    }

    if (options.hsts) {
      reply.header('Strict-Transport-Security', HSTS_VALUE);
    }

    return payload;
  };
}
