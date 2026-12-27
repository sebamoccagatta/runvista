// Aplica las migraciones sobre una base de pruebas: todas, o solo las anteriores al MVP para
// ensayar la actualización de una base con datos (E-1).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveTestDatabaseUrl } from '../src/db/test-database.js';

/** Última migración del esquema de 277d0b2, el que usa producción antes del MVP. */
const LAST_PRE_MVP_MIGRATION = '20261210120000_add_run_pokemon_held_item';

const apiRoot = fileURLToPath(new URL('..', import.meta.url));
const migrationsDir = join(apiRoot, 'prisma/migrations');
const prismaCli = createRequire(import.meta.url).resolve('prisma/build/index.js');

/** Los nombres empiezan con la fecha, así que el orden alfabético es el de aplicación. */
export function preMvpMigrations(): string[] {
  const names = readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const last = names.indexOf(LAST_PRE_MVP_MIGRATION);

  if (last === -1) {
    throw new Error(`Falta la migración ${LAST_PRE_MVP_MIGRATION}`);
  }

  return names.slice(0, last + 1);
}

function deploy(databaseUrl: string, config: string): void {
  const result = spawnSync(
    process.execPath,
    [prismaCli, 'migrate', 'deploy', '--config', config],
    // La CLI lee DATABASE_URL. Se fija solo para ella, así nunca toma la de `.env`.
    {
      cwd: apiRoot,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
      timeout: 120_000,
    },
  );

  if (result.status !== 0) {
    throw new Error('No se pudieron aplicar las migraciones');
  }
}

/** Aplica las migraciones sobre `TEST_DATABASE_URL`, con las protecciones de siempre. */
export function deployMigrations(scope: 'all' | 'pre-mvp'): void {
  const databaseUrl = resolveTestDatabaseUrl(process.env);

  if (scope === 'all') {
    deploy(databaseUrl, 'prisma7.config.ts');
    return;
  }

  // Prisma aplica todo lo que encuentra en la carpeta: se le da una copia con las anteriores.
  const directory = mkdtempSync(join(tmpdir(), 'runvista-pre-mvp-'));

  try {
    for (const name of [...preMvpMigrations(), 'migration_lock.toml']) {
      cpSync(join(migrationsDir, name), join(directory, 'migrations', name), { recursive: true });
    }

    const config = join(directory, 'prisma.config.mjs');

    writeFileSync(
      config,
      `export default ${JSON.stringify({
        schema: join(apiRoot, 'prisma/schema.prisma'),
        migrations: { path: join(directory, 'migrations') },
      }).slice(0, -1)}, datasource: { url: process.env.DATABASE_URL } };\n`,
    );

    deploy(databaseUrl, config);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
