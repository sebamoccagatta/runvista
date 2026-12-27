import { createPrismaClient, type DatabaseClient } from './prisma.js';
import {
  assertMarkedTestDatabase,
  needsTestDatabaseMarker,
  resolveTestDatabaseUrl,
  TEST_DATABASE_MARKER,
  testDatabaseName,
  type TestDatabaseState,
} from './test-database.js';

async function readState(prisma: DatabaseClient): Promise<TestDatabaseState> {
  const [state] = await prisma.$queryRaw<TestDatabaseState[]>`
    SELECT
      current_database()::text AS "database",
      shobj_description(d.oid, 'pg_database') AS "comment",
      (
        SELECT count(*)::int
        FROM pg_tables
        WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
      ) AS "tables"
    FROM pg_database d
    WHERE d.datname = current_database()
  `;

  if (!state) {
    throw new Error('Could not read the test database state');
  }

  return state;
}

/**
 * Única forma de conectar un script de integración. Valida la configuración antes de conectar y
 * la marca del servidor antes de devolver el cliente, que es cuando se puede empezar a escribir.
 */
export async function openTestDatabase(): Promise<DatabaseClient> {
  const databaseUrl = resolveTestDatabaseUrl(process.env);
  const prisma = createPrismaClient(databaseUrl);

  try {
    assertMarkedTestDatabase(databaseUrl, await readState(prisma));
  } catch (error) {
    await prisma.$disconnect();
    throw error;
  }

  return prisma;
}

/** Marca como descartable una base de pruebas vacía. Lo usa solo el ejecutor de integraciones. */
export async function prepareTestDatabase(): Promise<'marked' | 'already-marked'> {
  const databaseUrl = resolveTestDatabaseUrl(process.env);
  const prisma = createPrismaClient(databaseUrl);

  try {
    if (!needsTestDatabaseMarker(databaseUrl, await readState(prisma))) {
      return 'already-marked';
    }

    // El nombre ya pasó por la expresión regular de resolveTestDatabaseUrl.
    await prisma.$executeRawUnsafe(
      `COMMENT ON DATABASE "${testDatabaseName(databaseUrl)}" IS '${TEST_DATABASE_MARKER}'`,
    );

    return 'marked';
  } finally {
    await prisma.$disconnect();
  }
}
