// Identidad de las altas (P-3, ADR 0012): qué ocurre al repetir una, sin identificador y con él.
// Todo es PostgreSQL real: los `COMMIT` se demoran o se pierden en un proxy de red, no con errores
// simulados. El reinicio, la pausa y la respuesta perdida usan además la API como proceso.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';

import { startApi, type ApiServer } from '../scripts/api-harness.js';
import {
  openDatabaseHoldingCommit,
  openDatabaseLosingCommit,
} from '../scripts/commit-loss-proxy.js';
import { buildApp } from '../src/app.js';
import { openTestDatabase } from '../src/db/open-test-database.js';
import type { DatabaseClient } from '../src/db/prisma.js';
import { generateSession, SESSION_COOKIE_NAME } from '../src/modules/auth/auth.session.js';
import { RunCollaboratorService } from '../src/modules/run-collaborators/run-collaborator.service.js';
import { RunPokemonService } from '../src/modules/run-pokemon/run-pokemon.service.js';
import { lockRun } from '../src/modules/runs/run-write.js';
import { RunService } from '../src/modules/runs/run.service.js';
import { QUOTAS } from '../src/security/quotas.js';

const origin = 'http://localhost:5173';
const prisma = await openTestDatabase();
const blocker = await openTestDatabase();

const ownerId = randomUUID();
const strangerId = randomUUID();
const collaboratorId = randomUUID();
const session = generateSession();

const published: string[] = [];

const resolveActorId = (request: { headers: Record<string, unknown> }) =>
  (request.headers['x-test-actor'] as string | undefined) ?? null;

function apiOn(client: DatabaseClient) {
  return buildApp({
    allowedOrigins: [origin],
    logStream: new Writable({ write: (_chunk, _encoding, done) => done() }),
    runs: { service: new RunService(client), resolveActorId },
    runCollaborators: { service: new RunCollaboratorService(client), resolveActorId },
    runPokemon: {
      service: new RunPokemonService(client),
      resolveActorId,
      onTeamMayHaveChanged: async (runId) => void published.push(runId),
    },
  });
}

type Api = ReturnType<typeof apiOn>;

const app = apiOn(prisma);

async function call(
  api: Api,
  actorId: string,
  method: 'GET' | 'POST' | 'PATCH',
  url: string,
  payload?: object,
) {
  return api.inject({
    method,
    url,
    headers: { origin, 'x-test-actor': actorId },
    ...(payload && { payload }),
  });
}

const createRun = (payload: object, api = app, actorId = ownerId) =>
  call(api, actorId, 'POST', '/api/runs', payload);

const register = (runId: string, payload: object, api = app, actorId = ownerId) =>
  call(api, actorId, 'POST', `/api/runs/${runId}/pokemon`, payload);

/** Contra una API levantada como proceso, con la sesión de la dueña. */
const post = (api: ApiServer, path: string, body: object) =>
  fetch(`${api.url}${path}`, {
    method: 'POST',
    headers: {
      origin,
      'content-type': 'application/json',
      cookie: `${SESSION_COOKIE_NAME}=${session.token}`,
    },
    body: JSON.stringify(body),
  });

const failures: string[] = [];

async function check(name: string, test: () => Promise<void>) {
  try {
    await test();
    console.log(`✓ ${name}`);
  } catch (error) {
    failures.push(name);
    console.error(`✗ ${name}\n  ${error instanceof Error ? error.stack : String(error)}`);
  } finally {
    await prisma.run.deleteMany({ where: { ownerId: { in: [ownerId, strangerId] } } });
    published.length = 0;
  }
}

/** Una API cuyo primer `COMMIT` queda retenido: la escritura está hecha, pero nadie la ve. */
async function withHeldCommit(
  test: (slow: { api: Api; held: Promise<void>; release: () => void }) => Promise<void>,
) {
  const { client, close, held, release } = await openDatabaseHoldingCommit();
  const api = apiOn(client);

  try {
    await test({ api, held, release });
  } finally {
    release();
    await api.close();
    await close();
  }
}

/** Una API que pierde la conexión en su primer `COMMIT`, haya llegado o no a PostgreSQL. */
async function withLostCommit(reachesServer: boolean, test: (api: Api) => Promise<void>) {
  const { client, close } = await openDatabaseLosingCommit(reachesServer);
  const api = apiOn(client);

  try {
    await test(api);
  } finally {
    await api.close();
    await close();
  }
}

/** Espera a que una conexión quede detenida por otra transacción. */
async function untilSomeoneWaits() {
  const deadline = Date.now() + 1_500;

  for (;;) {
    const [state] = await prisma.$queryRaw<{ waiting: number }[]>`
      SELECT count(*)::int AS "waiting" FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'
    `;

    if (state?.waiting) return;

    assert.ok(Date.now() < deadline, 'nobody is waiting');
    await sleep(5);
  }
}

/** Partida con dueña y colaboradora, sin pasar por la API. */
async function newRun(owner = ownerId) {
  const run = await prisma.run.create({
    data: {
      ownerId: owner,
      title: 'Identidad',
      participants: {
        create: [{ userId: owner, role: 'OWNER' }, { userId: collaboratorId }],
      },
    },
  });

  return run.id;
}

const statuses = async (...responses: Promise<{ statusCode: number }>[]) =>
  (await Promise.all(responses)).map((response) => response.statusCode);

async function assertIdConflict(response: { statusCode: number; json: () => unknown }) {
  assert.equal(response.statusCode, 409);
  assert.deepEqual(response.json(), { error: 'ID_CONFLICT' });
}

async function withoutId() {
  await check('P-3, run without id: a repeated request creates two', async () => {
    await withHeldCommit(async ({ api, held, release }) => {
      const first = createRun({ title: 'P-3' }, api);
      await held;

      assert.deepEqual((await call(app, ownerId, 'GET', '/api/runs')).json(), []);

      const second = await createRun({ title: 'P-3' });
      release();

      assert.deepEqual([(await first).statusCode, second.statusCode], [201, 201]);
      assert.equal(await prisma.run.count({ where: { ownerId, title: 'P-3' } }), 2);
    });
  });

  await check('P-3, Pokémon without id: a repeated request creates two', async () => {
    const runId = await newRun();

    await withHeldCommit(async ({ api, held, release }) => {
      const first = register(runId, { speciesId: 25 }, api);
      await held;

      const visible = await call(app, ownerId, 'GET', `/api/runs/${runId}/pokemon`);
      assert.deepEqual(visible.json(), { pokemon: [] });

      // El candado hace esperar a la repetición, pero no la reconoce.
      const second = register(runId, { speciesId: 25 });
      await untilSomeoneWaits();
      release();

      assert.deepEqual(await statuses(first, second), [201, 201]);
      assert.equal(await prisma.runPokemon.count({ where: { runId } }), 2);
    });
  });
}

async function runsWithId() {
  await check('Run: the same sequence with the same id leaves only one', async () => {
    const id = randomUUID();

    await withHeldCommit(async ({ api, held, release }) => {
      const first = createRun({ id, title: 'Una' }, api);
      await held;

      assert.equal((await call(app, ownerId, 'GET', `/api/runs/${id}`)).statusCode, 404);

      const second = createRun({ id, title: 'Una' });
      await untilSomeoneWaits();
      release();

      assert.deepEqual(await statuses(first, second), [201, 200]);
      assert.deepEqual((await second).json(), (await first).json());
      assert.equal(await prisma.run.count({ where: { ownerId } }), 1);
      assert.equal(await prisma.runParticipant.count({ where: { runId: id } }), 1);
    });
  });

  await check('Run: many simultaneous requests with one id create one', async () => {
    const id = randomUUID();
    const codes = await statuses(
      ...Array.from({ length: 5 }, () => createRun({ id, title: 'Una' })),
    );

    assert.deepEqual(codes.sort(), [200, 200, 200, 200, 201]);
    assert.equal(await prisma.run.count({ where: { ownerId } }), 1);
  });

  await check('Run: whoever waits for a write that is rolled back creates it', async () => {
    const id = randomUUID();
    let waiting!: ReturnType<typeof createRun>;

    await assert.rejects(
      blocker.$transaction(async (tx) => {
        await tx.run.create({ data: { id, ownerId, title: 'Se deshace' } });
        waiting = createRun({ id, title: 'Queda' });
        await untilSomeoneWaits();
        throw new Error('rollback');
      }),
      /rollback/,
    );

    assert.equal((await waiting).statusCode, 201);
    assert.equal((await waiting).json().title, 'Queda');
  });

  await check('Run: the wait for a stuck write has a limit and saves nothing', async () => {
    const id = randomUUID();

    await assert.rejects(
      blocker.$transaction(
        async (tx) => {
          await tx.run.create({ data: { id, ownerId, title: 'Trabada' } });

          const response = await createRun({ id, title: 'Espera' });

          assert.equal(response.statusCode, 503);
          assert.equal(response.json().error, 'DATABASE_BUSY');
          throw new Error('rollback');
        },
        { timeout: 10_000 },
      ),
      /rollback/,
    );

    assert.equal(await prisma.run.count({ where: { ownerId } }), 0);
  });

  for (const [name, reachesServer, retried] of [
    ['after COMMIT', true, 200],
    ['before COMMIT', false, 201],
  ] as const) {
    await check(`Run: the answer is lost ${name} and the retry gives ${retried}`, async () => {
      const id = randomUUID();

      await withLostCommit(reachesServer, async (api) => {
        const lost = await createRun({ id, title: 'Una' }, api);

        assert.equal(lost.statusCode, 500);
        assert.equal(lost.json().error, 'WRITE_OUTCOME_UNKNOWN');
      });

      assert.equal((await createRun({ id, title: 'Una' })).statusCode, retried);
      assert.equal(await prisma.run.count({ where: { ownerId } }), 1);
      assert.equal(await prisma.runParticipant.count({ where: { runId: id } }), 1);
    });
  }

  await check(
    'Run: other data with the same id changes nothing and returns the current',
    async () => {
      const id = randomUUID();
      await createRun({ id, title: 'Original', description: 'x' });
      await call(app, ownerId, 'PATCH', `/api/runs/${id}`, { title: 'Renombrada' });
      const before = await prisma.run.findUniqueOrThrow({ where: { id } });

      const repeated = await createRun({ id, title: 'Distinta', description: 'y' });

      assert.equal(repeated.statusCode, 200);
      assert.equal(repeated.json().title, 'Renombrada');
      assert.equal(repeated.json().role, 'OWNER');
      assert.deepEqual(await prisma.run.findUniqueOrThrow({ where: { id } }), before);
    },
  );

  await check('Run: an id of another owner is a conflict, even for its collaborator', async () => {
    const id = await newRun(strangerId);

    await assertIdConflict(await createRun({ id, title: 'x' }));
    await assertIdConflict(await createRun({ id, title: 'x' }, app, collaboratorId));
  });

  await check('Run: two owners race for one id and only one gets it', async () => {
    const id = randomUUID();

    await withHeldCommit(async ({ api, held, release }) => {
      const first = createRun({ id, title: 'Privada' }, api, strangerId);
      await held;
      const second = createRun({ id, title: 'x' });
      await untilSomeoneWaits();
      release();

      assert.equal((await first).statusCode, 201);
      await assertIdConflict(await second);
      assert.equal(await prisma.runParticipant.count({ where: { runId: id } }), 1);
    });
  });

  await check(
    'Run: with the quota full, an existing one is recognized; a new one is not',
    async () => {
      const id = randomUUID();
      await createRun({ id, title: 'Primera' });
      await prisma.run.createMany({
        data: Array.from({ length: QUOTAS.runsPerUser - 1 }, () => ({ ownerId, title: 'x' })),
      });

      assert.equal((await createRun({ id, title: 'Primera' })).statusCode, 200);

      const other = await createRun({ id: randomUUID(), title: 'Otra' });
      assert.equal(other.statusCode, 409);
      assert.equal(other.json().error, 'QUOTA_EXCEEDED');
    },
  );

  await check('Run: the last place taken by the same id is not a quota error', async () => {
    const id = randomUUID();
    await prisma.run.createMany({
      data: Array.from({ length: QUOTAS.runsPerUser - 1 }, () => ({ ownerId, title: 'x' })),
    });

    // Las consultas son reales: solo se demora la cuenta de la segunda solicitud, que ya buscó el id.
    let searched!: () => void;
    let resume!: () => void;
    const hasSearched = new Promise<void>((resolve) => (searched = resolve));
    const canCount = new Promise<void>((resolve) => (resume = resolve));
    const paused = prisma.$extends({
      query: {
        run: {
          async count({ args, query }) {
            searched();
            await canCount;
            return query(args);
          },
        },
      },
    });
    const slow = apiOn(paused as unknown as DatabaseClient);

    try {
      const second = createRun({ id, title: 'Otra' }, slow);
      await hasSearched;
      const first = await createRun({ id, title: 'Una' });
      resume();

      assert.equal(first.statusCode, 201);
      assert.equal((await second).statusCode, 200, (await second).body);
      assert.deepEqual((await second).json(), first.json());

      const other = await createRun({ id: randomUUID(), title: 'x' });
      assert.equal(other.json().error, 'QUOTA_EXCEEDED');
      assert.equal(await prisma.run.count({ where: { ownerId } }), QUOTAS.runsPerUser);
    } finally {
      resume();
      await slow.close();
    }
  });

  await check('Run: finished is returned as it is; deleted is created again', async () => {
    const id = randomUUID();
    await createRun({ id, title: 'Una' });
    await prisma.run.update({
      where: { id },
      data: { finishedAt: new Date(), outcome: 'completed', status: 'COMPLETED' },
    });

    const finished = await createRun({ id, title: 'Una' });
    assert.deepEqual([finished.statusCode, finished.json().status], [200, 'COMPLETED']);

    // Riesgo aceptado: no queda registro de los ids eliminados.
    await prisma.run.delete({ where: { id } });
    assert.equal((await createRun({ id, title: 'Una' })).statusCode, 201);
  });

  await check('An id that is not a UUID is rejected in both', async () => {
    assert.equal((await createRun({ id: 'x', title: 'Una' })).statusCode, 400);
    assert.equal((await register(await newRun(), { id: 'x', speciesId: 1 })).statusCode, 400);
  });
}

async function pokemonWithId() {
  await check('Pokémon: the same sequence with the same id leaves only one', async () => {
    const runId = await newRun();
    const input = { id: randomUUID(), speciesId: 25, status: 'TEAM', teamSlot: 1 };

    await withHeldCommit(async ({ api, held, release }) => {
      const first = register(runId, input, api);
      await held;

      const visible = await call(app, ownerId, 'GET', `/api/runs/${runId}/pokemon`);
      assert.deepEqual(visible.json(), { pokemon: [] });

      const second = register(runId, input);
      await untilSomeoneWaits();
      release();

      // La posición la ocupa él mismo: no es un `TEAM_SLOT_OCCUPIED`.
      assert.deepEqual(await statuses(first, second), [201, 200]);
      assert.deepEqual((await second).json(), (await first).json());
      assert.equal(await prisma.runPokemon.count({ where: { runId } }), 1);
      assert.equal(await prisma.runEvent.count({ where: { runId } }), 0);
      assert.deepEqual(published, [runId, runId]);
    });
  });

  for (const [name, reachesServer, retried] of [
    ['after COMMIT', true, 200],
    ['before COMMIT', false, 201],
  ] as const) {
    await check(`Pokémon: the answer is lost ${name} and the retry gives ${retried}`, async () => {
      const runId = await newRun();
      const input = { id: randomUUID(), speciesId: 25 };

      await withLostCommit(reachesServer, async (api) => {
        assert.equal((await register(runId, input, api)).json().error, 'WRITE_OUTCOME_UNKNOWN');
      });
      assert.deepEqual(published, []);

      assert.equal((await register(runId, input)).statusCode, retried);
      assert.equal(await prisma.runPokemon.count({ where: { runId } }), 1);
      // El reintento repara lo que la primera respuesta no llegó a publicar.
      assert.deepEqual(published, [runId]);
    });
  }

  await check(
    'Pokémon: other data with the same id returns the current one, untouched',
    async () => {
      const runId = await newRun();
      const id = randomUUID();
      const url = `/api/runs/${runId}/pokemon/${id}`;
      await register(runId, { id, speciesId: 25, nickname: 'Pika' });
      await call(app, ownerId, 'PATCH', url, { level: 40 });
      await call(app, ownerId, 'PATCH', `${url}/move`, { status: 'FAINTED' });
      const before = await prisma.runPokemon.findUniqueOrThrow({ where: { id } });

      const repeated = await register(runId, { id, speciesId: 1, status: 'TEAM', teamSlot: 3 });
      const { pokemon } = repeated.json();

      assert.equal(repeated.statusCode, 200);
      assert.deepEqual(
        [pokemon.speciesId, pokemon.nickname, pokemon.level, pokemon.status, pokemon.teamSlot],
        [25, 'Pika', 40, 'FAINTED', null],
      );
      assert.deepEqual(await prisma.runPokemon.findUniqueOrThrow({ where: { id } }), before);
    },
  );

  await check('Pokémon: an id of another run is a conflict, not an occupied slot', async () => {
    const runId = await newRun();
    const team = { status: 'TEAM', teamSlot: 1 };

    for (const other of [await newRun(), await newRun(strangerId)]) {
      const id = randomUUID();
      await prisma.runPokemon.create({ data: { id, runId: other, speciesId: 150 } });

      await assertIdConflict(await register(runId, { id, speciesId: 25 }));
      await assertIdConflict(await register(runId, { id, speciesId: 25, ...team }));
    }

    assert.deepEqual(published, []);
    assert.equal((await register(runId, { speciesId: 1, ...team })).statusCode, 201);

    const occupied = await register(runId, { id: randomUUID(), speciesId: 1, ...team });
    assert.deepEqual(occupied.json(), { error: 'TEAM_SLOT_OCCUPIED' });
  });

  await check('Pokémon: a collaborator recognizes it; without access, it is a 404', async () => {
    const runId = await newRun();
    const input = { id: randomUUID(), speciesId: 25 };
    await register(runId, input);

    assert.equal((await register(runId, input, app, collaboratorId)).statusCode, 200);

    const outside = await register(runId, input, app, strangerId);
    assert.deepEqual([outside.statusCode, outside.json()], [404, { error: 'RUN_NOT_FOUND' }]);
  });

  await check('Pokémon: access revoked while the retry waits reveals nothing', async () => {
    const runId = await newRun();
    const input = { id: randomUUID(), speciesId: 25 };
    assert.equal((await register(runId, input, app, collaboratorId)).statusCode, 201);

    let retry!: ReturnType<typeof register>;

    await blocker.$transaction(async (tx) => {
      await lockRun(tx, runId);
      retry = register(runId, input, app, collaboratorId);
      await untilSomeoneWaits();
      await tx.runParticipant.deleteMany({ where: { runId, userId: collaboratorId } });
    });

    const response = await retry;
    assert.deepEqual([response.statusCode, response.json()], [404, { error: 'RUN_NOT_FOUND' }]);
  });

  await check('Pokémon: with the quota full, an existing one is recognized', async () => {
    const runId = await newRun();
    const input = { id: randomUUID(), speciesId: 25 };
    await register(runId, input);
    await prisma.runPokemon.createMany({
      data: Array.from({ length: QUOTAS.pokemonPerRun - 1 }, () => ({ runId, speciesId: 1 })),
    });

    assert.equal((await register(runId, input)).statusCode, 200);

    const other = await register(runId, { id: randomUUID(), speciesId: 25 });
    assert.equal(other.json().error, 'QUOTA_EXCEEDED');
  });

  await check(
    'Pokémon: a finished run rejects the retry; a deleted one is created again',
    async () => {
      const runId = await newRun();
      const input = { id: randomUUID(), speciesId: 25 };
      await register(runId, input);

      await prisma.runPokemon.delete({ where: { id: input.id } });
      assert.equal((await register(runId, input)).statusCode, 201);

      await prisma.run.update({
        where: { id: runId },
        data: { finishedAt: new Date(), outcome: 'completed' },
      });

      const finished = await register(runId, input);
      assert.deepEqual([finished.statusCode, finished.json().error], [409, 'RUN_FINISHED']);

      // La reconsulta sí sigue disponible.
      const list = await call(app, ownerId, 'GET', `/api/runs/${runId}/pokemon`);
      assert.equal(list.json().pokemon[0].id, input.id);
    },
  );
}

async function invitations() {
  await check(
    'Invitation: the answer is lost after COMMIT and the same person repeats',
    async () => {
      const runId = await newRun();
      const created = await call(app, ownerId, 'POST', `/api/runs/${runId}/invitations`);
      const { token } = created.json();
      const accept = (api = app) =>
        call(api, strangerId, 'POST', `/api/invitations/${token}/accept`);

      await withLostCommit(true, async (api) => {
        assert.equal((await accept(api)).json().error, 'WRITE_OUTCOME_UNKNOWN');
      });

      const repeated = await accept();
      assert.deepEqual([repeated.statusCode, repeated.json()], [200, { runId }]);

      const where = { runId, userId: strangerId };
      assert.equal(await prisma.runParticipant.count({ where }), 1);

      await prisma.runParticipant.deleteMany({ where });
      assert.equal((await accept()).statusCode, 404);
      assert.equal(await prisma.runParticipant.count({ where }), 0);
    },
  );
}

async function acrossProcesses() {
  await check('The API dies after COMMIT, restarts paused and then open: one of each', async () => {
    const runId = await newRun();
    const id = randomUUID();
    const pokemon = { id: randomUUID(), speciesId: 25 };
    const path = `/api/runs/${runId}/pokemon`;

    const lossy = await openDatabaseLosingCommit(true);
    const first = await startApi({ databaseUrl: lossy.url });

    try {
      assert.equal((await post(first, '/api/runs', { id, title: 'Una' })).status, 500);
      assert.equal((await post(first, path, pokemon)).status, 500);
    } finally {
      await first.stop();
      await lossy.close();
    }

    const paused = await startApi({ env: { RUN_WRITES_PAUSED: 'true' } });

    try {
      for (const response of [
        await post(paused, '/api/runs', { id, title: 'Una' }),
        await post(paused, path, pokemon),
      ]) {
        assert.equal(response.status, 503);
        assert.equal((await response.json()).error, 'WRITES_PAUSED');
      }
    } finally {
      await paused.stop();
    }

    const restarted = await startApi();

    try {
      assert.equal((await post(restarted, '/api/runs', { id, title: 'Una' })).status, 200);
      assert.equal((await post(restarted, path, pokemon)).status, 200);
    } finally {
      await restarted.stop();
    }

    assert.equal(await prisma.run.count({ where: { ownerId } }), 2);
    assert.equal(await prisma.runPokemon.count({ where: { runId } }), 1);
  });
}

try {
  await prisma.user.createMany({
    data: [ownerId, strangerId, collaboratorId].map((id) => ({ id, displayName: 'T' })),
  });
  await prisma.session.create({
    data: { userId: ownerId, tokenHash: session.tokenHash, expiresAt: session.expiresAt },
  });

  console.log('Checking the identity of new entities in PostgreSQL...');

  await withoutId();
  await runsWithId();
  await pokemonWithId();
  await invitations();
  await acrossProcesses();
} catch (error) {
  failures.push('setup');
  console.error(error);
} finally {
  await app.close();
  await prisma.user.deleteMany({ where: { id: { in: [ownerId, strangerId, collaboratorId] } } });
  await Promise.all([prisma.$disconnect(), blocker.$disconnect()]);
}

if (failures.length > 0) {
  console.error(`\n${failures.length} write identity checks failed.`);
  process.exitCode = 1;
} else {
  console.log('\nAll write identity checks passed.');
}
