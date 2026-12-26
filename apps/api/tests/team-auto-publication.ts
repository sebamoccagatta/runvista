import 'dotenv/config';

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { createPrismaClient } from '../src/db/prisma.js';

import { RunPokemonService } from '../src/modules/run-pokemon/run-pokemon.service.js';
import { RunPokemonPublicationService } from '../src/modules/run-pokemon/run-pokemon-publication.service.js';
import { createTeamAutoPublisher } from '../src/modules/run-pokemon/team-auto-publisher.js';
import { TeamSynchronizer } from '../src/modules/run-pokemon/team-synchronizer.js';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required');
}

const database = new URL(databaseUrl);

if (
  process.env.NODE_ENV === 'production' ||
  !['localhost', '127.0.0.1'].includes(database.hostname)
) {
  throw new Error('Integration tests must run against a local database');
}

const prisma = createPrismaClient(databaseUrl);
const pokemonService = new RunPokemonService(prisma);
const publication = new RunPokemonPublicationService(prisma);
const synchronizer = new TeamSynchronizer(prisma);

const ownerId = randomUUID();
const strangerId = randomUUID();
const runId = randomUUID();

async function check(name: string, test: () => Promise<void>) {
  await test();
  console.log(`✓ ${name}`);
}

async function stored() {
  return prisma.runPublishedTeam.findUnique({ where: { runId } });
}

async function run() {
  await prisma.$connect();

  console.log('Checking automatic team publication in PostgreSQL...');

  await prisma.user.createMany({
    data: [
      { id: ownerId, displayName: 'Auto Publication Owner' },
      { id: strangerId, displayName: 'Auto Publication Stranger' },
    ],
  });

  await prisma.run.create({
    data: { id: runId, title: 'Auto publication integration test', ownerId, status: 'ACTIVE' },
  });

  await check('Publishes nothing for an empty team that was never published', async () => {
    const result = await synchronizer.synchronize(runId);

    assert.deepEqual(result, { found: true, changed: false, version: null });
    assert.equal(await stored(), null);
  });

  await check('Rejects a user who does not own the run', async () => {
    const result = await publication.publish(strangerId, runId);

    assert.deepEqual(result, { found: false });
  });

  const charizard = await pokemonService.create(ownerId, runId, {
    speciesId: 6,
    nickname: 'Charizard',
    level: 50,
    isShiny: false,
    pokeBall: 'ultra-ball',
    status: 'TEAM',
    teamSlot: 1,
  });

  assert.ok(charizard.found);

  const charizardId = charizard.pokemon.id;

  await check('Publishes the first team and starts at version 1', async () => {
    const result = await synchronizer.synchronize(runId);

    assert.ok(result.found && result.changed);
    assert.equal(result.publication.version, 1);
    assert.equal(result.publication.pokemon.length, 1);
    assert.equal((await stored())?.version, 1);
  });

  await check('Does not publish again when nothing visible changed', async () => {
    const result = await synchronizer.synchronize(runId);

    assert.ok(result.found && !result.changed);
    assert.equal((await stored())?.version, 1);
  });

  await check('Publishes when a level changes', async () => {
    await pokemonService.update(ownerId, runId, charizardId, { level: 51 });

    const result = await synchronizer.synchronize(runId);

    assert.ok(result.found && result.changed);
    assert.equal(result.publication.version, 2);
    assert.equal(result.publication.pokemon[0]?.level, 51);
  });

  await check('Ignores changes to Pokémon that are in the box', async () => {
    const boxed = await pokemonService.create(ownerId, runId, {
      speciesId: 658,
      nickname: 'Greninja',
      level: 45,
      isShiny: false,
      status: 'BOX',
    });

    assert.ok(boxed.found);

    await pokemonService.update(ownerId, runId, boxed.pokemon.id, { level: 46, nickname: 'Rana' });

    const result = await synchronizer.synchronize(runId);

    assert.ok(result.found && !result.changed);
    assert.equal((await stored())?.version, 2);
  });

  await check('Publishes when a Pokémon leaves the team, and then stays quiet', async () => {
    await pokemonService.move(ownerId, runId, charizardId, { status: 'BOX' });

    const result = await synchronizer.synchronize(runId);

    assert.ok(result.found && result.changed);
    assert.equal(result.publication.version, 3);
    assert.deepEqual(result.publication.pokemon, []);

    const again = await synchronizer.synchronize(runId);

    assert.ok(again.found && !again.changed);
  });

  await check('Publishes an empty team after it had Pokémon', async () => {
    assert.deepEqual((await stored())?.team, []);
  });

  await check('Publishes when a Pokémon comes back to a different slot', async () => {
    await pokemonService.move(ownerId, runId, charizardId, { status: 'TEAM', teamSlot: 2 });

    const result = await synchronizer.synchronize(runId);

    assert.ok(result.found && result.changed);
    assert.equal(result.publication.version, 4);
    assert.equal(result.publication.pokemon[0]?.teamSlot, 2);
  });

  await check('Treats a snapshot published before Poké Balls as unchanged', async () => {
    const snapshot = (await stored())?.team as Record<string, unknown>[];

    const legacy = snapshot.map((member) => {
      const copy = { ...member };

      delete copy.pokeBall;

      return copy;
    });

    // El equipo actual tiene la ball en null, igual que un snapshot sin el campo.
    await pokemonService.update(ownerId, runId, charizardId, { pokeBall: null });
    await prisma.runPublishedTeam.update({ where: { runId }, data: { team: legacy as never } });

    const result = await synchronizer.synchronize(runId);

    assert.ok(result.found && !result.changed);
  });

  await check('Republishes when the stored snapshot is unreadable', async () => {
    await prisma.runPublishedTeam.update({ where: { runId }, data: { team: 'corrupt' as never } });

    const result = await synchronizer.synchronize(runId);

    assert.ok(result.found && result.changed);
  });

  await check('Publishes once when two changes arrive at the same time', async () => {
    const before = (await stored())?.version ?? 0;
    const notifications: number[] = [];

    const publishTeam = createTeamAutoPublisher({
      synchronizer,
      notify: (_runId, version) => notifications.push(version),
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    });

    await pokemonService.update(ownerId, runId, charizardId, { level: 60 });

    await Promise.all([publishTeam(runId), publishTeam(runId)]);

    assert.equal((await stored())?.version, before + 1);
    assert.deepEqual(notifications, [before + 1]);

    await publishTeam.close();
  });

  await check('Deletes the snapshot together with the run', async () => {
    await prisma.run.delete({ where: { id: runId } });

    assert.equal(await stored(), null);
  });
}

try {
  await run();

  console.log('\nAll automatic publication checks passed.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  try {
    await prisma.run.deleteMany({ where: { id: runId } });
    await prisma.user.deleteMany({ where: { id: { in: [ownerId, strangerId] } } });
  } finally {
    await prisma.$disconnect();
  }
}
