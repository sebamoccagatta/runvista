export interface ServerSecurityConfig {
  frontendOrigin: string;
  allowedOrigins: string[];
}

export interface ServerSecurityEnvironment {
  NODE_ENV?: string;
  FRONTEND_ORIGIN?: string;
  PORT?: string;
  TRUST_PROXY?: string;
  RUN_WRITES_PAUSED?: string;
}

const MAX_TRUSTED_PROXIES = 5;

/**
 * Cuántos proxies de confianza hay delante de la API (`TRUST_PROXY`). De esto depende la
 * IP que ven el rate limiting y los cupos de conexión: si se declara de menos, todos los
 * clientes comparten la IP del proxy; si se declara de más, un cliente puede falsificar
 * su IP con `X-Forwarded-For`.
 *
 * En producción es obligatorio declararlo (`0` si la API recibe tráfico directo), para que
 * no quede un valor equivocado por omisión.
 */
export function resolveTrustProxy(env: ServerSecurityEnvironment): number {
  const raw = env.TRUST_PROXY?.trim();

  if (raw === undefined || raw === '') {
    if (env.NODE_ENV === 'production') {
      throw new Error(
        'TRUST_PROXY is required in production: number of proxies in front of the API (0 if none)',
      );
    }

    return 0;
  }

  if (!/^\d+$/.test(raw) || Number(raw) > MAX_TRUSTED_PROXIES) {
    throw new Error(`TRUST_PROXY must be an integer between 0 and ${MAX_TRUSTED_PROXIES}`);
  }

  return Number(raw);
}

/**
 * Pausa de escrituras (`RUN_WRITES_PAUSED`), desactivada si no se declara. Solo admite `true` o
 * `false`: con un `1` o un `TRUE` ignorados, alguien creería que las escrituras están frenadas.
 */
export function resolveWritesPaused(env: ServerSecurityEnvironment): boolean {
  const raw = env.RUN_WRITES_PAUSED;

  if (raw !== undefined && raw !== 'true' && raw !== 'false') {
    throw new Error('RUN_WRITES_PAUSED must be exactly "true" or "false"');
  }

  return raw === 'true';
}

function parseOrigin(value: string): URL {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error('FRONTEND_ORIGIN must be a valid URL');
  }

  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/'
  ) {
    throw new Error('FRONTEND_ORIGIN must be a URL origin');
  }

  return url;
}

export function resolveServerSecurityConfig(
  env: ServerSecurityEnvironment,
  port: number,
): ServerSecurityConfig {
  const production = env.NODE_ENV === 'production';

  if (production && !env.FRONTEND_ORIGIN) {
    throw new Error('FRONTEND_ORIGIN is required in production');
  }

  const frontendUrl = parseOrigin(env.FRONTEND_ORIGIN ?? 'http://localhost:5173');

  if (production && frontendUrl.protocol !== 'https:') {
    throw new Error('FRONTEND_ORIGIN must use HTTPS in production');
  }

  if (production && ['localhost', '127.0.0.1', '[::1]'].includes(frontendUrl.hostname)) {
    throw new Error('FRONTEND_ORIGIN cannot use localhost in production');
  }

  const frontendOrigin = frontendUrl.origin;

  const allowedOrigins = production
    ? [frontendOrigin]
    : [frontendOrigin, `http://localhost:${port}`];

  return {
    frontendOrigin,
    allowedOrigins: [...new Set(allowedOrigins)],
  };
}
