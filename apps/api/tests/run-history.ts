// Historial (D-02, D-08, D-10, DT-2), solo lectura (D-01, D-11) y protección frente al abuso (T-1),
// con los servicios reales y por HTTP. Finalizar es de B5a: acá se fija `finishedAt` a mano.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';

import { buildApp } from '../src/app.js';
import { openTestDatabase } from '../src/db/open-test-database.js';
import { RunBadgeService } from '../src/modules/run-badges/run-badge.service.js';
import { RunCollaboratorService } from '../src/modules/run-collaborators/run-collaborator.service.js';
import { RunConfigurationService } from '../src/modules/run-configuration/run-configuration.service.js';
import {
  HISTORY_ACTIONS_PER_MINUTE,
  HISTORY_WARNING_EVENTS,
  historyLimits,
  HistoryLimits,
} from '../src/modules/run-history/history-limits.js';
import { runEventSelect, toRunEventView } from '../src/modules/run-history/run-event.view.js';
import { overlayEventBus } from '../src/modules/run-overlays/overlay-events.js';
import type { RunHistory } from '../src/modules/run-history/run-history.js';
import { createDefaultOverlayLayout } from '../src/modules/run-overlays/run-overlay.schemas.js';
import { RunOverlayService } from '../src/modules/run-overlays/run-overlay.service.js';
import { RunPokemonPublicationService } from '../src/modules/run-pokemon/run-pokemon-publication.service.js';
import { RunPokemonService } from '../src/modules/run-pokemon/run-pokemon.service.js';
import { RunFinishedError, writeToRun } from '../src/modules/runs/run-write.js';
import { RunService } from '../src/modules/runs/run.service.js';

const origin = 'http://localhost:5173';
const prisma = await openTestDatabase();

const ownerId = randomUUID();
const collaboratorId = randomUUID();
const guestId = randomUUID();
const outsiderId = randomUUID();
const leavingId = randomUUID();

const runs = new RunService(prisma);
const pokemon = new RunPokemonService(prisma);
const configuration = new RunConfigurationService(prisma);
const overlays = new RunOverlayService(prisma);
const collaborators = new RunCollaboratorService(prisma);

const resolveActorId = (request: { headers: Record<string, unknown> }) =>
  (request.headers['x-test-actor'] as string | undefined) ?? null;

const publications: string[] = [];

const app = buildApp({
  allowedOrigins: [origin],
  logStream: new Writable({ write: (_chunk, _encoding, done) => done() }),
  runs: { service: runs, resolveActorId },
  runConfiguration: { service: configuration, resolveActorId },
  runBadges: { service: new RunBadgeService(prisma), resolveActorId },
  runOverlays: { service: overlays, resolveActorId },
  runCollaborators: { service: collaborators, resolveActorId },
  runPokemon: {
    service: pokemon,
    resolveActorId,
    onTeamMayHaveChanged: (id) => void publications.push(id),
  },
});

/** Todo lo que se avisa mientras corre `work`: por SSE y al publicador del equipo. */
async function noticesDuring(runId: string, work: () => Promise<void>): Promise<string[]> {
  const notices: string[] = [];
  const stop = overlayEventBus.subscribeMember(runId, (event) => notices.push(event.type));
  const published = publications.length;

  try {
    await work();
  } finally {
    stop();
  }

  return [...notices, ...publications.slice(published)];
}

const failures: string[] = [];

async function check(name: string, test: () => Promise<void>) {
  try {
    await test();
    console.log(`✓ ${name}`);
  } catch (error) {
    failures.push(name);
    console.error(`✗ ${name}\n  ${error instanceof Error ? error.stack : String(error)}`);
  } finally {
    await prisma.run.deleteMany({ where: { ownerId } });
  }
}

// Cada llamada sale de otra IP: así actúa el límite del historial y no el que ya existía por IP.
let address = 0;

function call(
  actorId: string,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  payload?: object,
) {
  address += 1;

  return app.inject({
    method,
    url,
    remoteAddress: `10.0.${address >> 8}.${address & 255}`,
    headers: { origin, 'x-test-actor': actorId },
    ...(payload && { payload }),
  });
}

async function newRun() {
  const { run } = await runs.create(ownerId, { title: 'History' });

  await prisma.runParticipant.create({
    data: { runId: run.id, userId: collaboratorId, role: 'PLAYER' },
  });
  await configuration.save(ownerId, run.id, { gameId: 'red', challengeType: 'NUZLOCKE' });

  return run.id;
}

async function newPokemon(runId: string) {
  const created = await pokemon.create(ownerId, runId, { speciesId: 25 });
  assert.ok(created.found);

  return created.pokemon.id;
}

const write = <T>(runId: string, work: (history: RunHistory) => Promise<T>, actorId = ownerId) =>
  writeToRun(prisma, { actorId, runId, action: 'managePokemon' }, (_tx, { history }) =>
    work(history),
  );

const setBadge = (runId: string, obtained: boolean, actorId = ownerId, key = 'kanto-boulder') =>
  call(actorId, 'PUT', `/api/runs/${runId}/badges/${key}`, { obtained });

const eventsOf = (runId: string) =>
  prisma.runEvent.findMany({ where: { runId }, orderBy: { sequence: 'asc' } });

const finish = (runId: string) =>
  prisma.run.update({
    where: { id: runId },
    data: { outcome: 'completed', finishedAt: new Date(), status: 'COMPLETED' },
  });

const died = (pokemonId: string) =>
  ({
    type: 'DIED',
    pokemonId,
    data: { cause: null, details: null, previousStatus: 'BOX', previousSlot: null },
  }) as const;

const exception = (parentId?: string) =>
  ({
    type: 'RULE_EXCEPTION',
    ...(parentId && { parentId }),
    data: { rule: 'permadeath', action: 'revive', reason: null, situation: 'Ya murió' },
  }) as const;

async function untilOneWaits() {
  const deadline = Date.now() + 1_500;

  for (;;) {
    const [state] = await prisma.$queryRaw<{ waiting: number }[]>`
      SELECT count(*)::int AS "waiting" FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'
    `;

    if (state?.waiting === 1) return;
    assert.ok(Date.now() < deadline, 'the other write never waited for the lock');
  }
}

async function run() {
  await prisma.user.createMany({
    data: [ownerId, collaboratorId, guestId, outsiderId, leavingId].map((id) => ({
      id,
      displayName: `U-${id.slice(0, 4)}`,
    })),
  });

  console.log('Checking run history in PostgreSQL...');

  // ── Registrar y anular ─────────────────────────────────────────────────────────────────

  await check('A badge leaves one event; unmarking voids it without adding another', async () => {
    const runId = await newRun();

    assert.equal((await setBadge(runId, true, collaboratorId)).statusCode, 200);
    assert.equal((await setBadge(runId, true)).statusCode, 200);

    const [event, ...others] = await eventsOf(runId);
    assert.ok(event);
    assert.deepEqual(others, []);
    assert.equal(event.type, 'BADGE_OBTAINED');
    assert.deepEqual(event.data, { key: 'kanto-boulder' });
    // El autor es quien la marcó primero, tomado de su sesión.
    assert.equal(event.actorId, collaboratorId);

    await setBadge(runId, true, ownerId, 'kanto-cascade');
    assert.equal((await setBadge(runId, false)).statusCode, 200);
    assert.equal((await setBadge(runId, false)).statusCode, 200);

    const [voided, untouched, ...rest] = await eventsOf(runId);
    assert.deepEqual(rest, []);
    assert.ok(voided?.voidedAt);
    assert.equal(voided.voidedById, ownerId);
    // Solo se agrega la marca: el hecho original queda igual.
    assert.deepEqual({ ...voided, voidedAt: null, voidedById: null }, event);
    assert.equal(untouched?.voidedAt, null);

    await setBadge(runId, true);
    assert.equal((await eventsOf(runId)).filter((e) => e.voidedAt === null).length, 2);
  });

  await check('A badge from before the history is unmarked without inventing events', async () => {
    const runId = await newRun();
    await prisma.runBadge.create({ data: { runId, badgeKey: 'kanto-boulder' } });

    assert.equal((await setBadge(runId, true)).statusCode, 200);
    assert.equal((await setBadge(runId, false)).statusCode, 200);

    assert.equal(await prisma.runBadge.count({ where: { runId } }), 0);
    assert.deepEqual(await eventsOf(runId), []);
  });

  await check('The change and its event are saved together or not at all', async () => {
    const runId = await newRun();

    await assert.rejects(
      writeToRun(prisma, { actorId: ownerId, runId, action: 'managePokemon' }, async (tx, ctx) => {
        await tx.runBadge.create({ data: { runId, badgeKey: 'kanto-boulder' } });
        await ctx.history.record({ type: 'BADGE_OBTAINED', data: { key: 'kanto-boulder' } });
        throw new Error('boom');
      }),
      /^Error: boom$/,
    );
    await assert.rejects(
      writeToRun(prisma, { actorId: ownerId, runId, action: 'managePokemon' }, async (tx, ctx) => {
        await tx.runBadge.create({ data: { runId, badgeKey: 'kanto-boulder' } });
        await ctx.history.record({ type: 'BADGE_OBTAINED', data: { key: '' } });
      }),
      /Invalid data for run event/,
    );

    assert.equal(await prisma.runBadge.count({ where: { runId } }), 0);
    assert.deepEqual(await eventsOf(runId), []);
  });

  await check('Without permission nothing is recorded', async () => {
    const runId = await newRun();

    const tracked = historyLimits.trackedKeys;

    assert.equal((await setBadge(runId, true, outsiderId)).statusCode, 404);
    assert.equal((await setBadge(randomUUID(), true)).statusCode, 404);
    assert.deepEqual(await eventsOf(runId), []);
    // Tampoco ocupa memoria del limitador.
    assert.equal(historyLimits.trackedKeys, tracked);
  });

  await check('Voiding a fact voids its exceptions, once, and only in its run', async () => {
    const runId = await newRun();
    const otherRunId = await newRun();
    const pokemonId = await newPokemon(runId);

    const ids = await write(runId, async (history) => {
      const fact = await history.record({
        type: 'REVIVED',
        pokemonId,
        data: { deathRecorded: true },
      });
      const child = await history.record(exception(fact.id));
      const other = await history.record(exception());

      return { fact: fact.id, child: child.id, other: other.id };
    });
    assert.ok(ids);

    assert.equal(await write(otherRunId, (history) => history.void(ids.fact)), false);
    // Una excepción no se anula por separado.
    assert.equal(await write(runId, (history) => history.void(ids.child)), false);
    assert.equal(await write(runId, (h) => h.void(ids.fact), collaboratorId), true);
    assert.equal(await write(runId, (history) => history.void(ids.fact)), false);

    const events = new Map((await eventsOf(runId)).map((event) => [event.id, event]));
    assert.equal(events.get(ids.fact)?.voidedById, collaboratorId);
    assert.equal(events.get(ids.child)?.voidedById, collaboratorId);
    assert.equal(events.get(ids.other)?.voidedAt, null);
    assert.equal(events.size, 3);
  });

  await check('An event cannot point to a Pokemon or a fact of another run', async () => {
    const runId = await newRun();
    const otherRunId = await newRun();
    const foreign = await newPokemon(otherRunId);
    const fact = await write(otherRunId, (history) => history.record(died(foreign)));
    assert.ok(fact);

    await assert.rejects(write(runId, (history) => history.record(died(foreign))));
    await assert.rejects(write(runId, (history) => history.record(exception(fact.id))));
    assert.deepEqual(await eventsOf(runId), []);
  });

  await check('Permanent facts are never voided', async () => {
    const runId = await newRun();

    const ids = await write(runId, async (history) => [
      await history.record({ type: 'RULES_CHANGED', data: {} }),
      await history.record({ type: 'RUN_FINISHED', data: { outcome: 'lost' } }),
      await history.record({ type: 'RUN_REOPENED', data: { outcome: 'lost' } }),
      await history.record({
        type: 'CORRECTION',
        data: { kind: 'POKEMON_DELETED', speciesId: 1, nickname: null },
      }),
    ]);

    for (const { id } of ids ?? assert.fail()) {
      assert.equal(await write(runId, (history) => history.void(id)), false);
    }
  });

  await check('Deleting a Pokemon voids what it had and keeps the correction (D-10)', async () => {
    const runId = await newRun();
    const pokemonId = await newPokemon(runId);
    const survivor = await newPokemon(runId);

    await write(runId, async (history) => {
      await history.record({
        type: 'POKEMON_REGISTERED',
        pokemonId,
        data: { speciesId: 25, nickname: 'Pika' },
      });
      const fact = await history.record(died(pokemonId));
      await history.record(exception(fact.id));
      await history.record(died(survivor));
    });

    await writeToRun(
      prisma,
      { actorId: ownerId, runId, action: 'managePokemon' },
      async (tx, { history }) => {
        assert.equal(await history.voidPokemon(pokemonId), 3);
        await history.record({
          type: 'CORRECTION',
          data: { kind: 'POKEMON_DELETED', speciesId: 25, nickname: 'Pika' },
        });
        await tx.runPokemon.delete({ where: { id: pokemonId } });
      },
    );

    const events = await eventsOf(runId);
    assert.equal(events.length, 5);
    assert.deepEqual(
      events.filter((event) => event.voidedAt === null).map((event) => event.type),
      ['DIED', 'CORRECTION'],
    );
    assert.equal(events.filter((event) => event.pokemonId === pokemonId).length, 0);
  });

  await check('The order is the one of the lock, also past the limit of a number', async () => {
    const runId = await newRun();
    const pokemonId = await newPokemon(runId);
    const [before] = await prisma.$queryRaw<{ next: bigint }[]>`
      SELECT COALESCE(MAX("sequence"), 0) + 1 AS "next" FROM "RunEvent"
    `;

    await prisma.$executeRaw`ALTER TABLE "RunEvent" ALTER COLUMN "sequence" RESTART WITH 9007199254740992`;

    try {
      const entered: number[] = [];
      const saved = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          write(
            runId,
            (history) => {
              // Ya con el candado: este es el orden real.
              entered.push(i);

              return history.record(died(pokemonId));
            },
            i % 2 ? ownerId : collaboratorId,
          ),
        ),
      );
      const sequences = saved.map((event) => (event ?? assert.fail()).sequence);

      assert.equal(new Set(sequences).size, 8);
      assert.deepEqual(
        entered,
        sequences.map((_, i) => i).sort((a, b) => (sequences[a]! < sequences[b]! ? -1 : 1)),
      );
      assert.ok(sequences.every((sequence) => typeof sequence === 'bigint'));

      const latest = await write(runId, (h) =>
        h.findCurrent({ types: ['DIED', 'REVIVED'], pokemonId }),
      );
      assert.equal(
        latest?.sequence,
        sequences.reduce((a, b) => (a > b ? a : b)),
      );
    } finally {
      await prisma.runEvent.deleteMany({ where: { runId } });
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "RunEvent" ALTER COLUMN "sequence" RESTART WITH ${before!.next}`,
      );
    }
  });

  await check('Broken text and the largest rule change are stored', async () => {
    const runId = await newRun();
    const text = '漢'.repeat(200);

    // El servicio actual acepta este apodo: registrar el hecho no puede rechazarlo.
    const nickname = 'Pika\ud83d';
    assert.ok((await pokemon.create(ownerId, runId, { speciesId: 25, nickname })).found);

    await write(runId, async (history) => {
      await history.record({
        type: 'CORRECTION',
        data: { kind: 'POKEMON_DELETED', speciesId: 25, nickname: `${nickname}\0` },
      });
      await history.record({
        type: 'RULES_CHANGED',
        data: { custom: Array.from({ length: 20 }, () => ({ from: text, to: text })) },
      });
    });

    assert.equal((await eventsOf(runId)).length, 2);
  });

  await check('Valid Unicode survives JSONB, and the Pokemon keeps its own nickname', async () => {
    const runId = await newRun();

    for (const nickname of ['👩‍👩‍👧‍👦🏳️‍🌈', '👍🏽🇦🇷', 'ピカチュウ', 'a\u0001\uffff', '😀'.repeat(25)]) {
      const result = await writeToRun(
        prisma,
        { actorId: ownerId, runId, action: 'managePokemon' },
        async (tx, { history }) => {
          const saved = await tx.runPokemon.create({ data: { runId, speciesId: 25, nickname } });
          const event = await history.record({
            type: 'POKEMON_REGISTERED',
            pokemonId: saved.id,
            data: { speciesId: 25, nickname },
          });

          return { pokemonId: saved.id, eventId: event.id };
        },
      );
      assert.ok(result);

      const stored = await prisma.runPokemon.findUniqueOrThrow({ where: { id: result.pokemonId } });
      const event = await prisma.runEvent.findUniqueOrThrow({ where: { id: result.eventId } });

      assert.equal(stored.nickname, nickname);
      assert.deepEqual(event.data, { speciesId: 25, nickname });
    }
  });

  await check('The author is their current name, or nobody once the account is gone', async () => {
    const runId = await newRun();
    await prisma.runParticipant.create({ data: { runId, userId: leavingId, role: 'PLAYER' } });
    await setBadge(runId, true, leavingId);

    const read = async () =>
      toRunEventView(
        await prisma.runEvent.findFirstOrThrow({ where: { runId }, select: runEventSelect }),
      );

    await prisma.user.update({ where: { id: leavingId }, data: { displayName: 'Nuevo' } });
    const view = await read();
    assert.equal(view.actorName, 'Nuevo');
    assert.ok(!JSON.stringify(view).includes(leavingId));

    await prisma.user.delete({ where: { id: leavingId } });
    assert.equal((await read()).actorName, null);
  });

  await check('No run claims a complete history yet, not even after recording', async () => {
    const runId = await newRun();
    await setBadge(runId, true);

    const saved = await prisma.run.findUniqueOrThrow({ where: { id: runId } });
    assert.equal(saved.historyComplete, false);
  });

  // ── Solo lectura ───────────────────────────────────────────────────────────────────────

  await check('A finished run rejects the domain and allows removing access', async () => {
    const runId = await newRun();
    const pokemonId = await newPokemon(runId);
    const layout = createDefaultOverlayLayout();
    const overlay = await overlays.create(ownerId, runId, { name: 'Escena', layout });
    assert.ok(overlay.found);
    const pending = await collaborators.createInvitation(ownerId, runId);
    const usable = await collaborators.createInvitation(ownerId, runId);
    assert.ok(pending.status === 'CREATED' && usable.status === 'CREATED');
    await prisma.runParticipant.create({ data: { runId, userId: outsiderId, role: 'PLAYER' } });

    await finish(runId);

    const base = `/api/runs/${runId}`;
    const overlayUrl = `${base}/overlays/${overlay.overlay.id}`;
    const snapshot = () =>
      prisma.run.findUniqueOrThrow({
        where: { id: runId },
        include: {
          pokemon: true,
          badges: true,
          configuration: true,
          overlays: true,
          invitations: true,
          participants: true,
          events: true,
        },
      });
    const before = await snapshot();

    const rejected: Record<string, () => ReturnType<typeof call>> = {
      createPokemon: () => call(ownerId, 'POST', `${base}/pokemon`, { speciesId: 1 }),
      byCollaborator: () => call(collaboratorId, 'POST', `${base}/pokemon`, { speciesId: 1 }),
      updatePokemon: () => call(ownerId, 'PATCH', `${base}/pokemon/${pokemonId}`, { level: 5 }),
      movePokemon: () =>
        call(ownerId, 'PATCH', `${base}/pokemon/${pokemonId}/move`, {
          status: 'FAINTED',
        }),
      badge: () => setBadge(runId, true),
      configuration: () =>
        call(ownerId, 'PUT', `${base}/configuration`, {
          gameId: 'y',
          challengeType: 'NUZLOCKE',
        }),
      title: () => call(ownerId, 'PATCH', base, { title: 'x' }),
      status: () => call(ownerId, 'PATCH', base, { status: 'ACTIVE' }),
      createOverlay: () => call(ownerId, 'POST', `${base}/overlays`, { name: 'Otra', layout }),
      updateOverlay: () => call(ownerId, 'PATCH', overlayUrl, { name: 'Otra' }),
      removeOverlay: () => call(ownerId, 'DELETE', overlayUrl),
      invite: () => call(ownerId, 'POST', `${base}/invitations`),
      accept: () => call(guestId, 'POST', `/api/invitations/${usable.token}/accept`),
    };

    const notices = await noticesDuring(runId, async () => {
      for (const [name, request] of Object.entries(rejected)) {
        const { statusCode, body } = await request();
        assert.equal(statusCode, 409, `${name}: ${statusCode} ${body}`);
        assert.equal(JSON.parse(body).error, 'RUN_FINISHED', name);
      }
    });
    assert.deepEqual(notices, []);

    assert.deepEqual(await snapshot(), before);

    // A quien no tiene acceso no se le dice que está finalizada.
    assert.equal((await call(guestId, 'PATCH', base, { title: 'x' })).statusCode, 404);
    assert.equal((await call(collaboratorId, 'PATCH', base, { title: 'x' })).statusCode, 404);

    // Sigue disponible.
    assert.ok(await runs.getById(collaboratorId, runId));
    assert.ok(await overlays.issueObsToken(ownerId, runId, overlay.overlay.id));
    assert.equal(await overlays.revokeObsToken(ownerId, runId, overlay.overlay.id), true);
    assert.ok((await new RunPokemonPublicationService(prisma).publish(ownerId, runId)).found);

    const allowed = [
      await call(ownerId, 'DELETE', `${base}/invitations/${pending.invitation.id}`),
      await call(ownerId, 'DELETE', `${base}/collaborators/${outsiderId}`),
      await call(collaboratorId, 'POST', `${base}/leave`),
    ];
    assert.deepEqual(
      allowed.map((r) => r.statusCode),
      [204, 204, 204],
    );

    // La invitación rechazada no se gastó: sirve si la partida se reabre.
    await prisma.run.update({ where: { id: runId }, data: { outcome: null, finishedAt: null } });
    assert.equal(
      (await call(guestId, 'POST', `/api/invitations/${usable.token}/accept`)).statusCode,
      200,
    );

    await finish(runId);
    assert.equal((await call(ownerId, 'DELETE', base)).statusCode, 204);
  });

  await check('Completed or abandoned before the MVP stays editable (D-01)', async () => {
    for (const status of ['COMPLETED', 'ABANDONED'] as const) {
      const runId = await newRun();
      await prisma.run.update({ where: { id: runId }, data: { status } });

      assert.equal((await setBadge(runId, true)).statusCode, 200);
      assert.equal(
        (await call(ownerId, 'PATCH', `/api/runs/${runId}`, { title: 'x' })).statusCode,
        200,
      );
    }
  });

  await check('Finishing while others write: whoever comes later is rejected', async () => {
    const runId = await newRun();
    let finished!: () => void;
    const isFinished = new Promise<void>((resolve) => (finished = resolve));

    const finishing = writeToRun(
      prisma,
      { actorId: ownerId, runId, action: 'editRun' },
      async (tx, { history }) => {
        await tx.run.update({
          where: { id: runId },
          data: { outcome: 'lost', finishedAt: new Date() },
        });
        await history.record({ type: 'RUN_FINISHED', data: { outcome: 'lost' } });
        finished();
        // No confirma hasta que la otra escritura esté detenida en el candado.
        await untilOneWaits();
      },
    );

    await isFinished;
    // Todavía no se confirmó: esta escritura espera el candado y después ve el estado nuevo.
    await assert.rejects(pokemon.create(ownerId, runId, { speciesId: 1 }), RunFinishedError);
    await finishing;

    assert.deepEqual(
      (await eventsOf(runId)).map((event) => event.type),
      ['RUN_FINISHED'],
    );
  });

  // ── Abuso (T-1) ────────────────────────────────────────────────────────────────────────

  await check('Recording too fast is rejected whole, and stops nobody else', async () => {
    const runId = await newRun();
    const otherRunId = await newRun();

    for (let i = 0; i < HISTORY_ACTIONS_PER_MINUTE; i += 1) {
      assert.equal((await setBadge(runId, true)).statusCode, 200);
      assert.equal((await setBadge(runId, false)).statusCode, 200);
    }

    const notices = await noticesDuring(runId, async () => {
      const limited = await setBadge(runId, true);
      assert.equal(limited.statusCode, 429);
      assert.equal(limited.json().error, 'RATE_LIMITED');
      assert.ok(Number(limited.headers['retry-after']) >= 1);
    });
    assert.deepEqual(notices, []);

    // Ni la medalla ni el acontecimiento.
    assert.equal(await prisma.runBadge.count({ where: { runId } }), 0);
    assert.equal((await eventsOf(runId)).length, HISTORY_ACTIONS_PER_MINUTE);

    // Editar, otra partida y otra persona siguen; también deshacer.
    assert.equal(
      (await call(ownerId, 'PATCH', `/api/runs/${runId}`, { title: 'x' })).statusCode,
      200,
    );
    assert.equal((await setBadge(otherRunId, true)).statusCode, 200);
    assert.equal((await setBadge(runId, true, collaboratorId)).statusCode, 200);
    assert.equal((await setBadge(runId, false)).statusCode, 200);
  });

  await check('The volume check cannot touch a confirmed write', async () => {
    const runId = await newRun();
    let started!: () => void;
    let fail!: () => void;
    const isStarted = new Promise<void>((resolve) => (started = resolve));
    const mayFail = new Promise<void>((resolve) => (fail = resolve));

    // La consulta del aviso queda colgada y después falla. La transacción usa la base real.
    const breaking = new Proxy(prisma, {
      get: (target, property) => {
        if (property === 'runEvent') {
          return {
            findFirst: async () => {
              started();
              await mayFail;
              throw new Error('secret SQL');
            },
          };
        }

        const value = Reflect.get(target, property) as unknown;

        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const brokenApp = buildApp({
      allowedOrigins: [origin],
      logStream: new Writable({ write: (_chunk, _encoding, done) => done() }),
      runBadges: { service: new RunBadgeService(breaking), resolveActorId },
    });
    const [last] = await prisma.$queryRaw<{ next: bigint }[]>`
      SELECT (COALESCE(MAX("sequence"), 0) / 97 + 2) * 97 AS "next" FROM "RunEvent"
    `;
    const warnings: string[] = [];
    const { warn } = console;

    // El próximo acontecimiento es uno de los que disparan la comprobación.
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "RunEvent" ALTER COLUMN "sequence" RESTART WITH ${last!.next}`,
    );
    console.warn = (message: string) => void warnings.push(message);

    try {
      const response = await brokenApp.inject({
        method: 'PUT',
        url: `/api/runs/${runId}/badges/kanto-boulder`,
        headers: { origin, 'x-test-actor': ownerId },
        payload: { obtained: true },
      });

      // Respondió con la consulta todavía colgada, con todo guardado y sin el candado.
      assert.equal(response.statusCode, 200);
      await isStarted;
      assert.equal((await eventsOf(runId)).length, 1);
      await prisma.$queryRaw`SELECT 1 FROM "Run" WHERE "id" = ${runId}::uuid FOR UPDATE NOWAIT`;

      fail();
      await new Promise((resolve) => setImmediate(resolve));
      assert.deepEqual(warnings, ['[Runvista History] VOLUME_CHECK_FAILED']);
      assert.equal(await prisma.runBadge.count({ where: { runId } }), 1);
    } finally {
      console.warn = warn;
      await brokenApp.close();
    }
  });

  await check('A huge history keeps recording and only leaves a warning', async () => {
    const runId = await newRun();
    const warnings: string[] = [];
    const { warn } = console;

    await prisma.runEvent.createMany({
      data: Array.from({ length: HISTORY_WARNING_EVENTS - 1 }, () => ({
        runId,
        type: 'BADGE_OBTAINED',
        data: { key: 'kanto-cascade' },
        voidedAt: new Date(),
      })),
    });

    console.warn = (message: string) => void warnings.push(message);

    try {
      const limits = new HistoryLimits();
      await limits.checkVolume(prisma, runId, 97n);
      assert.deepEqual(warnings, []);

      assert.equal((await setBadge(runId, true)).statusCode, 200);
      assert.equal((await setBadge(runId, false)).statusCode, 200);
      assert.equal((await setBadge(runId, true)).statusCode, 200);

      warnings.length = 0;
      await limits.checkVolume(prisma, runId, 97n);
      assert.equal(warnings.length, 1);
    } finally {
      console.warn = warn;
    }

    // Nada se borra ni se compacta.
    assert.equal(await prisma.runEvent.count({ where: { runId } }), HISTORY_WARNING_EVENTS + 1);
  });
}

try {
  await run();
} catch (error) {
  failures.push('setup');
  console.error(error);
} finally {
  await app.close();
  await prisma.run.deleteMany({ where: { ownerId } });
  await prisma.user.deleteMany({
    where: { id: { in: [ownerId, collaboratorId, guestId, outsiderId, leavingId] } },
  });
  await prisma.$disconnect();
}

if (failures.length > 0) {
  console.error(`\n${failures.length} run history checks failed.`);
  process.exitCode = 1;
} else {
  console.log('\nAll run history checks passed.');
}
