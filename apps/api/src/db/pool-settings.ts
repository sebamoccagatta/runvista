export interface DatabasePoolEnvironment {
  DATABASE_POOL_MAX?: string;
  DATABASE_POOL_IDLE_TIMEOUT_MS?: string;
  DATABASE_POOL_CONNECTION_TIMEOUT_MS?: string;
}

/** Subconjunto de `pg.PoolConfig` que se ajusta para Neon. */
export interface DatabasePoolSettings {
  max: number;
  idleTimeoutMillis: number;
  connectionTimeoutMillis: number;
}

// Neon Free: una sola instancia de 512 MB detrás del pooler de Neon (PgBouncer). Pocas
// conexiones alcanzan; el pooler multiplexa del otro lado.
const DEFAULT_POOL_MAX = 5;
// Las conexiones ociosas se cierran rápido para no retener al pooler sin necesidad. Neon
// suspende el compute por inactividad (scale-to-zero); la API no hace consultas
// periódicas (ni el health check ni los heartbeats SSE tocan la base), así que sin
// tráfico real no hay nada que lo mantenga despierto.
const DEFAULT_IDLE_TIMEOUT_MS = 10_000;
// Tras un scale-to-zero, el primer connect espera a que el compute arranque (segundos).
const DEFAULT_CONNECTION_TIMEOUT_MS = 15_000;

function parseBoundedInteger(
  name: string,
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const value = raw?.trim();

  if (value === undefined || value === '') {
    return fallback;
  }

  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }

  return Number(value);
}

export function resolveDatabasePoolSettings(env: DatabasePoolEnvironment): DatabasePoolSettings {
  return {
    max: parseBoundedInteger('DATABASE_POOL_MAX', env.DATABASE_POOL_MAX, DEFAULT_POOL_MAX, 1, 50),
    idleTimeoutMillis: parseBoundedInteger(
      'DATABASE_POOL_IDLE_TIMEOUT_MS',
      env.DATABASE_POOL_IDLE_TIMEOUT_MS,
      DEFAULT_IDLE_TIMEOUT_MS,
      1_000,
      600_000,
    ),
    connectionTimeoutMillis: parseBoundedInteger(
      'DATABASE_POOL_CONNECTION_TIMEOUT_MS',
      env.DATABASE_POOL_CONNECTION_TIMEOUT_MS,
      DEFAULT_CONNECTION_TIMEOUT_MS,
      1_000,
      120_000,
    ),
  };
}
