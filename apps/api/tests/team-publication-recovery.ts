// Recuperación de publicaciones (H-06) y claves retiradas del catálogo (H-07) contra un
// PostgreSQL real. Crea y borra un trigger: usar solo una base local descartable.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import { createPrismaClient } from '../src/db/prisma.js';

import { RunOverlayService } from '../src/modules/run-overlays/run-overlay.service.js';
import { createDefaultOverlayLayout } from '../src/modules/run-overlays/run-overlay.schemas.js';
import { RunPokemonService } from '../src/modules/run-pokemon/run-pokemon.service.js';
import { createTeamAutoPublisher } from '../src/modules/run-pokemon/team-auto-publisher.js';
import { TeamSynchronizer } from '../src/modules/run-pokemon/team-synchronizer.js';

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

const prisma = createPrismaClient(databaseUrl);
const pokemonService = new RunPokemonService(prisma);
const synchronizer = new TeamSynchronizer(prisma);
const overlays = new RunOverlayService(prisma);

const ownerId = randomUUID();
const runIds: string[] = [];
const failures: string[] = [];

async function check(name: string, test: () => Promise<void>) {
  try {
    await test();
    console.log(`✓ ${name}`);
  } catch (error) {
    failures.push(name);
    console.error(`✗ ${name}\n  ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await allowPublications();
  }
}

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

async function createPublishedRun() {
  const runId = randomUUID();
  const token = randomUUID().replaceAll('-', '').repeat(2);

  runIds.push(runId);

  await prisma.run.create({ data: { id: runId, title: 'Recovery test', ownerId } });
  await prisma.runOverlay.create({
    data: {
      runId,
      name: 'OBS',
      layout: createDefaultOverlayLayout() as never,
      obsPublicId: token,
    },
  });

  const created = await pokemonService.create(ownerId, runId, {
    speciesId: 25,
    nickname: 'Pika',
    level: 20,
    isShiny: false,
    status: 'TEAM',
    teamSlot: 1,
  });

  assert.ok(created.found);

  await synchronizer.synchronize(runId);

  return { runId, token, pokemonId: created.pokemon.id };
}

function createPublisher(retryDelaysMs = [100, 200, 400, 800]) {
  const notifications: number[] = [];
  const errors: unknown[] = [];

  const publish = createTeamAutoPublisher({
    synchronizer,
    notify: (_runId, version) => notifications.push(version),
    logger: { info: () => {}, warn: () => {}, error: (details) => errors.push(details) },
    retryDelaysMs,
  });

  return { publish, notifications, errors };
}

async function obsLevel(token: string) {
  return (await overlays.getPublicOverlay(token))?.pokemon[0]?.level;
}

async function waitFor(condition: () => boolean | Promise<boolean>, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;

  while (!(await condition()) && Date.now() < deadline) {
    await sleep(25);
  }
}

async function run() {
  await prisma.$connect();
  await prisma.user.create({ data: { id: ownerId, displayName: 'Recovery Owner' } });

  await check('H-06: OBS catches up after the last publication exhausts its attempts', async () => {
    const { runId, token, pokemonId } = await createPublishedRun();
    const { publish, notifications } = createPublisher();

    await rejectPublications();
    await pokemonService.update(ownerId, runId, pokemonId, { level: 21 });
    await publish(runId).catch(() => {});

    // El cambio está guardado, pero OBS sigue con el equipo anterior.
    assert.equal(await obsLevel(token), 20);

    await allowPublications();
    await waitFor(() => notifications.length > 0);

    assert.equal(await obsLevel(token), 21, 'OBS kept the stale team');
    assert.equal(notifications.length, 1);
    await publish.close();
  });

  await check('H-06: a recovery publishes the newest team, never the one that failed', async () => {
    const { runId, token, pokemonId } = await createPublishedRun();
    const { publish, notifications } = createPublisher();

    await rejectPublications();
    await pokemonService.update(ownerId, runId, pokemonId, { level: 21 });
    await publish(runId).catch(() => {});
    await pokemonService.update(ownerId, runId, pokemonId, { level: 22 });
    await allowPublications();
    await waitFor(() => notifications.length > 0);

    assert.equal(await obsLevel(token), 22, 'OBS kept the stale team');
    await publish.close();
  });

  await check('H-06: concurrent changes over a flaky database end up published', async () => {
    const { runId, token, pokemonId } = await createPublishedRun();
    const { publish } = createPublisher();

    await rejectPublications();

    await Promise.all(
      Array.from({ length: 10 }, async (_, index) => {
        await pokemonService
          .update(ownerId, runId, pokemonId, { level: 30 + index })
          .catch(() => {});
        await publish(runId).catch(() => {});
      }),
    );

    await pokemonService.update(ownerId, runId, pokemonId, { level: 50 });
    await allowPublications();
    await waitFor(async () => (await obsLevel(token)) === 50);

    assert.equal(await obsLevel(token), 50, 'OBS kept the stale team');
    await publish.close();
  });

  await check('H-06: deleting the run ends its recovery without errors', async () => {
    const { runId, pokemonId } = await createPublishedRun();
    const { publish, notifications, errors } = createPublisher();

    await rejectPublications();
    await pokemonService.update(ownerId, runId, pokemonId, { level: 21 });
    await publish(runId);
    await prisma.run.delete({ where: { id: runId } });
    await allowPublications();
    await sleep(400);

    assert.deepEqual(errors, []);
    assert.deepEqual(notifications, []);
    assert.equal(await prisma.runPublishedTeam.findUnique({ where: { runId } }), null);
    await publish.close();
  });

  await check('H-06: closing stops the recovery and leaves the database alone', async () => {
    const { runId, token, pokemonId } = await createPublishedRun();
    const { publish } = createPublisher();

    await rejectPublications();
    await pokemonService.update(ownerId, runId, pokemonId, { level: 21 });
    await publish(runId);
    await publish.close();
    await allowPublications();
    await sleep(400);

    assert.equal(await obsLevel(token), 20);
  });

  await check('H-07: OBS keeps the team when a published key left the catalog', async () => {
    const { runId, token } = await createPublishedRun();
    const { team } = await prisma.runPublishedTeam.findUniqueOrThrow({ where: { runId } });
    const retired = (team as Record<string, unknown>[]).map((member) => ({
      ...member,
      heldItem: 'retired-item',
      pokeBall: 'retired-ball',
    }));

    await prisma.runPublishedTeam.update({ where: { runId }, data: { team: retired as never } });

    const overlay = await overlays.getPublicOverlay(token);

    assert.ok(overlay, 'the public overlay disappeared');
    assert.equal(overlay.pokemon[0]?.nickname, 'Pika');
    assert.equal(overlay.pokemon[0]?.heldItem, null);
    assert.equal(overlay.pokemon[0]?.pokeBall, null);

    // Leer no reescribe lo guardado.
    const after = await prisma.runPublishedTeam.findUniqueOrThrow({ where: { runId } });

    assert.deepEqual(after.team, retired);
  });

  await check('H-07: a retired key in the live team does not block new publications', async () => {
    const { runId, token, pokemonId } = await createPublishedRun();

    await prisma.runPokemon.update({
      where: { id: pokemonId },
      data: { heldItem: 'retired-item', level: 21 },
    });

    const result = await synchronizer.synchronize(runId);

    assert.ok(result.found && result.changed);
    assert.equal(await obsLevel(token), 21);

    // La fila del usuario conserva su clave original.
    const row = await prisma.runPokemon.findUniqueOrThrow({ where: { id: pokemonId } });

    assert.equal(row.heldItem, 'retired-item');
  });
}

try {
  await run();
} catch (error) {
  failures.push('setup');
  console.error(error);
} finally {
  try {
    await allowPublications();
    await prisma.run.deleteMany({ where: { id: { in: runIds } } });
    await prisma.user.deleteMany({ where: { id: ownerId } });
  } finally {
    await prisma.$disconnect();
  }
}

if (failures.length > 0) {
  console.error(`\n${failures.length} recovery check(s) failed.`);
  process.exitCode = 1;
} else {
  console.log('\nAll publication recovery checks passed.');
}
