// Protección de los scripts que escriben en PostgreSQL. Es pura a propósito: no importa Prisma
// ni abre conexiones, así que rechaza una configuración insegura antes de tocar la red.

export interface TestDatabaseEnvironment {
  NODE_ENV?: string | undefined;
  TEST_DATABASE_URL?: string | undefined;
}

export interface TestDatabaseState {
  database: string;
  comment: string | null;
  tables: number;
}

/** Comentario de la base que la identifica como descartable. Vive en el servidor, no en la URL. */
export const TEST_DATABASE_MARKER = 'runvista:disposable-test-database';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const TEST_DATABASE_NAME = /^runvista_test(?:_[a-z0-9]+)*$/;

export class UnsafeTestDatabaseError extends Error {
  constructor(reason: string) {
    // Los mensajes no incluyen la URL: puede llevar una contraseña.
    super(`Unsafe test database: ${reason}`);
    this.name = 'UnsafeTestDatabaseError';
  }
}

/**
 * Devuelve la URL de pruebas o lanza. No usa `DATABASE_URL` como alternativa: esa variable apunta
 * a la base de la aplicación, y no hay ninguna opción para saltear las comprobaciones.
 */
export function resolveTestDatabaseUrl(env: TestDatabaseEnvironment): string {
  if (env.NODE_ENV?.trim().toLowerCase() === 'production') {
    throw new UnsafeTestDatabaseError('NODE_ENV is production');
  }

  const raw = env.TEST_DATABASE_URL;

  if (!raw) {
    throw new UnsafeTestDatabaseError('TEST_DATABASE_URL is required');
  }

  let url: URL;

  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeTestDatabaseError('TEST_DATABASE_URL is not a valid URL');
  }

  if (raw !== raw.trim() || !['postgresql:', 'postgres:'].includes(url.protocol)) {
    throw new UnsafeTestDatabaseError('TEST_DATABASE_URL must be a postgresql:// URL');
  }

  // `pg` da prioridad a los parámetros: con `?host=` se conecta a otro servidor aunque la URL
  // diga localhost.
  if (raw.includes('?') || raw.includes('#')) {
    throw new UnsafeTestDatabaseError('TEST_DATABASE_URL must not have parameters');
  }

  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    throw new UnsafeTestDatabaseError('the host must be localhost, 127.0.0.1 or [::1]');
  }

  // Lo que falte en la URL, `pg` lo completa con PGPORT, PGUSER, etc.
  if (!url.port || !url.username || !url.password) {
    throw new UnsafeTestDatabaseError('the port, user and password must be explicit');
  }

  if (!TEST_DATABASE_NAME.test(url.pathname.slice(1))) {
    throw new UnsafeTestDatabaseError('the database name must be runvista_test or runvista_test_*');
  }

  return raw;
}

export function testDatabaseName(databaseUrl: string): string {
  return new URL(databaseUrl).pathname.slice(1);
}

/**
 * Comprueba el servidor al que se llegó de verdad. Un túnel hace que una base remota parezca
 * local, pero no le agrega la marca.
 */
export function assertMarkedTestDatabase(databaseUrl: string, state: TestDatabaseState): void {
  if (state.database !== testDatabaseName(databaseUrl)) {
    throw new UnsafeTestDatabaseError('connected to a different database than the requested one');
  }

  if (state.comment !== TEST_DATABASE_MARKER) {
    throw new UnsafeTestDatabaseError(
      'the database is not marked as disposable; run pnpm test:integration on an empty one',
    );
  }
}

/** Indica si hay que marcar la base. Solo se puede marcar una vacía: nunca una con datos. */
export function needsTestDatabaseMarker(databaseUrl: string, state: TestDatabaseState): boolean {
  if (
    state.database === testDatabaseName(databaseUrl) &&
    state.comment === null &&
    state.tables === 0
  ) {
    return true;
  }

  assertMarkedTestDatabase(databaseUrl, state);

  return false;
}
