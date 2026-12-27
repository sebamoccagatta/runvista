import { Writable } from 'node:stream';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildApp } from '../../app.js';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { RunCollaboratorService } from '../run-collaborators/run-collaborator.service.js';
import { overlayEventBus } from '../run-overlays/overlay-events.js';
import { RunPokemonPublicationService } from './run-pokemon-publication.service.js';
import { RunPokemonService } from './run-pokemon.service.js';
import { createTeamAutoPublisher } from './team-auto-publisher.js';
import { TeamSynchronizer } from './team-synchronizer.js';

// El cliente de Prisma se genera al compilar y CI corre las pruebas antes.
vi.mock('../../generated/prisma/client.js', () => ({
  Prisma: { TransactionIsolationLevel: { Serializable: 'Serializable' } },
}));

const ownerId = '550e8400-e29b-41d4-a716-446655440000';
const collaboratorId = '550e8400-e29b-41d4-a716-446655440001';
const strangerId = '550e8400-e29b-41d4-a716-446655440002';
const runId = '660e8400-e29b-41d4-a716-446655440000';
const pokemonId = '770e8400-e29b-41d4-a716-446655440000';
const origin = 'http://localhost:5173';

/** Una partida en memoria, con lo justo para los servicios reales. */
function createDatabase() {
  const state = {
    exists: true,
    collaborators: new Set([collaboratorId]),
    pokemon: {
      id: pokemonId,
      speciesId: 25,
      pokemonId: null,
      nickname: null,
      level: 20,
      isShiny: false,
      pokeBall: null,
      heldItem: null,
      teamSlot: 1,
    } as Record<string, unknown>,
    published: null as { team: { level: number }[]; version: number } | null,
    rejectPublications: false,
  };

  const client = {
    run: {
      findUnique: async () => (state.exists ? { id: runId, ownerId } : null),
    },
    runParticipant: {
      findUnique: async ({ where }: { where: { runId_userId: { userId: string } } }) =>
        state.collaborators.has(where.runId_userId.userId) ? { role: 'PLAYER' } : null,
      deleteMany: async ({ where }: { where: { userId: string } }) => ({
        count: state.collaborators.delete(where.userId) ? 1 : 0,
      }),
    },
    runPokemon: {
      findFirst: async () => (state.exists ? { ...state.pokemon } : null),
      findMany: async () => (state.exists ? [{ ...state.pokemon }] : []),
      update: async ({ data }: { data: object }) => ({ ...Object.assign(state.pokemon, data) }),
    },
    runPublishedTeam: {
      findUnique: async () => state.published,
      upsert: async ({ create }: { create: { team: { level: number }[] } }) => {
        if (state.rejectPublications) {
          throw Object.assign(new Error('write conflict'), { code: 'P2034' });
        }

        state.published = { team: create.team, version: (state.published?.version ?? 0) + 1 };

        return { ...state.published, publishedAt: new Date() };
      },
    },
    $queryRaw: async () => (state.exists ? [{ id: runId, ownerId, finishedAt: null }] : []),
    $transaction: async (work: (tx: unknown) => unknown) => work(client),
  };

  return { state, prisma: client as unknown as PrismaClient };
}

const cleanups: (() => Promise<void> | void)[] = [];

function setup() {
  const { state, prisma } = createDatabase();
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const hooks = { beforeFirstAttempt: async () => {} };
  const notified: number[] = [];

  const publisher = createTeamAutoPublisher({
    synchronizer: new TeamSynchronizer(prisma),
    notify: (id, version) => overlayEventBus.publishTeam(id, version),
    logger,
  });

  const resolveActorId = (request: { headers: Record<string, unknown> }) =>
    (request.headers['x-test-actor'] as string | undefined) ?? null;

  const app = buildApp({
    allowedOrigins: [origin],
    logStream: new Writable({ write: (_chunk, _encoding, done) => done() }),
    runCollaborators: { service: new RunCollaboratorService(prisma), resolveActorId },
    runPokemon: {
      service: new RunPokemonService(prisma),
      resolveActorId,
      onTeamMayHaveChanged: async (id) => {
        await hooks.beforeFirstAttempt();
        await publisher(id);
      },
    },
    pokemonPublication: { service: new RunPokemonPublicationService(prisma), resolveActorId },
  });

  cleanups.push(
    overlayEventBus.subscribe(runId, (event) => {
      if (event.type === 'team-published') notified.push(event.version);
    }),
    () => publisher.close(),
    () => app.close(),
  );

  async function call(
    actorId: string,
    method: 'POST' | 'PATCH' | 'DELETE',
    path: string,
    payload?: object,
  ) {
    const response = await app.inject({
      method,
      url: `/api/runs/${runId}${path}`,
      headers: { origin, 'x-test-actor': actorId },
      ...(payload && { payload }),
    });

    return response.statusCode;
  }

  return {
    state,
    logger,
    hooks,
    notified,
    call,
    setLevel: (actorId: string, level: number) =>
      call(actorId, 'PATCH', `/pokemon/${pokemonId}`, { level }),
    publishedLevel: () => state.published?.team[0]?.level,
  };
}

beforeEach(() => {
  // Solo los temporizadores del publicador: Fastify usa el resto del reloj.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();

  vi.useRealTimers();
});

describe('publication of an already authorized change', () => {
  it.each([
    ['is removed', ownerId, 'DELETE', `/collaborators/${collaboratorId}`],
    ['leaves', collaboratorId, 'POST', '/leave'],
  ] as const)('recovers after its author %s', async (_name, actorId, method, path) => {
    const { state, notified, call, setLevel, publishedLevel } = setup();

    state.rejectPublications = true;
    expect(await setLevel(collaboratorId, 21)).toBe(200);
    expect(await call(actorId, method, path)).toBe(204);
    expect(publishedLevel()).toBeUndefined();

    state.rejectPublications = false;
    await vi.advanceTimersByTimeAsync(1_000);

    expect(publishedLevel()).toBe(21);
    expect(notified).toEqual([1]);
  });

  it('keeps the owner’s change when a later author loses access', async () => {
    const { state, notified, call, setLevel, publishedLevel } = setup();

    state.rejectPublications = true;
    await setLevel(ownerId, 21);
    await call(collaboratorId, 'PATCH', `/pokemon/${pokemonId}`, { nickname: 'Pika' });
    await call(ownerId, 'DELETE', `/collaborators/${collaboratorId}`);

    state.rejectPublications = false;
    await vi.advanceTimersByTimeAsync(1_000);

    expect(publishedLevel()).toBe(21);
    expect(notified).toEqual([1]);
  });

  it('publishes when access is revoked between the change and the first attempt', async () => {
    const { state, hooks, notified, setLevel, publishedLevel } = setup();

    hooks.beforeFirstAttempt = async () => void state.collaborators.delete(collaboratorId);

    expect(await setLevel(collaboratorId, 21)).toBe(200);
    expect(publishedLevel()).toBe(21);
    expect(notified).toEqual([1]);
  });

  it('ends without publishing when the run was deleted', async () => {
    const { state, logger, notified, setLevel } = setup();

    state.rejectPublications = true;
    await setLevel(collaboratorId, 21);
    state.exists = false;
    state.rejectPublications = false;
    await vi.advanceTimersByTimeAsync(200_000);

    expect(state.published).toBeNull();
    expect(notified).toEqual([]);
    expect(logger.error).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('authorization is still required from people', () => {
  it('rejects a manual publication without access', async () => {
    const { state, notified, call } = setup();

    expect(await call(strangerId, 'POST', '/pokemon/publish')).toBe(404);
    await call(collaboratorId, 'POST', '/leave');
    expect(await call(collaboratorId, 'POST', '/pokemon/publish')).toBe(404);

    expect(state.published).toBeNull();
    expect(notified).toEqual([]);

    expect(await call(ownerId, 'POST', '/pokemon/publish')).toBe(200);
    expect(notified).toEqual([1]);
  });

  it('does not synchronize for a rejected change', async () => {
    const { state, notified, call, setLevel } = setup();

    await call(collaboratorId, 'POST', '/leave');

    expect(await setLevel(strangerId, 50)).toBe(404);
    expect(await setLevel(collaboratorId, 50)).toBe(404);
    await vi.advanceTimersByTimeAsync(200_000);

    // El equipo nunca se publicó: cualquier sincronización habría dejado un snapshot.
    expect(state.published).toBeNull();
    expect(notified).toEqual([]);
  });

  it('does not offer the internal synchronization on the service given to the routes', () => {
    expect(Object.getOwnPropertyNames(RunPokemonPublicationService.prototype).sort()).toEqual([
      'constructor',
      'getStatus',
      'publish',
    ]);
  });
});
