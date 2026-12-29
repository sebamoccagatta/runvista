// Candado por partida (DT-3), revocación concurrente (DT-6), convivencia con la publicación (T-6)
// y tiempos de espera (T-12), con los servicios reales y el pool de cinco conexiones.
//
// El orden no depende de esperas fijas: `blocker` retiene el candado y cada operación se lanza
// recién cuando PostgreSQL muestra que la anterior ya está en la cola.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';

import { buildApp } from '../src/app.js';
import { openDatabaseLosingCommit } from '../scripts/commit-loss-proxy.js';
import { openTestDatabase } from '../src/db/open-test-database.js';
import {
  DatabaseBusyError,
  runWriteTransaction,
  WRITE_TIMEOUTS,
  WriteOutcomeUnknownError,
  type WriteTransaction,
} from '../src/db/write-transaction.js';
import { RunBadgeService } from '../src/modules/run-badges/run-badge.service.js';
import {
  MAX_COLLABORATORS,
  RunCollaboratorService,
} from '../src/modules/run-collaborators/run-collaborator.service.js';
import { RunConfigurationService } from '../src/modules/run-configuration/run-configuration.service.js';
import { overlayEventBus } from '../src/modules/run-overlays/overlay-events.js';
import { createDefaultOverlayLayout } from '../src/modules/run-overlays/run-overlay.schemas.js';
import { RunOverlayService } from '../src/modules/run-overlays/run-overlay.service.js';
import { RunPokemonPublicationService } from '../src/modules/run-pokemon/run-pokemon-publication.service.js';
import { RunPokemonService } from '../src/modules/run-pokemon/run-pokemon.service.js';
import { createTeamAutoPublisher } from '../src/modules/run-pokemon/team-auto-publisher.js';
import { TeamSynchronizer } from '../src/modules/run-pokemon/team-synchronizer.js';
import { lockRun, writeToRun } from '../src/modules/runs/run-write.js';
import { RunService } from '../src/modules/runs/run.service.js';
import { QUOTAS } from '../src/security/quotas.js';

const POOL_SIZE = 5;
const origin = 'http://localhost:5173';

/** El cliente de la API, con su pool. `blocker` y `monitor` hacen de otras conexiones. */
const prisma = await openTestDatabase();
const blocker = await openTestDatabase();
const monitor = await openTestDatabase();

const ownerId = randomUUID();
const collaboratorId = randomUUID();
const guestId = randomUUID();
const otherGuestId = randomUUID();

const runs = new RunService(prisma);
const pokemon = new RunPokemonService(prisma);
const configuration = new RunConfigurationService(prisma);
const badges = new RunBadgeService(prisma);
const overlays = new RunOverlayService(prisma);
const collaborators = new RunCollaboratorService(prisma);
const synchronizer = new TeamSynchronizer(prisma);

const publisherErrors: unknown[] = [];
const publisher = createTeamAutoPublisher({
  synchronizer,
  notify: (runId, version) => overlayEventBus.publishTeam(runId, version),
  logger: { info: () => {}, warn: () => {}, error: (details) => publisherErrors.push(details) },
});

const resolveActorId = (request: { headers: Record<string, unknown> }) =>
  (request.headers['x-test-actor'] as string | undefined) ?? null;

const app = buildApp({
  allowedOrigins: [origin],
  logStream: new Writable({ write: (_chunk, _encoding, done) => done() }),
  runs: { service: runs, resolveActorId },
  runConfiguration: { service: configuration, resolveActorId },
  runBadges: { service: badges, resolveActorId },
  runOverlays: { service: overlays, resolveActorId },
  runCollaborators: { service: collaborators, resolveActorId },
  runPokemon: { service: pokemon, resolveActorId, onTeamMayHaveChanged: publisher },
});

const failures: string[] = [];

async function check(name: string, test: () => Promise<void>) {
  try {
    await test();
    assert.deepEqual(publisherErrors, []);
    console.log(`✓ ${name}`);
  } catch (error) {
    failures.push(name);
    publisherErrors.length = 0;
    console.error(`✗ ${name}\n  ${error instanceof Error ? error.stack : String(error)}`);
  } finally {
    // El tope de partidas por persona es de 25.
    await prisma.run.deleteMany({ where: { ownerId } });
  }
}

function call(
  actorId: string,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  payload?: object,
) {
  return app.inject({
    method,
    url,
    headers: { origin, 'x-test-actor': actorId },
    ...(payload && { payload }),
  });
}

/** Abre una transacción, ejecuta `work` y la deja abierta hasta que se llama a la función devuelta. */
async function holdOpen(
  client: typeof prisma,
  work: (tx: WriteTransaction) => Promise<unknown>,
): Promise<() => Promise<void>> {
  let release!: () => void;
  let ready!: () => void;

  const released = new Promise<void>((resolve) => (release = resolve));
  const isReady = new Promise<void>((resolve) => (ready = resolve));

  const transaction = client.$transaction(
    async (tx) => {
      await work(tx);
      ready();
      await released;
    },
    { timeout: 30_000, maxWait: 10_000 },
  );

  await Promise.race([isReady, transaction]);

  return async () => {
    release();
    await transaction;
  };
}

const holdRun = (runId: string, work?: (tx: WriteTransaction) => Promise<unknown>) =>
  holdOpen(blocker, async (tx) => {
    await lockRun(tx, runId);
    await work?.(tx);
  });

/** Espera a que haya exactamente `count` conexiones detenidas en un candado. */
async function untilWaiting(count: number) {
  const deadline = Date.now() + 1_500;

  for (;;) {
    const [state] = await monitor.$queryRaw<{ waiting: number }[]>`
      SELECT count(*)::int AS "waiting" FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'
    `;

    if (state?.waiting === count) return;

    assert.ok(Date.now() < deadline, `expected ${count} waiting, got ${state?.waiting}`);
    await sleep(5);
  }
}

/** Pone las operaciones en la cola del candado, una por una, y después lo suelta. */
async function inOrder<T extends unknown[]>(
  runId: string,
  operations: { [K in keyof T]: () => Promise<T[K]> },
  work?: (tx: WriteTransaction) => Promise<unknown>,
): Promise<T> {
  const release = await holdRun(runId, work);
  const pending: Promise<unknown>[] = [];

  try {
    for (const operation of operations) {
      pending.push(operation());
      await untilWaiting(pending.length);
    }
  } finally {
    await release();
  }

  return (await Promise.all(pending)) as T;
}

function recordEvents(runId: string) {
  const events: string[] = [];
  const stop = overlayEventBus.subscribeMember(runId, (event) => events.push(event.type));

  return { events, stop };
}

async function newRun() {
  const { run } = await runs.create(ownerId, { title: 'Concurrency' });

  await prisma.runParticipant.create({
    data: { runId: run.id, userId: collaboratorId, role: 'PLAYER' },
  });

  return run.id;
}

async function newPokemon(runId: string, teamSlot?: number) {
  const created = await pokemon.create(ownerId, runId, {
    speciesId: 25,
    level: 10,
    ...(teamSlot ? { status: 'TEAM' as const, teamSlot } : {}),
  });

  assert.ok(created.found);

  return created.pokemon.id;
}

async function newInvitation(runId: string) {
  const created = await collaborators.createInvitation(ownerId, runId);

  assert.equal(created.status, 'CREATED');

  return created.status === 'CREATED'
    ? { id: created.invitation.id, token: created.token }
    : assert.fail();
}

/** Las cinco conexiones tienen que poder estar ocupadas a la vez: si una se perdió, no llega. */
async function assertPoolIsWhole() {
  let inside = 0;
  let open!: () => void;
  const everyoneInside = new Promise<void>((resolve) => (open = resolve));

  await Promise.all(
    Array.from({ length: POOL_SIZE }, () =>
      prisma.$transaction(async (tx) => {
        const [settings] = await tx.$queryRaw<{ timeout: string }[]>`
          SELECT current_setting('statement_timeout') AS "timeout"
        `;

        assert.equal(settings?.timeout, '0', 'the timeout leaked into the pool');

        inside += 1;
        if (inside === POOL_SIZE) open();
        await everyoneInside;
      }),
    ),
  );
}

async function run() {
  await prisma.user.createMany({
    data: [ownerId, collaboratorId, guestId, otherGuestId].map((id) => ({ id, displayName: 'T' })),
  });

  console.log('Checking run writes under concurrency in PostgreSQL...');

  // ── Candado ────────────────────────────────────────────────────────────────────────────

  await check('Two writes on one run: the second one sees what the first one saved', async () => {
    const runId = await newRun();

    // Con 499, solo entra uno más. Sin el candado, los dos contarían 499 y entrarían.
    await prisma.runPokemon.createMany({
      data: Array.from({ length: QUOTAS.pokemonPerRun - 1 }, () => ({ runId, speciesId: 1 })),
    });

    const register = () => call(ownerId, 'POST', `/api/runs/${runId}/pokemon`, { speciesId: 25 });
    const [first, second] = await inOrder(runId, [register, register]);

    assert.equal(first.statusCode, 201);
    assert.equal(second.statusCode, 409);
    assert.equal(second.json().error, 'QUOTA_EXCEEDED');
    assert.equal(await prisma.runPokemon.count({ where: { runId } }), QUOTAS.pokemonPerRun);
  });

  await check('A write decides with the state saved while it was waiting', async () => {
    const runId = await newRun();

    await configuration.save(ownerId, runId, { gameId: 'y', challengeType: 'NUZLOCKE' });

    const before = await badges.getBadges(ownerId, runId);
    assert.ok(before.found && before.configured);
    const badge = before.badges[0]!.key;

    const [result] = await inOrder(
      runId,
      [() => badges.setBadge(ownerId, runId, badge, true)],
      (tx) => tx.runConfiguration.update({ where: { runId }, data: { gameId: 'red' } }),
    );

    assert.deepEqual(result, { status: 'BADGE_NOT_AVAILABLE' });
    assert.equal(await prisma.runBadge.count({ where: { runId } }), 0);
  });

  await check('Every domain write waits for the lock, and only for its own run', async () => {
    const runId = await newRun();
    const otherRunId = await newRun();
    const pokemonId = await newPokemon(runId);
    const { id: invitationId } = await newInvitation(runId);
    const { token } = await newInvitation(runId);
    const layout = createDefaultOverlayLayout();
    const overlay = await overlays.create(ownerId, runId, { name: 'Escena', layout });
    assert.ok(overlay.found);
    const overlayId = overlay.overlay.id;

    await configuration.save(ownerId, runId, { gameId: 'y', challengeType: 'NUZLOCKE' });

    const writes: Record<string, () => Promise<unknown>> = {
      editRun: () => runs.update(ownerId, runId, { title: 'x' }),
      saveConfiguration: () =>
        configuration.save(ownerId, runId, { gameId: 'x', challengeType: 'NUZLOCKE' }),
      createPokemon: () => pokemon.create(ownerId, runId, { speciesId: 1 }),
      updatePokemon: () => pokemon.update(ownerId, runId, pokemonId, { level: 11 }),
      movePokemon: () => pokemon.move(ownerId, runId, pokemonId, { status: 'FAINTED' }),
      setBadge: () => badges.setBadge(ownerId, runId, 'nope', true),
      createOverlay: () => overlays.create(ownerId, runId, { name: 'Otra', layout }),
      updateOverlay: () => overlays.update(ownerId, runId, overlayId, { name: 'Nueva' }),
      removeOverlay: () => overlays.remove(ownerId, runId, overlayId),
      createInvitation: () => collaborators.createInvitation(ownerId, runId),
      revokeInvitation: () => collaborators.revokeInvitation(ownerId, runId, invitationId),
      acceptInvitation: () => collaborators.accept(guestId, token),
      removeCollaborator: () => collaborators.removeCollaborator(ownerId, runId, collaboratorId),
      leave: () => collaborators.leave(guestId, runId),
    };

    for (const [name, write] of Object.entries(writes)) {
      const release = await holdRun(runId);
      const pending = write();

      try {
        await untilWaiting(1).catch(() => assert.fail(`${name} did not wait for the lock`));

        // Otra partida no espera, y las lecturas de esta tampoco.
        assert.ok((await pokemon.create(ownerId, otherRunId, { speciesId: 1 })).found);
        assert.ok(await runs.getById(ownerId, runId));
      } finally {
        await release();
      }

      await pending;
    }
  });

  await check('The documented exceptions do not wait for the lock', async () => {
    const runId = await newRun();
    const layout = createDefaultOverlayLayout();
    const overlay = await overlays.create(ownerId, runId, { name: 'Escena', layout });
    assert.ok(overlay.found);

    const release = await holdRun(runId);

    try {
      assert.ok(await overlays.issueObsToken(ownerId, runId, overlay.overlay.id));
      assert.equal(await overlays.revokeObsToken(ownerId, runId, overlay.overlay.id), true);
      assert.ok((await new RunPokemonPublicationService(prisma).publish(ownerId, runId)).found);
    } finally {
      await release();
    }
  });

  await check('Ten simultaneous writes fit in five connections', async () => {
    const runId = await newRun();
    const separate = await Promise.all(Array.from({ length: 10 }, newRun));
    const body = { speciesId: 25 };

    const same = await Promise.all(
      Array.from({ length: 10 }, () => call(ownerId, 'POST', `/api/runs/${runId}/pokemon`, body)),
    );
    const independent = await Promise.all(
      separate.map((id) => call(ownerId, 'POST', `/api/runs/${id}/pokemon`, body)),
    );

    assert.deepEqual(
      [...same, ...independent].map((r) => r.statusCode),
      Array(20).fill(201),
    );
    assert.equal(await prisma.runPokemon.count({ where: { runId } }), 10);
    await assertPoolIsWhole();
  });

  await check('A failure rolls everything back, frees the lock and sends no event', async () => {
    const runId = await newRun();
    await newPokemon(runId, 1);
    const second = await newPokemon(runId, 2);
    const { events, stop } = recordEvents(runId);

    const occupied = await call(ownerId, 'PATCH', `/api/runs/${runId}/pokemon/${second}/move`, {
      status: 'TEAM',
      teamSlot: 1,
    });

    assert.equal(occupied.statusCode, 409);

    await assert.rejects(
      writeToRun(prisma, { actorId: ownerId, runId, action: 'managePokemon' }, async (tx) => {
        await tx.runPokemon.create({ data: { runId, speciesId: 1 } });
        throw new Error('boom');
      }),
      /^Error: boom$/,
    );

    stop();
    assert.deepEqual(events, []);
    assert.equal(await prisma.runPokemon.count({ where: { runId } }), 2);
    assert.ok(await runs.update(ownerId, runId, { title: 'Free again' }));
  });

  // ── Colaboración ───────────────────────────────────────────────────────────────────────

  const removeFirst = (runId: string) =>
    call(ownerId, 'DELETE', `/api/runs/${runId}/collaborators/${collaboratorId}`);
  const leaveFirst = (runId: string) => call(collaboratorId, 'POST', `/api/runs/${runId}/leave`);

  for (const [name, revoke] of [
    ['removed', removeFirst],
    ['leaving', leaveFirst],
  ] as const) {
    await check(`Collaborator ${name} before their write: the write is rejected`, async () => {
      const runId = await newRun();
      const pokemonId = await newPokemon(runId);
      const { events, stop } = recordEvents(runId);

      const [revoked, written] = await inOrder(runId, [
        () => revoke(runId),
        () =>
          call(collaboratorId, 'PATCH', `/api/runs/${runId}/pokemon/${pokemonId}`, { level: 99 }),
      ]);

      stop();
      assert.equal(revoked.statusCode, 204);
      assert.equal(written.statusCode, 404);
      assert.deepEqual(events, ['member-removed']);
      assert.equal(
        (await prisma.runPokemon.findUniqueOrThrow({ where: { id: pokemonId } })).level,
        10,
      );
    });

    await check(`Write before the collaborator is ${name}: it is saved`, async () => {
      const runId = await newRun();
      const pokemonId = await newPokemon(runId);

      const [written, revoked, late] = await inOrder(runId, [
        () =>
          call(collaboratorId, 'PATCH', `/api/runs/${runId}/pokemon/${pokemonId}`, { level: 50 }),
        () => revoke(runId),
        () =>
          call(collaboratorId, 'PATCH', `/api/runs/${runId}/pokemon/${pokemonId}`, { level: 99 }),
      ]);

      assert.deepEqual(
        [written, revoked, late].map((r) => r.statusCode),
        [200, 204, 404],
      );
      assert.equal(
        (await prisma.runPokemon.findUniqueOrThrow({ where: { id: pokemonId } })).level,
        50,
      );
    });
  }

  await check('A single-use invitation accepted twice at once lets one person in', async () => {
    const runId = await newRun();
    const { token } = await newInvitation(runId);

    const [first, second] = await inOrder(runId, [
      () => call(guestId, 'POST', `/api/invitations/${token}/accept`),
      () => call(otherGuestId, 'POST', `/api/invitations/${token}/accept`),
    ]);

    assert.deepEqual([first.statusCode, second.statusCode], [200, 404]);
    assert.equal(
      await prisma.runParticipant.count({
        where: { runId, userId: { in: [guestId, otherGuestId] } },
      }),
      1,
    );
  });

  await check('The same person accepting two links at once spends only one', async () => {
    const runId = await newRun();
    const one = await newInvitation(runId);
    const two = await newInvitation(runId);

    const [first, second] = await inOrder(runId, [
      () => collaborators.accept(guestId, one.token),
      () => collaborators.accept(guestId, two.token),
    ]);

    assert.deepEqual([first.status, second.status], ['ACCEPTED', 'ALREADY_MEMBER']);
    assert.equal(
      (await prisma.runInvitation.findUniqueOrThrow({ where: { id: two.id } })).usedAt,
      null,
    );
  });

  await check('Two people accepting the last place at once: the limit is exact', async () => {
    const runId = await newRun();
    const one = await newInvitation(runId);
    const two = await newInvitation(runId);
    // Ya hay un colaborador: con estos queda un solo lugar.
    const members = Array.from({ length: MAX_COLLABORATORS - 2 }, () => randomUUID());

    await prisma.user.createMany({ data: members.map((id) => ({ id, displayName: 'M' })) });

    try {
      await prisma.runParticipant.createMany({
        data: members.map((userId) => ({ runId, userId, role: 'PLAYER' as const })),
      });

      const [first, second] = await inOrder(runId, [
        () => collaborators.accept(guestId, one.token),
        () => collaborators.accept(otherGuestId, two.token),
      ]);

      assert.deepEqual([first.status, second.status], ['ACCEPTED', 'RUN_FULL']);
    } finally {
      await prisma.user.deleteMany({ where: { id: { in: members } } });
    }
  });

  await check('An invitation cancelled while someone waits to accept gives no access', async () => {
    const runId = await newRun();
    const { id, token } = await newInvitation(runId);

    const [cancelled, accepted] = await inOrder(runId, [
      () => call(ownerId, 'DELETE', `/api/runs/${runId}/invitations/${id}`),
      () => call(guestId, 'POST', `/api/invitations/${token}/accept`),
    ]);

    assert.deepEqual([cancelled.statusCode, accepted.statusCode], [204, 404]);
    assert.equal(await runs.canView(guestId, runId), false);
  });

  await check('An invitation accepted first can no longer be cancelled', async () => {
    const runId = await newRun();
    const { id, token } = await newInvitation(runId);

    const [accepted, cancelled] = await inOrder(runId, [
      () => call(guestId, 'POST', `/api/invitations/${token}/accept`),
      () => call(ownerId, 'DELETE', `/api/runs/${runId}/invitations/${id}`),
    ]);

    assert.deepEqual([accepted.statusCode, cancelled.statusCode], [200, 404]);
    assert.equal(await runs.canView(guestId, runId), true);
  });

  await check('An overlay edit that was waiting does not bring back a revoked link', async () => {
    const runId = await newRun();
    const layout = createDefaultOverlayLayout();
    const overlay = await overlays.create(ownerId, runId, { name: 'Escena', layout });
    assert.ok(overlay.found);
    const overlayId = overlay.overlay.id;
    const oldToken = await overlays.issueObsToken(ownerId, runId, overlayId);
    const newToken = await overlays.issueObsToken(ownerId, runId, overlayId);

    const release = await holdRun(runId);
    const editing = overlays.update(ownerId, runId, overlayId, { name: 'Nueva' });

    try {
      await untilWaiting(1);
      assert.equal(await overlays.revokeObsToken(ownerId, runId, overlayId), true);
    } finally {
      await release();
    }

    assert.ok(await editing);
    assert.equal(await overlays.getObsStreamAccess(oldToken!), null);
    assert.equal(await overlays.getObsStreamAccess(newToken!), null);
  });

  // ── Eliminación ────────────────────────────────────────────────────────────────────────

  await check('Deleting a run: earlier writes finish and later ones get 404', async () => {
    const runId = await newRun();
    const pokemonId = await newPokemon(runId);
    const { token } = await newInvitation(runId);
    const edit = () =>
      call(ownerId, 'PATCH', `/api/runs/${runId}/pokemon/${pokemonId}`, { level: 12 });

    const results = await inOrder(runId, [
      edit,
      () => call(ownerId, 'DELETE', `/api/runs/${runId}`),
      edit,
      () => call(guestId, 'POST', `/api/invitations/${token}/accept`),
    ]);

    assert.deepEqual(
      results.map((response) => response.statusCode),
      [200, 204, 404, 404],
    );
    assert.equal(await prisma.runPokemon.count({ where: { runId } }), 0);
  });

  // ── Publicación en OBS (T-6) ───────────────────────────────────────────────────────────

  await check('Publishing neither waits for the lock nor sees unconfirmed changes', async () => {
    const runId = await newRun();
    const pokemonId = await newPokemon(runId, 1);

    const publishedLevel = async () => {
      const row = await prisma.runPublishedTeam.findUniqueOrThrow({ where: { runId } });

      return (row.team as { level: number }[])[0]?.level;
    };

    const release = await holdRun(runId, (tx) =>
      tx.runPokemon.update({ where: { id: pokemonId }, data: { level: 77 } }),
    );

    try {
      await synchronizer.synchronize(runId);
      assert.equal(await publishedLevel(), 10);
    } finally {
      await release();
    }

    await synchronizer.synchronize(runId);
    assert.equal(await publishedLevel(), 77);
  });

  await check(
    'Publishing during writes and reorders: no deadlock and no partial team',
    async () => {
      const runId = await newRun();
      const team = [
        await newPokemon(runId, 1),
        await newPokemon(runId, 2),
        await newPokemon(runId, 3),
      ];
      const publications = new RunPokemonPublicationService(prisma);
      const snapshots: { teamSlot: number }[][] = [];
      const deadlocks = async () => {
        // Las estadísticas de una sesión se vuelcan al cerrarse o, como tarde, en un segundo.
        await sleep(1_100);
        const [row] = await monitor.$queryRaw<{ deadlocks: number }[]>`
        SELECT deadlocks::int AS "deadlocks" FROM pg_stat_database
        WHERE datname = current_database()
      `;

        return row!.deadlocks;
      };
      const deadlocksBefore = await deadlocks();

      // Reordenamiento controlado: con el candado, pasa por un equipo de dos que nunca debe verse.
      const reorder = () =>
        writeToRun(prisma, { actorId: ownerId, runId, action: 'managePokemon' }, async (tx) => {
          const [a, b] = await tx.runPokemon.findMany({
            where: { runId, teamSlot: { in: [1, 2] } },
            orderBy: { teamSlot: 'asc' },
          });

          await tx.runPokemon.update({
            where: { id: a!.id },
            data: { status: 'BOX', teamSlot: null },
          });
          await tx.runPokemon.update({ where: { id: b!.id }, data: { teamSlot: 1 } });
          await tx.runPokemon.update({
            where: { id: a!.id },
            data: { status: 'TEAM', teamSlot: 2 },
          });
        });

      // Como en la API: agotar los reintentos de un conflicto no es un error de la escritura.
      const publishManually = async () => {
        try {
          const result = await publications.publish(ownerId, runId);
          if (result.found) snapshots.push(result.publication.pokemon);
        } catch (error) {
          assert.equal((error as { code?: string }).code, 'P2034');
        }
      };

      const stop = overlayEventBus.subscribe(runId, () => {});

      for (let round = 0; round < 15; round += 1) {
        const [edited] = await Promise.all([
          call(collaboratorId, 'PATCH', `/api/runs/${runId}/pokemon/${team[2]}`, {
            level: 20 + round,
          }),
          call(ownerId, 'PATCH', `/api/runs/${runId}/pokemon/${team[round % 2]}`, {
            level: 40 + round,
          }),
          reorder(),
          publishManually(),
        ]);

        assert.equal(edited.statusCode, 200);
      }

      stop();
      await publisher(runId);

      assert.ok(snapshots.length > 0);
      for (const snapshot of snapshots) {
        assert.deepEqual(
          snapshot.map((member) => member.teamSlot),
          [1, 2, 3],
        );
      }

      // El último estado confirmado es el que quedó publicado.
      const saved = await prisma.runPokemon.findMany({
        where: { runId, status: 'TEAM' },
        orderBy: { teamSlot: 'asc' },
        select: { teamSlot: true, level: true },
      });

      const published = async () => {
        const row = await prisma.runPublishedTeam.findUniqueOrThrow({ where: { runId } });

        return (row.team as { teamSlot: number; level: number }[]).map(({ teamSlot, level }) => ({
          teamSlot,
          level,
        }));
      };

      // Si el primer intento chocó, lo completa el reintento en segundo plano.
      const deadline = Date.now() + 8_000;

      while (JSON.stringify(await published()) !== JSON.stringify(saved) && Date.now() < deadline) {
        await sleep(50);
      }

      assert.deepEqual(await published(), saved);
      assert.equal(await deadlocks(), deadlocksBefore);
      await assertPoolIsWhole();
    },
  );

  // ── Tiempos de espera (T-12) ───────────────────────────────────────────────────────────

  await check('Lock not available in time: retryable 503, nothing saved, no event', async () => {
    const runId = await newRun();
    const pokemonId = await newPokemon(runId, 1);
    const { events, stop } = recordEvents(runId);
    const release = await holdRun(runId);
    const url = `/api/runs/${runId}/pokemon/${pokemonId}`;

    const startedAt = Date.now();
    const [edited, removed] = await Promise.all([
      call(ownerId, 'PATCH', url, { level: 99 }),
      removeFirst(runId),
    ]);
    const elapsed = Date.now() - startedAt;

    await release();
    stop();

    for (const response of [edited, removed]) {
      assert.equal(response.statusCode, 503);
      assert.equal(response.headers['retry-after'], '2');
      assert.equal(response.json().error, 'DATABASE_BUSY');
    }

    assert.ok(elapsed >= WRITE_TIMEOUTS.lockWaitMs - 50 && elapsed < WRITE_TIMEOUTS.transactionMs);
    assert.deepEqual(events, []);
    assert.equal(
      (await prisma.runPokemon.findUniqueOrThrow({ where: { id: pokemonId } })).level,
      10,
    );
    assert.equal(await runs.canView(collaboratorId, runId), true);

    assert.equal(await prisma.runPublishedTeam.count({ where: { runId } }), 0);

    // Repetir después funciona, lo confirmado se publica, y la conexión vuelve limpia.
    assert.equal((await call(ownerId, 'PATCH', url, { level: 99 })).statusCode, 200);
    const published = await prisma.runPublishedTeam.findUniqueOrThrow({ where: { runId } });
    assert.equal((published.team as { level: number }[])[0]?.level, 99);
    await assertPoolIsWhole();
  });

  await check('No free connection in time: retryable 503 and nothing saved', async () => {
    const runId = await newRun();
    const releases = await Promise.all(
      Array.from({ length: POOL_SIZE }, () => holdOpen(prisma, (tx) => tx.$queryRaw`SELECT 1`)),
    );

    const response = await call(ownerId, 'POST', `/api/runs/${runId}/pokemon`, { speciesId: 25 });

    await Promise.all(releases.map((release) => release()));

    assert.equal(response.statusCode, 503);
    assert.equal(response.headers['retry-after'], '2');

    // La transacción que perdió el turno obtiene su conexión tarde: se descarta sin ejecutar nada.
    await assertPoolIsWhole();
    assert.equal(await prisma.runPokemon.count({ where: { runId } }), 0);
  });

  await check('A run that stays locked does not make the other runs fail', async () => {
    const runId = await newRun();
    const otherRunId = await newRun();
    const release = await holdRun(runId);

    const stuck = Array.from({ length: POOL_SIZE }, () =>
      runs.update(ownerId, runId, { title: 'x' }),
    );
    const settled = Promise.allSettled(stuck);

    await untilWaiting(POOL_SIZE);

    const other = await call(ownerId, 'POST', `/api/runs/${otherRunId}/pokemon`, { speciesId: 25 });

    await release();

    assert.equal(other.statusCode, 201);
    for (const result of await settled) {
      assert.ok(result.status === 'rejected' && result.reason instanceof DatabaseBusyError);
      assert.equal(result.reason.reason, 'LOCK');
    }
  });

  await check('A transaction that runs out of time is rolled back', async () => {
    const runId = await newRun();

    for (const lateQuery of [true, false]) {
      await assert.rejects(
        runWriteTransaction(
          prisma,
          async (tx) => {
            await tx.runPokemon.create({ data: { runId, speciesId: 1 } });
            await sleep(300);
            if (lateQuery) await tx.runPokemon.count();
          },
          { ...WRITE_TIMEOUTS, transactionMs: 150 },
        ),
        (error) => error instanceof DatabaseBusyError && error.reason === 'TRANSACTION_TIMEOUT',
      );
    }

    assert.equal(await prisma.runPokemon.count({ where: { runId } }), 0);
    await assertPoolIsWhole();
  });

  await check('A connection lost before the commit is sent is never called retryable', async () => {
    const runId = await newRun();

    const loseConnection = async (tx: WriteTransaction) => {
      const [backend] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS "pid"`;

      await tx.runPokemon.create({ data: { runId, speciesId: 1 } });
      await monitor.$queryRaw`SELECT pg_terminate_backend(${backend!.pid}::int)`;
      await sleep(100);
    };

    await assert.rejects(
      runWriteTransaction(prisma, loseConnection),
      (error) => error instanceof WriteOutcomeUnknownError,
    );

    await assert.rejects(
      runWriteTransaction(prisma, async (tx) => {
        await loseConnection(tx);
        await tx.runPokemon.count();
      }),
      (error) =>
        !(error instanceof DatabaseBusyError) && !(error instanceof WriteOutcomeUnknownError),
    );

    assert.equal(await prisma.runPokemon.count({ where: { runId } }), 0);
    await assertPoolIsWhole();
  });

  for (const [name, reachesServer] of [
    ['its answer is lost: it was saved', true],
    ['it never arrives: it was not saved', false],
  ] as const) {
    await check(`COMMIT is sent and ${name}, and the API answers the same`, async () => {
      const runId = await newRun();
      const { client, close } = await openDatabaseLosingCommit(reachesServer);
      const synchronizations: string[] = [];
      const { events, stop } = recordEvents(runId);
      const unstable = buildApp({
        allowedOrigins: [origin],
        logStream: new Writable({ write: (_chunk, _encoding, done) => done() }),
        runPokemon: {
          service: new RunPokemonService(client),
          resolveActorId,
          onTeamMayHaveChanged: async (id) => void synchronizations.push(id),
        },
      });

      try {
        const response = await unstable.inject({
          method: 'POST',
          url: `/api/runs/${runId}/pokemon`,
          headers: { origin, 'x-test-actor': ownerId },
          payload: { speciesId: 25 },
        });

        assert.equal(response.statusCode, 500);
        assert.equal(response.json().error, 'WRITE_OUTCOME_UNKNOWN');
        assert.equal(response.headers['retry-after'], undefined);
      } finally {
        stop();
        await unstable.close();
        await close();
      }

      // Uno solo o ninguno: la API no repitió la escritura.
      assert.equal(await prisma.runPokemon.count({ where: { runId } }), reachesServer ? 1 : 0);
      assert.deepEqual([...events, ...synchronizations], []);
    });
  }

  await check('The lock limit ends with the lock, and queries stay limited', async () => {
    const runId = await newRun();
    const limits = { poolWaitMs: 3_000, lockWaitMs: 200, transactionMs: 1_000 };
    const current = async (tx: WriteTransaction) => {
      const [row] = await tx.$queryRaw<{ ms: number }[]>`
        SELECT "setting"::int AS "ms" FROM pg_settings WHERE "name" = 'statement_timeout'
      `;

      return row!.ms;
    };

    await runWriteTransaction(
      prisma,
      async (tx) => {
        await lockRun(tx, runId, limits);
        // Dura más que la espera permitida para el candado.
        await tx.$executeRaw`SELECT pg_sleep(0.4)`;

        const ms = await current(tx);
        assert.ok(ms > limits.lockWaitMs && ms <= limits.transactionMs, `unexpected ${ms}`);
      },
      limits,
    );

    // Una consulta trabada después del candado se corta al agotarse la transacción.
    await assert.rejects(
      runWriteTransaction(
        prisma,
        async (tx) => {
          await lockRun(tx, runId, limits);
          await tx.$executeRaw`SELECT pg_sleep(10)`;
        },
        limits,
      ),
      (error) => error instanceof DatabaseBusyError && error.reason === 'TRANSACTION_TIMEOUT',
    );

    // Un límite más estricto que ya regía se conserva.
    await runWriteTransaction(prisma, async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = 150`;
      await lockRun(tx, runId);
      assert.equal(await current(tx), 150);
    });

    await assertPoolIsWhole();
  });
}

try {
  await run();
} catch (error) {
  failures.push('setup');
  console.error(error);
} finally {
  await publisher.close();
  await app.close();
  await prisma.run.deleteMany({ where: { ownerId } });
  await prisma.user.deleteMany({
    where: { id: { in: [ownerId, collaboratorId, guestId, otherGuestId] } },
  });
  await Promise.all([prisma.$disconnect(), blocker.$disconnect(), monitor.$disconnect()]);
}

if (failures.length > 0) {
  console.error(`\n${failures.length} run write concurrency checks failed.`);
  process.exitCode = 1;
} else {
  console.log('\nAll run write concurrency checks passed.');
}
