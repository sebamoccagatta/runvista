import { openTestDatabase } from '../src/db/open-test-database.js';
import { resolveTestDatabaseUrl } from '../src/db/test-database.js';

/**
 * Crea una base vacía en el servidor de pruebas, apunta `TEST_DATABASE_URL` a ella mientras dura
 * `work` y la elimina al terminar.
 *
 * No evita ninguna protección: parte de una base ya marcada, y la nueva tiene que cumplir las
 * mismas reglas de nombre y servidor y marcarse antes de escribir.
 */
export async function withTemporaryDatabase(
  label: string,
  work: () => Promise<void>,
): Promise<void> {
  const originalUrl = resolveTestDatabaseUrl(process.env);
  const database = `runvista_test_${label}_${Date.now().toString(36)}`;
  const url = new URL(originalUrl);

  url.pathname = `/${database}`;

  // También valida el nombre, que va directo al SQL.
  const temporaryUrl = resolveTestDatabaseUrl({ ...process.env, TEST_DATABASE_URL: url.href });
  const admin = await openTestDatabase();

  try {
    // Falla si ya existe: solo se elimina la base que creó esta ejecución.
    await admin.$executeRawUnsafe(`CREATE DATABASE "${database}"`);

    try {
      process.env.TEST_DATABASE_URL = temporaryUrl;
      await work();
    } finally {
      process.env.TEST_DATABASE_URL = originalUrl;
      await admin.$executeRawUnsafe(`DROP DATABASE "${database}"`);
    }
  } finally {
    await admin.$disconnect();
  }
}
