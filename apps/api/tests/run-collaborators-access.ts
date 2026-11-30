import 'dotenv/config';

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { createPrismaClient } from '../src/db/prisma.js';

import { RunBadgeService } from '../src/modules/run-badges/run-badge.service.js';
import { RunConfigurationService } from '../src/modules/run-configuration/run-configuration.service.js';
import { RunOverlayService } from '../src/modules/run-overlays/run-overlay.service.js';
import { createDefaultOverlayLayout } from '../src/modules/run-overlays/run-overlay.schemas.js';
import { RunPokemonPublicationService } from '../src/modules/run-pokemon/run-pokemon-publication.service.js';
import { RunPokemonService } from '../src/modules/run-pokemon/run-pokemon.service.js';
import { RunService } from '../src/modules/runs/run.service.js';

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
const runs = new RunService(prisma);
const pokemon = new RunPokemonService(prisma);
const badges = new RunBadgeService(prisma);
const configuration = new RunConfigurationService(prisma);
const publication = new RunPokemonPublicationService(prisma);
const overlays = new RunOverlayService(prisma);

const ownerId = randomUUID();
const collaboratorId = randomUUID();
const viewerId = randomUUID();
const strangerId = randomUUID();
const userIds = [ownerId, collaboratorId, viewerId, strangerId];

const runIds: string[] = [];

async function check(name: string, test: () => Promise<void>) {
  await test();
  console.log(`✓ ${name}`);
}

async function run() {
  await prisma.$connect();

  console.log('Checking collaborator access in PostgreSQL...');

  await prisma.user.createMany({
    data: [
      { id: ownerId, displayName: 'Collab Owner' },
      { id: collaboratorId, displayName: 'Collab Player' },
      { id: viewerId, displayName: 'Collab Viewer' },
      { id: strangerId, displayName: 'Collab Stranger' },
    ],
  });

  const run = await runs.create(ownerId, { title: 'Collaboration test' });
  runIds.push(run.id);

  // En esta etapa las invitaciones no existen: el colaborador se registra directamente.
  await prisma.runParticipant.create({
    data: { runId: run.id, userId: collaboratorId, role: 'PLAYER' },
  });
  await prisma.runParticipant.create({
    data: { runId: run.id, userId: viewerId, role: 'VIEWER' },
  });

  await check('The collaborator sees the run in their list and can open it', async () => {
    const listed = await runs.list(collaboratorId);

    assert.ok(listed.some((item) => item.id === run.id));

    const opened = await runs.getById(collaboratorId, run.id);

    assert.equal(opened?.id, run.id);
  });

  await check('A stranger and a viewer cannot open the run', async () => {
    assert.equal(await runs.getById(strangerId, run.id), null);
    assert.equal(await runs.getById(viewerId, run.id), null);

    const strangerRuns = await runs.list(strangerId);

    assert.equal(
      strangerRuns.some((item) => item.id === run.id),
      false,
    );
  });

  await check('The collaborator registers, edits and moves Pokémon', async () => {
    const created = await pokemon.create(collaboratorId, run.id, {
      speciesId: 25,
      nickname: 'Pika',
      level: 10,
      isShiny: false,
      status: 'TEAM',
      teamSlot: 1,
    });

    assert.ok(created.found);

    const id = created.pokemon.id;

    const edited = await pokemon.update(collaboratorId, run.id, id, { level: 11 });

    assert.ok(edited.found);
    assert.equal(edited.pokemon.level, 11);

    const boxed = await pokemon.move(collaboratorId, run.id, id, { status: 'BOX' });

    assert.ok(boxed.found);
    assert.equal(boxed.pokemon.status, 'BOX');

    const fainted = await pokemon.move(collaboratorId, run.id, id, { status: 'FAINTED' });

    assert.ok(fainted.found);
    assert.equal(fainted.pokemon.status, 'FAINTED');

    const listed = await pokemon.list(collaboratorId, run.id);

    assert.ok(listed.found);
    assert.equal(listed.pokemon.length, 1);
  });

  await check('The collaborator marks badges once the owner has set the game', async () => {
    await configuration.save(ownerId, run.id, { gameId: 'red', challengeType: 'NUZLOCKE' });

    const marked = await badges.setBadge(collaboratorId, run.id, 'kanto-boulder', true);

    assert.equal(marked.status, 'OK');

    const read = await badges.getBadges(collaboratorId, run.id);

    assert.ok(read.found && read.configured);
    assert.equal(read.badges.find((badge) => badge.key === 'kanto-boulder')?.obtained, true);
  });

  await check('The collaborator can publish the team to OBS', async () => {
    const result = await publication.publishIfChanged(collaboratorId, run.id);

    assert.ok(result.found);
  });

  await check('The collaborator cannot change the configuration', async () => {
    assert.equal(
      await configuration.getByRunId(collaboratorId, run.id).then((r) => r.found),
      false,
    );

    const saved = await configuration.save(collaboratorId, run.id, {
      gameId: 'gold',
      challengeType: 'NORMAL',
    });

    assert.equal(saved, null);

    const stored = await prisma.runConfiguration.findUniqueOrThrow({ where: { runId: run.id } });

    assert.equal(stored.gameId, 'red');
  });

  await check('The collaborator cannot create or read overlays', async () => {
    const created = await overlays.create(collaboratorId, run.id, {
      name: 'Colaborador',
      layout: createDefaultOverlayLayout(),
    });

    assert.equal(created.found, false);

    const listed = await overlays.list(collaboratorId, run.id);

    assert.equal(listed.found, false);
  });

  await check('The collaborator cannot edit or delete the run', async () => {
    assert.equal(await runs.update(collaboratorId, run.id, { title: 'Robado' }), null);
    assert.equal(await runs.remove(collaboratorId, run.id), false);

    const stored = await prisma.run.findUniqueOrThrow({ where: { id: run.id } });

    assert.equal(stored.title, 'Collaboration test');
  });

  await check('A viewer gets no write access to the team', async () => {
    const created = await pokemon.create(viewerId, run.id, {
      speciesId: 4,
      isShiny: false,
      status: 'BOX',
    });

    assert.equal(created.found, false);

    const marked = await badges.setBadge(viewerId, run.id, 'kanto-boulder', true);

    assert.equal(marked.status, 'RUN_NOT_FOUND');
  });

  await check('Access is per run: the collaborator cannot reach another owner run', async () => {
    const other = await runs.create(ownerId, { title: 'Other run' });
    runIds.push(other.id);

    assert.equal(await runs.getById(collaboratorId, other.id), null);

    const created = await pokemon.create(collaboratorId, other.id, {
      speciesId: 25,
      isShiny: false,
      status: 'BOX',
    });

    assert.equal(created.found, false);
  });

  await check('Removing the participant revokes access immediately', async () => {
    await prisma.runParticipant.deleteMany({
      where: { runId: run.id, userId: collaboratorId },
    });

    assert.equal(await runs.getById(collaboratorId, run.id), null);

    const created = await pokemon.create(collaboratorId, run.id, {
      speciesId: 25,
      isShiny: false,
      status: 'BOX',
    });

    assert.equal(created.found, false);
  });

  await check('The owner keeps full access', async () => {
    const created = await pokemon.create(ownerId, run.id, {
      speciesId: 25,
      isShiny: false,
      status: 'BOX',
    });

    assert.ok(created.found);

    const saved = await configuration.save(ownerId, run.id, {
      gameId: 'red',
      challengeType: 'NUZLOCKE',
    });

    assert.ok(saved);
  });
}

try {
  await run();

  console.log('\nAll collaborator access checks passed.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  try {
    await prisma.run.deleteMany({ where: { id: { in: runIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  } finally {
    await prisma.$disconnect();
  }
}
