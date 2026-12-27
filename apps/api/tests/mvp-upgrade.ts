// E-1: actualiza una base con datos anteriores al MVP y comprueba que no cambie nada.
//
// Usa su propia base, que crea y elimina en el mismo servidor. Pasa por las mismas protecciones
// que las demás: nombre de pruebas, servidor local y marca puesta solo sobre una base vacía.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { deployMigrations } from '../scripts/migrations.js';
import { withTemporaryDatabase } from '../scripts/temporary-database.js';
import { openTestDatabase, prepareTestDatabase } from '../src/db/open-test-database.js';
import type { DatabaseClient } from '../src/db/prisma.js';
import { RunBadgeService } from '../src/modules/run-badges/run-badge.service.js';
import { RunConfigurationService } from '../src/modules/run-configuration/run-configuration.service.js';
import { RunOverlayService } from '../src/modules/run-overlays/run-overlay.service.js';
import { RunPokemonService } from '../src/modules/run-pokemon/run-pokemon.service.js';
import { RunService } from '../src/modules/runs/run.service.js';

const apiRoot = fileURLToPath(new URL('..', import.meta.url));

// El token del enlace anterior de la siembra: en la base solo está su hash.
const LEGACY_OBS_TOKEN = `${'b'.repeat(63)}4`;

type Row = Record<string, unknown>;

/** Siembra en otro proceso. Sus sesiones no se muestran: van a la salida que se descarta. */
function seed(): void {
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/seed-synthetic-data.ts'],
    { cwd: apiRoot, stdio: ['ignore', 'ignore', 'inherit'], timeout: 60_000 },
  );

  assert.equal(result.status, 0, 'The synthetic seed failed');
}

async function tableNames(prisma: DatabaseClient): Promise<string[]> {
  const tables = await prisma.$queryRaw<{ name: string }[]>`
    SELECT "tablename"::text AS "name" FROM "pg_tables"
    WHERE "schemaname" = 'public' AND "tablename" <> '_prisma_migrations'
    ORDER BY 1
  `;

  return tables.map((table) => table.name);
}

async function readRows(prisma: DatabaseClient, table: string): Promise<Row[]> {
  // El nombre sale del catálogo de PostgreSQL, no de una entrada externa.
  const rows = await prisma.$queryRawUnsafe<{ row: Row }[]>(
    `SELECT to_jsonb(t) AS "row" FROM "${table}" t`,
  );

  return rows.map(({ row }) => row);
}

/** Las filas con solo esas columnas, en un orden que no depende del físico. */
function project(rows: Row[], columns: string[]): string[] {
  return rows.map((row) => JSON.stringify(columns.map((column) => [column, row[column]]))).sort();
}

/** Columnas, restricciones, índices, enums y archivo físico de cada tabla. */
async function readCatalog(prisma: DatabaseClient) {
  const read = async (sql: string) =>
    (await prisma.$queryRawUnsafe<{ item: string }[]>(sql)).map(({ item }) => item);

  return {
    structure: [
      ...(await read(`
        SELECT concat_ws(' ', "table_name", "column_name", "udt_name",
          "character_maximum_length", "is_nullable", "column_default") AS "item"
        FROM "information_schema"."columns" WHERE "table_schema" = 'public'
      `)),
      ...(await read(`
        SELECT concat_ws(' ', "conrelid"::regclass, "conname", pg_get_constraintdef("oid")) AS "item"
        FROM "pg_constraint" WHERE "connamespace" = 'public'::regnamespace
      `)),
      ...(await read(
        `SELECT "indexdef" AS "item" FROM "pg_indexes" WHERE "schemaname" = 'public'`,
      )),
    ],
    enums: await read(`
      SELECT concat_ws(' ', "enumtypid"::regtype, "enumsortorder", "enumlabel") AS "item"
      FROM "pg_enum" ORDER BY 1
    `),
    // Si cambia, PostgreSQL reescribió la tabla entera.
    files: await read(`
      SELECT concat_ws(' ', "relname", "relfilenode") AS "item" FROM "pg_class"
      WHERE "relkind" = 'r' AND "relnamespace" = 'public'::regnamespace
    `),
  };
}

/** Lo que devuelve la API sobre los datos sembrados, incluidos los enlaces de OBS. */
async function readThroughApi(prisma: DatabaseClient) {
  const overlays = new RunOverlayService(prisma);
  const users = await prisma.$queryRaw<{ id: string }[]>`SELECT "id"::text FROM "User" ORDER BY 1`;
  const links = await prisma.$queryRaw<{ token: string }[]>`
    SELECT "obsPublicId" AS "token" FROM "RunOverlay" WHERE "obsPublicId" IS NOT NULL ORDER BY 1
  `;
  const tokens = [...links.map((link) => link.token), LEGACY_OBS_TOKEN];
  const publicOverlays = await Promise.all(tokens.map((token) => overlays.getPublicOverlay(token)));

  assert.equal(tokens.length, 4);
  assert(publicOverlays.every((overlay) => overlay !== null));

  const accounts = [];

  for (const { id } of users) {
    const runs = await new RunService(prisma).list(id);

    // `updatedAt` empata en todos los datos sintéticos: el orden del listado no está definido.
    runs.sort((a, b) => a.id.localeCompare(b.id));

    for (const run of runs) {
      accounts.push({
        run,
        pokemon: await new RunPokemonService(prisma).list(id, run.id),
        configuration: await new RunConfigurationService(prisma).getByRunId(id, run.id),
        badges: await new RunBadgeService(prisma).getBadges(id, run.id),
        overlays: await overlays.list(id, run.id),
      });
    }
  }

  return { accounts, publicOverlays };
}

async function checkDefaults(prisma: DatabaseClient) {
  for (const run of await readRows(prisma, 'Run')) {
    assert.equal(run.outcome, null);
    assert.equal(run.finishedAt, null);
    assert.equal(run.historyComplete, false);
    assert.deepEqual(run.failedEncounters, []);
    assert.deepEqual(run.objectives, []);
  }

  for (const configuration of await readRows(prisma, 'RunConfiguration')) {
    assert.equal(configuration.rules, null);
  }

  for (const pokemon of await readRows(prisma, 'RunPokemon')) {
    assert.equal(pokemon.locationKey, null);
    assert.equal(pokemon.locationName, null);
    assert.equal(pokemon.obtainMethod, null);
    assert.equal(pokemon.originSpeciesId, null);
  }

  for (const overlay of await readRows(prisma, 'RunOverlay')) {
    assert.equal(overlay.widgets, null);
    assert.equal(overlay.designVersion, 0);
  }

  assert.equal(await prisma.runEvent.count(), 0);
  assert.equal(await prisma.runLeagueVictory.count(), 0);
}

/** D-01: una partida ya completada o abandonada se sigue pudiendo editar. */
async function checkClosedRunsStayEditable(prisma: DatabaseClient) {
  const runs = await prisma.run.findMany({
    where: { status: { in: ['COMPLETED', 'ABANDONED'] } },
    include: { pokemon: { take: 1 } },
  });

  assert.equal(runs.length, 2);

  for (const run of runs) {
    const updated = await new RunService(prisma).update(run.ownerId, run.id, { title: 'Editada' });
    const pokemon = run.pokemon[0];

    assert(pokemon);
    assert.equal(updated?.title, 'Editada');
    assert.equal(updated.status, run.status);

    const edited = await new RunPokemonService(prisma).update(run.ownerId, run.id, pokemon.id, {
      level: 50,
    });

    assert.equal(edited.found && edited.pokemon.level, 50);
  }
}

async function checkUpgrade(): Promise<void> {
  await prepareTestDatabase();
  deployMigrations('pre-mvp');
  seed();
  console.log('✓ Pre-MVP schema with synthetic data');

  let prisma = await openTestDatabase();
  let before;

  try {
    const tables = await tableNames(prisma);

    assert(!tables.includes('RunEvent'));

    const rows = new Map<string, Row[]>();

    for (const table of tables) {
      rows.set(table, await readRows(prisma, table));
    }

    before = { rows, catalog: await readCatalog(prisma), api: await readThroughApi(prisma) };
  } finally {
    await prisma.$disconnect();
  }

  deployMigrations('all');
  prisma = await openTestDatabase();

  try {
    for (const [table, rows] of before.rows) {
      const columns = Object.keys(rows[0] ?? {});

      assert.deepEqual(
        project(await readRows(prisma, table), columns),
        project(rows, columns),
        `${table} changed`,
      );
    }

    console.log(`✓ ${before.rows.size} existing tables keep every row and value`);

    const catalog = await readCatalog(prisma);
    const removed = (old: string[], current: string[]) =>
      old.filter((item) => !current.includes(item));

    assert.deepEqual(removed(before.catalog.structure, catalog.structure), []);
    assert.deepEqual(removed(before.catalog.files, catalog.files), []);
    assert.deepEqual(catalog.enums, before.catalog.enums);
    console.log('✓ Columns, relations, indexes and enums are intact, without rewriting tables');

    await checkDefaults(prisma);
    console.log('✓ No rules, results, locations, widgets or events were made up');

    assert.deepEqual(await readThroughApi(prisma), before.api);
    console.log('✓ The API returns the same runs, designs and OBS overlays');

    await checkClosedRunsStayEditable(prisma);
    console.log('✓ Completed and abandoned runs are still editable');

    // Las inserciones de la siembra solo usan columnas anteriores, como la API anterior.
    seed();
    await checkDefaults(prisma);
    console.log('✓ Inserts that only know the previous columns still work');
  } finally {
    await prisma.$disconnect();
  }
}

try {
  await withTemporaryDatabase('e1', checkUpgrade);
  console.log('✓ E-1 completed');
} catch (error) {
  console.error('✗ E-1 failed:', error);
  process.exitCode = 1;
}
