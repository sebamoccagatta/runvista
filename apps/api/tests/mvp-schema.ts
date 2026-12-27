// Garantías de la base para el MVP: restricciones, relaciones, orden del historial y uso de índices.
import assert from 'node:assert/strict';

import { openTestDatabase } from '../src/db/open-test-database.js';
import { Prisma } from '../src/generated/prisma/client.js';

type Transaction = Prisma.TransactionClient;

const ROLLBACK = new Error('ROLLBACK_MVP_SCHEMA');
const prisma = await openTestDatabase();

const userIds: string[] = [];

/** Ejecuta y deshace siempre: sirve para roles temporales y volúmenes grandes. */
async function rolledBack(work: (tx: Transaction) => Promise<void>): Promise<void> {
  await assert.rejects(
    prisma.$transaction(
      async (tx) => {
        await work(tx);
        throw ROLLBACK;
      },
      { timeout: 60_000 },
    ),
    (error) => {
      if (error !== ROLLBACK) throw error;
      return true;
    },
  );
}

async function violates(constraint: string, query: Promise<unknown>): Promise<void> {
  await assert.rejects(query, (error: Error) => {
    assert(error.message.includes(constraint), `Expected ${constraint}, got: ${error.message}`);
    return true;
  });
}

async function createUser(displayName: string) {
  const user = await prisma.user.create({ data: { displayName } });
  userIds.push(user.id);

  return user;
}

async function checkConstraints(ownerId: string) {
  const run = await prisma.run.create({
    data: { title: 'Constraints', ownerId, configuration: { create: { gameId: 'red' } } },
  });
  const pokemon = await prisma.runPokemon.create({ data: { runId: run.id, speciesId: 25 } });
  const overlay = await prisma.runOverlay.create({
    data: { runId: run.id, name: 'Main', layout: {} },
  });

  const updateRun = (data: Prisma.RunUpdateInput) =>
    prisma.run.update({ where: { id: run.id }, data });
  const updatePokemon = (data: Prisma.RunPokemonUpdateInput) =>
    prisma.runPokemon.update({ where: { id: pokemon.id }, data });
  const updateOverlay = (data: Prisma.RunOverlayUpdateInput) =>
    prisma.runOverlay.update({ where: { id: overlay.id }, data });
  const updateRules = (rules: Prisma.InputJsonValue | typeof Prisma.JsonNull) =>
    prisma.runConfiguration.update({ where: { runId: run.id }, data: { rules } });
  const createEvent = (data: Partial<Prisma.RunEventUncheckedCreateInput>) =>
    prisma.runEvent.create({ data: { runId: run.id, type: 'TEST', ...data } });

  const finishedAt = new Date();
  const objectives = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ id: String(index), text: 'Objetivo' }));

  await violates('Run_outcome_finishedAt_check', updateRun({ outcome: 'lost' }));
  await violates('Run_outcome_finishedAt_check', updateRun({ finishedAt }));
  await violates('Run_outcome_value_check', updateRun({ outcome: 'won', finishedAt }));
  await violates('Run_failedEncounters_array_check', updateRun({ failedEncounters: {} }));
  await violates('Run_objectives_array_check', updateRun({ objectives: {} }));
  await violates('Run_objectives_array_check', updateRun({ objectives: objectives(31) }));
  await updateRun({ outcome: 'lost', finishedAt, objectives: objectives(30) });
  await updateRun({ outcome: null, finishedAt: null });

  await violates('RunConfiguration_rules_object_check', updateRules([]));
  await violates('RunConfiguration_rules_object_check', updateRules(Prisma.JsonNull));
  await updateRules({ version: 1 });

  await violates('RunOverlay_widgets_object_check', updateOverlay({ widgets: [] }));
  await violates('RunOverlay_widgets_object_check', updateOverlay({ widgets: Prisma.JsonNull }));
  await violates('RunOverlay_designVersion_check', updateOverlay({ designVersion: -1 }));

  await violates(
    'RunPokemon_location_check',
    updatePokemon({ locationKey: 'kanto-route-1', locationName: 'Ruta 1' }),
  );
  await violates('RunPokemon_originSpeciesId_range_check', updatePokemon({ originSpeciesId: 0 }));
  await updatePokemon({ locationName: 'Ruta 1', originSpeciesId: 25 });

  await violates('RunEvent_data_object_check', createEvent({ data: [] }));
  await violates('RunEvent_voided_check', createEvent({ voidedById: ownerId }));
  await violates('RunEvent_runId_parentId_fkey', createEvent({ parentId: run.id }));

  const victory = { runId: run.id, memberKey: 'kanto-lorelei' };

  await prisma.runLeagueVictory.create({ data: victory });
  await assert.rejects(prisma.runLeagueVictory.create({ data: victory }), { code: 'P2002' });

  console.log('✓ Constraints reject inconsistent data');
}

async function checkRelations(ownerId: string) {
  const actor = await createUser('MVP Schema Actor');
  const run = await prisma.run.create({ data: { title: 'Relations', ownerId } });
  const pokemon = await prisma.runPokemon.create({ data: { runId: run.id, speciesId: 25 } });
  const parent = await prisma.runEvent.create({
    data: {
      runId: run.id,
      type: 'POKEMON_REGISTERED',
      actorId: actor.id,
      pokemonId: pokemon.id,
      voidedAt: new Date(),
      voidedById: actor.id,
    },
  });

  await prisma.runEvent.create({
    data: { runId: run.id, type: 'RULE_EXCEPTION', parentId: parent.id },
  });
  await prisma.runLeagueVictory.create({ data: { runId: run.id, memberKey: 'kanto-lorelei' } });

  await prisma.runPokemon.delete({ where: { id: pokemon.id } });
  await prisma.user.delete({ where: { id: actor.id } });

  const kept = await prisma.runEvent.findUniqueOrThrow({ where: { id: parent.id } });

  assert.deepEqual([kept.pokemonId, kept.actorId, kept.voidedById], [null, null, null]);
  assert.equal(kept.runId, run.id);
  assert.equal(kept.sequence, parent.sequence);
  assert.notEqual(kept.voidedAt, null);
  console.log('✓ Events survive the deletion of their Pokemon and their author');

  // La API anterior elimina partidas sin conocer las tablas nuevas.
  await prisma.$executeRaw`DELETE FROM "Run" WHERE "id" = ${run.id}::uuid`;

  assert.equal(await prisma.runEvent.count({ where: { runId: run.id } }), 0);
  assert.equal(await prisma.runLeagueVictory.count({ where: { runId: run.id } }), 0);
  console.log('✓ Deleting a run removes its events, with their parents, and its victories');
}

async function checkRunIsolation(ownerId: string) {
  const [run, other] = await Promise.all(
    ['Isolation', 'Isolation other'].map(async (title) => {
      const { id } = await prisma.run.create({ data: { title, ownerId } });
      const pokemon = await prisma.runPokemon.create({ data: { runId: id, speciesId: 25 } });
      const event = await prisma.runEvent.create({
        data: { runId: id, type: 'DIED', pokemonId: pokemon.id },
      });

      return { id, pokemonId: pokemon.id, eventId: event.id };
    }),
  );

  assert(run && other);

  const createEvent = (data: { parentId?: string; pokemonId?: string }) =>
    prisma.runEvent.create({ data: { runId: run.id, type: 'TEST', ...data } });
  const updateEvent = (data: Prisma.RunEventUncheckedUpdateInput) =>
    prisma.runEvent.update({ where: { id: run.eventId }, data });

  const parentKey = 'RunEvent_runId_parentId_fkey';
  const pokemonKey = 'RunEvent_runId_pokemonId_fkey';

  await violates(parentKey, createEvent({ parentId: other.eventId }));
  await violates(pokemonKey, createEvent({ pokemonId: other.pokemonId }));
  await violates(parentKey, updateEvent({ parentId: other.eventId }));
  await violates(pokemonKey, updateEvent({ pokemonId: other.pokemonId }));
  await createEvent({ parentId: run.eventId, pokemonId: run.pokemonId });

  // Una referencia cruzada por `parentId` impedía eliminar la otra partida.
  await prisma.run.delete({ where: { id: other.id } });
  assert.equal(await prisma.runEvent.count({ where: { runId: run.id } }), 2);

  console.log('✓ An event cannot point to a Pokemon or an event of another run');
}

async function checkSequence(ownerId: string) {
  const run = await prisma.run.create({ data: { title: 'Sequence', ownerId } });
  const occurredAt = new Date();
  const order: bigint[] = [];

  // Todos con la misma fecha: solo la secuencia puede ordenarlos.
  await Promise.all(
    Array.from({ length: 10 }, () =>
      prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "Run" WHERE "id" = ${run.id}::uuid FOR NO KEY UPDATE`;

          const { sequence } = await tx.runEvent.create({
            data: { runId: run.id, type: 'TEST', occurredAt },
          });

          order.push(sequence);
        },
        { isolationLevel: 'ReadCommitted', maxWait: 10_000, timeout: 10_000 },
      ),
    ),
  );

  const stored = await prisma.runEvent.findMany({
    where: { runId: run.id },
    orderBy: { sequence: 'asc' },
    select: { sequence: true },
  });

  assert.equal(order.length, 10);
  assert.deepEqual(
    stored.map((event) => event.sequence),
    order,
  );
  console.log('✓ With the run locked, the sequence is the real order, even in the same instant');

  // Con más de 1, cada conexión reservaría un tramo y el orden dejaría de ser el real.
  const [sequence] = await prisma.$queryRaw<{ cache: bigint; cycles: boolean }[]>`
    SELECT "seqcache" AS "cache", "seqcycle" AS "cycles" FROM "pg_sequence"
    WHERE "seqrelid" = pg_get_serial_sequence('"RunEvent"', 'sequence')::regclass
  `;

  assert.deepEqual(sequence, { cache: 1n, cycles: false });

  await assert.rejects(
    prisma.$executeRaw`UPDATE "RunEvent" SET "sequence" = 1 WHERE "runId" = ${run.id}::uuid`,
    /can only be updated to DEFAULT/,
  );
  // `SET sequence = DEFAULT` sí se admite: eso lo impiden los permisos (tests/write-permissions.ts).
  console.log('✓ An update cannot choose a sequence value');
}

async function checkSequenceValues(ownerId: string) {
  const run = await prisma.run.create({ data: { title: 'Sequence values', ownerId } });
  const insert = (tx: Transaction, occurredAt: Date) =>
    tx.runEvent.create({ data: { runId: run.id, type: 'TEST', occurredAt } });

  const first = await insert(prisma, new Date('2026-12-27T12:00:00Z'));
  let discarded = 0n;

  await rolledBack(async (tx) => {
    discarded = (await insert(tx, new Date())).sequence;
  });

  // La fecha retrocede; la secuencia no.
  const second = await insert(prisma, new Date('2020-01-01T00:00:00Z'));

  assert(first.sequence < discarded && discarded < second.sequence);
  console.log('✓ The order ignores the clock, and a rollback leaves a valid gap');

  // 2^53 + 1 es el primer entero que un number de JavaScript no puede representar.
  await rolledBack(async (tx) => {
    await tx.$executeRaw`ALTER TABLE "RunEvent" ALTER COLUMN "sequence" RESTART WITH 9007199254740993`;

    const large = await insert(tx, new Date());
    const next = await insert(tx, new Date());
    const cursor = (JSON.parse(JSON.stringify({ cursor: String(next.sequence) })) as Cursor).cursor;

    assert.equal(cursor, '9007199254740994');
    assert.equal(String(large.sequence), '9007199254740993');
    assert.notEqual(String(Number(large.sequence)), String(large.sequence));

    const page = await tx.runEvent.findMany({
      where: { runId: run.id, sequence: { lt: BigInt(cursor) } },
      orderBy: { sequence: 'desc' },
    });

    assert.deepEqual(
      page.map((event) => event.sequence),
      [large.sequence, second.sequence, first.sequence],
    );
  });

  console.log('✓ As text, a 64-bit cursor survives JSON without losing precision');
}

async function checkApiRole(ownerId: string) {
  const run = await prisma.run.create({ data: { title: 'Role', ownerId } });

  await rolledBack(async (tx) => {
    // El rol se deshace con la transacción. Tiene lo que recibe la API: solo filas.
    await tx.$executeRaw`CREATE ROLE "runvista_test_api" NOLOGIN NOINHERIT`;
    await tx.$executeRaw`GRANT USAGE ON SCHEMA public TO "runvista_test_api"`;
    await tx.$executeRaw`
      GRANT SELECT, INSERT, UPDATE, DELETE ON "RunEvent", "RunLeagueVictory" TO "runvista_test_api"
    `;
    await tx.$executeRaw`SET LOCAL ROLE "runvista_test_api"`;

    const [access] = await tx.$queryRaw<{ role: string; sequence: boolean }[]>`
      SELECT current_user::text AS "role", has_sequence_privilege(
        pg_get_serial_sequence('"RunEvent"', 'sequence'), 'USAGE') AS "sequence"
    `;

    assert.deepEqual(access, { role: 'runvista_test_api', sequence: false });

    const event = await tx.runEvent.create({ data: { runId: run.id, type: 'TEST' } });

    assert.equal(typeof event.sequence, 'bigint');
  });

  console.log('✓ The API role adds events without any permission on the sequence');
}

interface Cursor {
  cursor: string;
}

interface PlanNode {
  'Node Type': string;
  'Index Name'?: string;
  'Actual Rows': number;
  Plans?: PlanNode[];
}

function flatten(node: PlanNode): PlanNode[] {
  return [node, ...(node.Plans ?? []).flatMap(flatten)];
}

/** Lo que cada consulta del historial necesita. El orden de las columnas es parte del contrato. */
const HISTORY_INDEXES = {
  RunEvent_runId_sequence_idx: '("runId", sequence DESC)',
  RunEvent_runId_type_sequence_idx: '("runId", type, sequence DESC)',
  RunEvent_pokemonId_sequence_idx: '("pokemonId", sequence DESC)',
  RunEvent_parentId_idx: '("parentId")',
  RunEvent_sequence_key: '(sequence)',
};

/** Hasta acá, filtrar con un índice y ordenar en memoria es tan bueno como leer ya ordenado. */
const SMALL_SET = 200;

async function checkIndexes(ownerId: string) {
  // 1. Definición: no depende de los datos ni del optimizador.
  const definitions = await prisma.$queryRaw<{ name: string; definition: string }[]>`
    SELECT "indexname"::text AS "name", "indexdef" AS "definition" FROM "pg_indexes"
    WHERE "schemaname" = 'public' AND "tablename" = 'RunEvent'
  `;

  for (const [name, columns] of Object.entries(HISTORY_INDEXES)) {
    const found = definitions.find((index) => index.name === name);
    assert(found?.definition.endsWith(`USING btree ${columns}`), `${name}: ${found?.definition}`);
  }

  console.log('✓ The history indexes exist with the expected columns and order');

  const run = await prisma.run.create({ data: { title: 'Large history', ownerId } });
  const other = await prisma.run.create({ data: { title: 'Another run', ownerId } });
  const small = await prisma.run.create({ data: { title: 'Small history', ownerId } });
  const pokemon = await prisma.runPokemon.create({ data: { runId: run.id, speciesId: 25 } });

  await rolledBack(async (tx) => {
    // 20.000 por partida, intercalados. Uno de cada mil es del tipo y del Pokémon buscados.
    await tx.$executeRaw`
      INSERT INTO "RunEvent" ("id", "runId", "type", "pokemonId", "voidedAt")
      SELECT gen_random_uuid(), r."id",
        CASE WHEN n % 1000 = 0 THEN 'DIED' ELSE 'BADGE_OBTAINED' END,
        CASE WHEN n % 1000 = 0 AND r."id" = ${run.id}::uuid THEN ${pokemon.id}::uuid END,
        CASE WHEN n % 5000 = 0 THEN now() END
      FROM generate_series(1, 20000) n
      CROSS JOIN (VALUES (${run.id}::uuid), (${other.id}::uuid)) AS r("id")
      ORDER BY n
    `;
    await tx.$executeRaw`
      INSERT INTO "RunEvent" ("id", "runId", "type")
      SELECT gen_random_uuid(), ${small.id}::uuid, 'BADGE_OBTAINED' FROM generate_series(1, 200)
    `;
    await tx.$executeRaw`ANALYZE "RunEvent"`;

    // 2. Resultados y paginación, contra las mismas filas filtradas y ordenadas acá.
    const rows = await tx.$queryRaw<
      { sequence: bigint; runId: string; type: string; pokemonId: string | null; voided: boolean }[]
    >`
      SELECT "sequence", "runId"::text, "type", "pokemonId"::text, "voidedAt" IS NOT NULL AS "voided"
      FROM "RunEvent"
    `;
    const current = rows
      .filter((row) => !row.voided)
      .sort((a, b) => (a.sequence > b.sequence ? -1 : 1));

    const filters = {
      page: {
        where: Prisma.sql`"runId" = ${run.id}::uuid AND "voidedAt" IS NULL`,
        matches: (row: (typeof rows)[number]) => row.runId === run.id,
        size: 5_000,
        total: 19_996,
      },
      smallRun: {
        where: Prisma.sql`"runId" = ${small.id}::uuid AND "voidedAt" IS NULL`,
        matches: (row: (typeof rows)[number]) => row.runId === small.id,
        size: 50,
        total: 200,
      },
      type: {
        where: Prisma.sql`"runId" = ${run.id}::uuid AND "type" = 'DIED' AND "voidedAt" IS NULL`,
        matches: (row: (typeof rows)[number]) => row.runId === run.id && row.type === 'DIED',
        size: 7,
        total: 16,
      },
      pokemon: {
        where: Prisma.sql`"pokemonId" = ${pokemon.id}::uuid AND "type" IN ('DIED', 'REVIVED')
          AND "voidedAt" IS NULL`,
        matches: (row: (typeof rows)[number]) => row.pokemonId === pokemon.id,
        size: 7,
        total: 16,
      },
    };

    for (const [name, { where, matches, size, total }] of Object.entries(filters)) {
      const expected = current.filter(matches).map((row) => row.sequence);
      const paged: bigint[] = [];
      let cursor = 9_223_372_036_854_775_807n;

      for (;;) {
        const page = await tx.$queryRaw<{ sequence: bigint }[]>`
          SELECT "sequence" FROM "RunEvent" WHERE ${where} AND "sequence" < ${cursor}
          ORDER BY "sequence" DESC LIMIT ${size}
        `;

        if (page.length === 0) break;
        paged.push(...page.map((row) => row.sequence));
        cursor = paged.at(-1)!;
      }

      assert.equal(expected.length, total, name);
      assert.deepEqual(paged, expected, name);
    }

    console.log('✓ Paging returns every current event once, from newest to oldest');

    const middle = current.filter(filters.page.matches)[10_000]!.sequence;

    const plan = async (name: keyof typeof filters) => {
      const cursor =
        name === 'page' || name === 'type' ? Prisma.sql`AND "sequence" < ${middle}` : Prisma.empty;
      const [result] = await tx.$queryRaw<{ 'QUERY PLAN': [{ Plan: PlanNode }] }[]>`
        EXPLAIN (ANALYZE, FORMAT JSON) SELECT * FROM "RunEvent" WHERE ${filters[name].where} ${cursor}
        ORDER BY "sequence" DESC LIMIT 50
      `;
      assert(result);

      const nodes = flatten(result['QUERY PLAN'][0].Plan);

      return {
        nodes,
        types: nodes.map((node) => node['Node Type']),
        indexes: nodes.flatMap((node) => node['Index Name'] ?? []),
      };
    };

    // 3. Elección natural: con la configuración de fábrica, PostgreSQL puede preferir más de un
    // plan, y la muestra al azar de ANALYZE inclina la balanza. Se acepta cualquiera que llegue a
    // las filas por un índice que ya filtra, y que ordene, si ordena, solo un conjunto chico.
    const reasonable: Record<keyof typeof filters, string[]> = {
      // Con pocas partidas enormes, recorrer la secuencia completa también es barato.
      page: ['RunEvent_runId_sequence_idx', 'RunEvent_sequence_key'],
      smallRun: ['RunEvent_runId_sequence_idx'],
      type: ['RunEvent_runId_type_sequence_idx'],
      pokemon: ['RunEvent_pokemonId_sequence_idx'],
    };

    const assertReasonable = async (name: keyof typeof filters) => {
      const { nodes, types, indexes } = await plan(name);
      const shape = `${name}: ${types.join(' < ')} (${indexes.join()})`;

      assert(!types.includes('Seq Scan'), shape);
      assert(indexes.length > 0 && indexes.every((i) => reasonable[name].includes(i)), shape);

      for (const node of nodes.filter((item) => item['Node Type'].endsWith('Sort'))) {
        const sorted = node.Plans?.[0]?.['Actual Rows'] ?? Infinity;
        assert(sorted <= SMALL_SET, `${shape} sorts ${sorted} rows`);
      }

      return shape;
    };

    for (const name of ['page', 'smallRun', 'type', 'pokemon'] as const) {
      console.log(`  ${await assertReasonable(name)}`);
    }

    console.log('✓ Left alone, PostgreSQL reads the history through an index that filters');

    // 4. Capacidad: cada índice alcanza por sí solo para filtrar y entregar las filas ya ordenadas.
    // No es lo que PostgreSQL elige: se desaconsejan los otros caminos para que la respuesta no
    // dependa de costos parecidos. Vale solo en esta transacción, que se deshace.
    await tx.$executeRaw`SET LOCAL enable_seqscan = off`;
    await tx.$executeRaw`SET LOCAL enable_bitmapscan = off`;
    await tx.$executeRaw`SET LOCAL enable_sort = off`;

    const usable = {
      smallRun: 'RunEvent_runId_sequence_idx',
      type: 'RunEvent_runId_type_sequence_idx',
      pokemon: 'RunEvent_pokemonId_sequence_idx',
    } as const;

    const assertUsable = async (name: keyof typeof usable) => {
      const { types, indexes } = await plan(name);

      assert.deepEqual([types, indexes], [['Limit', 'Index Scan'], [usable[name]]], name);
    };

    for (const name of ['smallRun', 'type', 'pokemon'] as const) await assertUsable(name);

    console.log('✓ Each history index can filter and return the rows already in order');

    // 5. Control: sin el índice, las dos comprobaciones anteriores tienen que fallar.
    for (const name of ['type', 'pokemon', 'smallRun'] as const) {
      await tx.$executeRawUnsafe(`DROP INDEX "${usable[name]}"`);
      await assert.rejects(assertUsable(name), assert.AssertionError, `${name} without its index`);
    }

    await tx.$executeRaw`SET LOCAL enable_seqscan = on`;
    await tx.$executeRaw`SET LOCAL enable_bitmapscan = on`;
    await tx.$executeRaw`SET LOCAL enable_sort = on`;

    for (const name of ['type', 'pokemon', 'smallRun'] as const) {
      await assert.rejects(assertReasonable(name), assert.AssertionError, `${name} went unnoticed`);
    }

    console.log('✓ Losing any of those indexes is detected');
  });
}

async function main() {
  const owner = await createUser('MVP Schema Owner');

  await checkConstraints(owner.id);
  await checkRelations(owner.id);
  await checkRunIsolation(owner.id);
  await checkSequence(owner.id);
  await checkSequenceValues(owner.id);
  await checkApiRole(owner.id);
  await checkIndexes(owner.id);
}

try {
  await main();
} catch (error) {
  console.error('✗ MVP schema test failed:', error);
  process.exitCode = 1;
} finally {
  await prisma.run.deleteMany({ where: { ownerId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
}
