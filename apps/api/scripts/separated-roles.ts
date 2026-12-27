// Base descartable con los roles separados, como en producción: un dueño del esquema sin
// superusuario y un rol de ejecución para la API. Los roles de PostgreSQL son de todo el servidor,
// así que llevan nombres propios de cada ejecución y se eliminan al terminar.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import pg from 'pg';

import { openTestDatabase, prepareTestDatabase } from '../src/db/open-test-database.js';
import type { DatabaseClient } from '../src/db/prisma.js';
import { resolveTestDatabaseUrl } from '../src/db/test-database.js';

import { deployMigrations } from './migrations.js';
import { withTemporaryDatabase } from './temporary-database.js';

const operationsDir = fileURLToPath(new URL('../../../infra/postgres/', import.meta.url));

export type Operation = 'pause-writes' | 'confirm-pause' | 'restore-writes' | 'verify-normal';

export interface SeparatedRoles {
  ownerRole: string;
  apiRole: string;
  ownerUrl: string;
  apiUrl: string;
  /** Superusuario del servidor de pruebas: solo para armar casos que el dueño no puede provocar. */
  admin: DatabaseClient;
  owner: DatabaseClient;
  api: DatabaseClient;
  /** El rol de la API conectado a otra base del mismo servidor. */
  apiElsewhere: DatabaseClient;
  /** Ejecuta los scripts versionados con el rol dueño, en una sesión nueva, como lo haría `psql`. */
  operate: (
    operations: Operation | Operation[],
    options?: Record<string, string>,
    /** SQL previo en la misma sesión, para simular un entorno distinto. */
    before?: string,
  ) => Promise<{ results: string[]; warnings: string[] }>;
}

/** Abre con las protecciones de siempre: la URL tiene que ser de pruebas y la base, estar marcada. */
export async function openAs(databaseUrl: string): Promise<DatabaseClient> {
  const previous = process.env.TEST_DATABASE_URL;

  process.env.TEST_DATABASE_URL = databaseUrl;

  try {
    return await openTestDatabase();
  } finally {
    process.env.TEST_DATABASE_URL = previous;
  }
}

function withUser(databaseUrl: string, user: string, password: string): string {
  const url = new URL(databaseUrl);

  url.username = user;
  url.password = password;

  return url.href;
}

/** Los permisos que hoy recibe la API: los mismos de `infra/production/postgres/init`. */
const originalPermissions = (owner: string, api: string) => [
  `REVOKE CREATE ON SCHEMA public FROM PUBLIC`,
  `GRANT USAGE ON SCHEMA public TO "${api}"`,
  `ALTER DEFAULT PRIVILEGES FOR ROLE "${owner}" IN SCHEMA public
     GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "${api}"`,
  `ALTER DEFAULT PRIVILEGES FOR ROLE "${owner}" IN SCHEMA public
     GRANT USAGE, SELECT ON SEQUENCES TO "${api}"`,
];

export async function withSeparatedRoles(
  label: string,
  work: (roles: SeparatedRoles) => Promise<void>,
): Promise<void> {
  const suffix = `${label}_${Date.now().toString(36)}`;
  const ownerRole = `rv_test_owner_${suffix}`;
  const apiRole = `rv_test_api_${suffix}`;
  const password = randomBytes(16).toString('hex');
  const serverUrl = resolveTestDatabaseUrl(process.env);
  const server = await openTestDatabase();

  try {
    for (const role of [ownerRole, apiRole]) {
      await server.$executeRawUnsafe(
        `CREATE ROLE "${role}" LOGIN PASSWORD '${password}'
         NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION`,
      );
    }

    try {
      await withTemporaryDatabase(label, async () => {
        const adminUrl = resolveTestDatabaseUrl(process.env);
        const database = new URL(adminUrl).pathname.slice(1);
        const ownerUrl = withUser(adminUrl, ownerRole, password);
        const apiUrl = withUser(adminUrl, apiRole, password);

        await prepareTestDatabase();

        const admin = await openTestDatabase();
        const clients = [admin];

        try {
          await admin.$executeRawUnsafe(`ALTER DATABASE "${database}" OWNER TO "${ownerRole}"`);

          const owner = await openAs(ownerUrl);
          clients.push(owner);

          for (const statement of originalPermissions(ownerRole, apiRole)) {
            await owner.$executeRawUnsafe(statement);
          }

          process.env.TEST_DATABASE_URL = ownerUrl;
          deployMigrations('all');
          process.env.TEST_DATABASE_URL = adminUrl;

          const api = await openAs(apiUrl);
          clients.push(api);

          const apiElsewhere = await openAs(withUser(serverUrl, apiRole, password));
          clients.push(apiElsewhere);

          const operate: SeparatedRoles['operate'] = async (operations, options = {}, before) => {
            const client = new pg.Client({ connectionString: ownerUrl });
            const results: string[] = [];
            const warnings: string[] = [];

            client.on('notice', (notice) => warnings.push(notice.message ?? ''));
            await client.connect();

            try {
              if (before) {
                await client.query(before);
              }

              for (const [name, value] of Object.entries({ api_role: apiRole, ...options })) {
                await client.query(`SELECT set_config($1, $2, false)`, [`runvista.${name}`, value]);
              }

              for (const name of ['permissions', ...[operations].flat()]) {
                const output = await client.query(
                  readFileSync(`${operationsDir}${name}.sql`, 'utf8'),
                );

                if (name !== 'permissions') {
                  results.push(output.rows[0].result);
                }
              }

              return { results, warnings };
            } finally {
              await client.end();
            }
          };

          await work({
            ownerRole,
            apiRole,
            ownerUrl,
            apiUrl,
            admin,
            owner,
            api,
            apiElsewhere,
            operate,
          });
        } finally {
          process.env.TEST_DATABASE_URL = adminUrl;
          await Promise.all(clients.map((client) => client.$disconnect()));
        }
      });
    } finally {
      await server.$executeRawUnsafe(`DROP ROLE "${apiRole}", "${ownerRole}"`);
    }
  } finally {
    await server.$disconnect();
  }
}
