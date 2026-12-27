import type { FastifyReply, FastifyRequest } from 'fastify';

export interface CorsOptions {
  /** Orígenes exactos que pueden leer respuestas con credenciales. Sin comodines. */
  allowedOrigins: readonly string[];
}

const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE';
const ALLOWED_HEADERS = 'Content-Type';
// Sin esto, el navegador no deja que el frontend lea cuánto esperar tras un 429 o un 503.
const EXPOSED_HEADERS = 'Retry-After';
const PREFLIGHT_MAX_AGE_SECONDS = 600;

/**
 * CORS para el frontend servido desde otro origen (Netlify -> API en Northflank).
 *
 * - Solo se responde a orígenes de la lista, comparados de forma exacta. Un origen
 *   desconocido no recibe ningún header CORS: el navegador bloquea la lectura.
 * - `Access-Control-Allow-Credentials` permite enviar la cookie de sesión. Nunca se usa
 *   `*`, que el navegador rechaza con credenciales y abriría la API a cualquier sitio.
 * - Los headers se fijan en la respuesta cruda de Node: los canales SSE toman la respuesta
 *   con `reply.hijack()` y no pasan por los hooks `onSend`, pero Node combina estos
 *   headers con los de `writeHead`.
 *
 * CORS no reemplaza la protección CSRF: toda escritura sigue exigiendo un `Origin`
 * permitido (hook en `app.ts`), y las cookies son `SameSite=Lax`.
 */
export function createCorsHook({ allowedOrigins }: CorsOptions) {
  const allowed = new Set(allowedOrigins);

  return async function cors(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const origin = request.headers.origin;
    const isAllowed = typeof origin === 'string' && allowed.has(origin);

    // La respuesta depende del Origin: una caché no debe servirla a otro sitio.
    reply.raw.setHeader('Vary', 'Origin');

    if (isAllowed) {
      reply.raw.setHeader('Access-Control-Allow-Origin', origin);
      reply.raw.setHeader('Access-Control-Allow-Credentials', 'true');
      reply.raw.setHeader('Access-Control-Expose-Headers', EXPOSED_HEADERS);
    }

    const isPreflight =
      request.method === 'OPTIONS' &&
      request.headers['access-control-request-method'] !== undefined;

    if (!isPreflight) {
      return;
    }

    if (!isAllowed) {
      return reply.code(403).header('Cache-Control', 'no-store').send({
        error: 'INVALID_REQUEST_ORIGIN',
      });
    }

    reply.raw.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS);
    reply.raw.setHeader('Access-Control-Allow-Headers', ALLOWED_HEADERS);
    reply.raw.setHeader('Access-Control-Max-Age', String(PREFLIGHT_MAX_AGE_SECONDS));

    return reply.code(204).send();
  };
}
