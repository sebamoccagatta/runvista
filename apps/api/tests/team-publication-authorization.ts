// Autorización y sincronización interna del equipo (R-1), de punta a punta: HTTP, PostgreSQL y
// un cliente SSE como el de OBS. Crea y borra un trigger: usar solo una base local descartable.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';

import { buildApp } from '../src/app.js';
import { createPrismaClient } from '../src/db/prisma.js';

import { RunCollaboratorService } from '../src/modules/run-collaborators/run-collaborator.service.js';
import { overlayEventBus } from '../src/modules/run-overlays/overlay-events.js';
import { RunOverlayService } from '../src/modules/run-overlays/run-overlay.service.js';
import { createDefaultOverlayLayout } from '../src/modules/run-overlays/run-overlay.schemas.js';
import { RunPokemonService } from '../src/modules/run-pokemon/run-pokemon.service.js';
import { RunPokemonPublicationService } from '../src/modules/run-pokemon/run-pokemon-publication.service.js';
import { createTeamAutoPublisher } from '../src/modules/run-pokemon/team-auto-publisher.js';
import { TeamSynchronizer } from '../src/modules/run-pokemon/team-synchronizer.js';
import { RunService } from '../src/modules/runs/run.service.js';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required');
}

if (
  process.env.NODE_ENV === 'production' ||
  !['localhost', '127.0.0.1'].includes(new URL(databaseUrl).hostname)
) {
  throw new Error('Integration tests must run against a local database');
}

const origin = 'http://localhost:5173';
const prisma = createPrismaClient(databaseUrl);

const ownerId = randomUUID();
const collaboratorId = randomUUID();
const strangerId = randomUUID();
const runIds: string[] = [];
const failures: string[] = [];

const errors: unknown[] = [];
const publisher = createTeamAutoPublisher({
  synchronizer: new TeamSynchronizer(prisma),
  notify: (runId, version) => overlayEventBus.publishTeam(runId, version),
  logger: { info: () => {}, warn: () => {}, error: (details) => errors.push(details) },
  retryDelaysMs: [100, 200, 400, 800, 1_600],
});

let syncRequests = 0;
let beforeFirstAttempt: (() => Promise<unknown>) | null = null;

const resolveActorId = (request: { headers: Record<string, unknown> }) =>
  (request.headers['x-test-actor'] as string | undefined) ?? null;

const overlays = new RunOverlayService(prisma);

const app = buildApp({
  allowedOrigins: [origin],
  logStream: new Writable({ write: (_chunk, _encoding, done) => done() }),
  runs: { service: new RunService(prisma), resolveActorId },
  runCollaborators: { service: new RunCollaboratorService(prisma), resolveActorId },
  runPokemon: {
    service: new RunPokemonService(prisma),
    resolveActorId,
    onTeamMayHaveChanged: async (...args) => {
      syncRequests += 1;
      await beforeFirstAttempt?.();
      await publisher(...args);
    },
  },
  pokemonPublication: { service: new RunPokemonPublicationService(prisma), resolveActorId },
  obsOverlays: { service: overlays, resolveActorId },
});

/** Conflictos de serialización reales de PostgreSQL (40001) en cada publicación. */
async function rejectPublications() {
  await prisma.$executeRawUnsafe(`
    CREATE OR REPLACE FUNCTION test_reject_publication() RETURNS trigger AS $$
    BEGIN RAISE EXCEPTION 'forced conflict' USING ERRCODE = '40001'; END
    $$ LANGUAGE plpgsql`);
  await prisma.$executeRawUnsafe(`
    CREATE OR REPLACE TRIGGER test_reject_publication
    BEFORE INSERT OR UPDATE ON "RunPublishedTeam"
    FOR EACH ROW EXECUTE FUNCTION test_reject_publication()`);
}

async function allowPublications() {
  await prisma.$executeRawUnsafe(
    'DROP TRIGGER IF EXISTS test_reject_publication ON "RunPublishedTeam"',
  );
  await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS test_reject_publication');
}

async function check(name: string, test: () => Promise<void>) {
  try {
    await test();
    assert.deepEqual(errors, []);
    console.log(`✓ ${name}`);
  } catch (error) {
    failures.push(name);
    console.error(`✗ ${name}\n  ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    beforeFirstAttempt = null;
    errors.length = 0;
    await allowPublications();
  }
}

async function waitFor(condition: () => boolean | Promise<boolean>, timeoutMs = 4_000) {
  const deadline = Date.now() + timeoutMs;

  while (!(await condition()) && Date.now() < deadline) {
    await sleep(25);
  }
}

/** Partida publicada con nivel 20, un colaborador y una fuente de OBS conectada por SSE. */
async function createScenario(baseUrl: string) {
  const runId = randomUUID();
  const token = randomUUID().replaceAll('-', '').repeat(2);
  const pokemonId = randomUUID();

  runIds.push(runId);

  await prisma.run.create({
    data: {
      id: runId,
      title: 'Authorization test',
      ownerId,
      participants: { create: { userId: collaboratorId, role: 'PLAYER' } },
      overlays: {
        create: {
          name: 'OBS',
          layout: createDefaultOverlayLayout() as never,
          obsPublicId: token,
        },
      },
      pokemon: {
        create: { id: pokemonId, speciesId: 25, level: 20, status: 'TEAM', teamSlot: 1 },
      },
    },
  });

  const call = async (
    actorId: string | null,
    method: 'POST' | 'PATCH' | 'DELETE',
    path: string,
    payload?: object,
    requestOrigin = origin,
  ) =>
    (
      await app.inject({
        method,
        url: `/api/runs/${runId}${path}`,
        headers: { origin: requestOrigin, ...(actorId && { 'x-test-actor': actorId }) },
        ...(payload && { payload }),
      })
    ).statusCode;

  assert.equal(await call(ownerId, 'POST', '/pokemon/publish'), 200);

  const controller = new AbortController();
  const response = await fetch(`${baseUrl}/api/obs/overlays/${token}/events`, {
    signal: controller.signal,
  });

  let received = '';

  const reading = (async () => {
    const decoder = new TextDecoder();

    for await (const chunk of response.body!) {
      received += decoder.decode(chunk as Uint8Array, { stream: true });
    }
  })().catch(() => {});

  await waitFor(() => received.includes('event: connected'));

  return {
    runId,
    pokemonId,
    call,
    setLevel: (actorId: string | null, level: number) =>
      call(actorId, 'PATCH', `/pokemon/${pokemonId}`, { level }),
    /** Lo que muestra OBS: se pide por HTTP con el enlace, como hace la fuente. */
    obsLevel: async () => {
      const overlay = await fetch(`${baseUrl}/api/obs/overlays/${token}`);

      return overlay.ok
        ? ((await overlay.json()) as { pokemon: { level: number }[] }).pokemon[0]?.level
        : null;
    },
    version: async () =>
      (await prisma.runPublishedTeam.findUnique({ where: { runId } }))?.version ?? null,
    published: () => received.split('event: team-published').length - 1,
    received: () => received,
    disconnect: async () => {
      controller.abort();
      await reading;
    },
  };
}

type Scenario = Awaited<ReturnType<typeof createScenario>>;

async function expectRecovered(scenario: Scenario, level: number) {
  await allowPublications();
  await waitFor(() => scenario.published() > 0);

  assert.equal(await scenario.obsLevel(), level, 'OBS kept the stale team');
  assert.equal(scenario.published(), 1, 'OBS was not notified exactly once');
}

async function run() {
  await prisma.$connect();

  const baseUrl = await app.listen({ host: '127.0.0.1', port: 0 });

  await prisma.user.createMany({
    data: [ownerId, collaboratorId, strangerId].map((id) => ({ id, displayName: 'Auth test' })),
  });

  const scenario = async (test: (scenario: Scenario) => Promise<void>) => {
    const current = await createScenario(baseUrl);

    syncRequests = 0;

    try {
      await test(current);
    } finally {
      await current.disconnect();
    }
  };

  await check('Publishes the collaborator’s pending change after they are removed', () =>
    scenario(async (s) => {
      await rejectPublications();
      assert.equal(await s.setLevel(collaboratorId, 21), 200);
      assert.equal(await s.call(ownerId, 'DELETE', `/collaborators/${collaboratorId}`), 204);
      assert.equal(await s.obsLevel(), 20);
      await expectRecovered(s, 21);
    }),
  );

  await check('Publishes the collaborator’s pending change after they leave', () =>
    scenario(async (s) => {
      await rejectPublications();
      assert.equal(await s.setLevel(collaboratorId, 21), 200);
      assert.equal(await s.call(collaboratorId, 'POST', '/leave'), 204);
      await expectRecovered(s, 21);
    }),
  );

  await check('Publishes the owner’s change when a revoked collaborator changed later', () =>
    scenario(async (s) => {
      await rejectPublications();
      assert.equal(await s.setLevel(ownerId, 21), 200);
      assert.equal(
        await s.call(collaboratorId, 'PATCH', `/pokemon/${s.pokemonId}`, { nickname: 'Pika' }),
        200,
      );
      assert.equal(await s.call(ownerId, 'DELETE', `/collaborators/${collaboratorId}`), 204);
      await expectRecovered(s, 21);
    }),
  );

  await check('Publishes a saved change whose author is removed before the first attempt', () =>
    scenario(async (s) => {
      beforeFirstAttempt = () => s.call(ownerId, 'DELETE', `/collaborators/${collaboratorId}`);
      assert.equal(await s.setLevel(collaboratorId, 21), 200);
      await expectRecovered(s, 21);
    }),
  );

  await check('Ends the recovery of a deleted run without publishing', () =>
    scenario(async (s) => {
      await rejectPublications();
      assert.equal(await s.setLevel(collaboratorId, 21), 200);
      assert.equal(await s.call(ownerId, 'DELETE', ''), 204);
      await allowPublications();
      await sleep(600);
      assert.equal(await s.version(), null);
      assert.equal(await s.obsLevel(), null);
      assert.equal(s.published(), 0);
    }),
  );

  await check('Concurrent changes and retries end on the last committed state', () =>
    scenario(async (s) => {
      await rejectPublications();
      const statuses = await Promise.all(
        Array.from({ length: 8 }, (_, index) =>
          s.setLevel(index % 2 === 0 ? ownerId : collaboratorId, 30 + index),
        ),
      );
      assert.deepEqual(statuses, Array(8).fill(200));
      assert.equal(await s.call(ownerId, 'DELETE', `/collaborators/${collaboratorId}`), 204);
      await allowPublications();

      const row = await prisma.runPokemon.findUniqueOrThrow({ where: { id: s.pokemonId } });
      const before = (await s.version())!;

      // Compiten con el reintento pendiente por publicar el mismo estado.
      await Promise.all(Array.from({ length: 4 }, () => publisher(s.runId)));
      await waitFor(async () => (await s.obsLevel()) === row.level);
      await sleep(400);

      assert.equal(await s.obsLevel(), row.level);
      assert.equal(await s.version(), before + 1);
    }),
  );

  await check('Rejects manual publications without permission', () =>
    scenario(async (s) => {
      await prisma.runPokemon.update({ where: { id: s.pokemonId }, data: { level: 99 } });
      assert.equal(await s.call(strangerId, 'POST', '/pokemon/publish'), 404);
      assert.equal(await s.call(null, 'POST', '/pokemon/publish'), 401);
      assert.equal(await s.call(collaboratorId, 'POST', '/leave'), 204);
      assert.equal(await s.call(collaboratorId, 'POST', '/pokemon/publish'), 404);
      assert.equal(await s.obsLevel(), 20);
      assert.equal(await s.version(), 1);
      assert.equal(s.published(), 0);
      assert.equal(await s.call(ownerId, 'POST', '/pokemon/publish'), 200);
      assert.equal(await s.obsLevel(), 99);
    }),
  );

  await check('Rejected changes never request an internal publication', () =>
    scenario(async (s) => {
      const pokemon = `/pokemon/${s.pokemonId}`;
      const create = { speciesId: 6, status: 'TEAM', teamSlot: 2 };

      // Una diferencia sin publicar delataría una sincronización que no debía ocurrir.
      await prisma.runPokemon.update({ where: { id: s.pokemonId }, data: { level: 99 } });

      assert.equal(await s.call(strangerId, 'POST', '/pokemon', create), 404);
      assert.equal(await s.setLevel(strangerId, 50), 404);
      assert.equal(await s.call(strangerId, 'PATCH', `${pokemon}/move`, { status: 'BOX' }), 404);
      assert.equal(await s.setLevel(null, 50), 401);
      assert.equal(await s.setLevel(ownerId, 9999), 400);
      assert.equal(
        await s.call(ownerId, 'PATCH', pokemon, { level: 50 }, 'https://evil.example'),
        403,
      );
      assert.equal(await s.call(ownerId, 'POST', '/pokemon', { ...create, teamSlot: 1 }), 409);
      assert.equal(await s.call(ownerId, 'DELETE', `/collaborators/${collaboratorId}`), 204);
      assert.equal(await s.setLevel(collaboratorId, 50), 404);

      assert.equal(syncRequests, 0);
      assert.equal(await s.obsLevel(), 20);
      assert.equal(s.published(), 0);
    }),
  );
}

try {
  await run();
} catch (error) {
  failures.push('setup');
  console.error(error);
} finally {
  try {
    await publisher.close();
    await app.close();
    await allowPublications();
    await prisma.run.deleteMany({ where: { id: { in: runIds } } });
    await prisma.user.deleteMany({
      where: { id: { in: [ownerId, collaboratorId, strangerId] } },
    });
  } finally {
    await prisma.$disconnect();
  }
}

if (failures.length > 0) {
  console.error(`\n${failures.length} authorization check(s) failed.`);
  process.exitCode = 1;
} else {
  console.log('\nAll publication authorization checks passed.');
}
