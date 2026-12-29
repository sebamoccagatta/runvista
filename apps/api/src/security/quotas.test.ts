import { describe, expect, it, vi } from 'vitest';

import { buildApp } from '../app.js';
import { RunOverlayService } from '../modules/run-overlays/run-overlay.service.js';
import { RunPokemonService } from '../modules/run-pokemon/run-pokemon.service.js';
import { RunService } from '../modules/runs/run.service.js';
import { QUOTAS, QuotaExceededError } from './quotas.js';

const actorId = '550e8400-e29b-41d4-a716-446655440000';
const runId = '660e8400-e29b-41d4-a716-446655440000';

function prismaWith(tx: Record<string, unknown>) {
  return {
    $transaction: async (callback: (client: unknown) => unknown) => callback(tx),
  } as never;
}

describe('run quota', () => {
  function runService(owned: number) {
    const create = vi.fn().mockResolvedValue([{ id: runId, ownerId: actorId }]);
    const participant = vi.fn().mockResolvedValue({});

    const service = new RunService(
      prismaWith({
        run: { count: vi.fn().mockResolvedValue(owned), createManyAndReturn: create },
        runParticipant: { create: participant },
      }),
    );

    return { service, create };
  }

  it('allows creating a run just below the limit', async () => {
    const { service, create } = runService(QUOTAS.runsPerUser - 1);

    await service.create(actorId, { title: 'Nuzlocke' });

    expect(create).toHaveBeenCalledTimes(1);
  });

  it('rejects the run that would exceed the limit, without creating anything', async () => {
    const { service, create } = runService(QUOTAS.runsPerUser);

    await expect(service.create(actorId, { title: 'Nuzlocke' })).rejects.toMatchObject({
      name: 'QuotaExceededError',
      resource: 'RUNS',
      limit: QUOTAS.runsPerUser,
    });

    expect(create).not.toHaveBeenCalled();
  });
});

describe('overlay quota', () => {
  function overlayService(existing: number) {
    const create = vi.fn().mockResolvedValue({
      id: 'o1',
      runId,
      name: 'Escena',
      layout: {},
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const service = new RunOverlayService(
      prismaWith({
        $queryRaw: vi.fn().mockResolvedValue([{ id: runId, ownerId: actorId, finishedAt: null }]),
        runOverlay: { count: vi.fn().mockResolvedValue(existing), create },
      }),
    );

    return { service, create };
  }

  it('rejects an overlay beyond the limit, without creating it', async () => {
    const { service, create } = overlayService(QUOTAS.overlaysPerRun);

    const { createDefaultOverlayLayout } = await import('@runvista/overlay-engine');

    await expect(
      service.create(actorId, runId, { name: 'Escena', layout: createDefaultOverlayLayout() }),
    ).rejects.toBeInstanceOf(QuotaExceededError);

    expect(create).not.toHaveBeenCalled();
  });
});

describe('pokemon quota', () => {
  function pokemonService(existing: number) {
    const create = vi.fn().mockResolvedValue({ id: 'p1' });

    const service = new RunPokemonService(
      prismaWith({
        $queryRaw: vi.fn().mockResolvedValue([{ id: runId, ownerId: actorId, finishedAt: null }]),
        runParticipant: { findUnique: vi.fn().mockResolvedValue(null) },
        runPokemon: { count: vi.fn().mockResolvedValue(existing), create },
      }),
    );

    return { service, create };
  }

  const pokemon = { speciesId: 25, status: 'BOX' as const, isShiny: false };

  it('allows registering a Pokemon just below the limit', async () => {
    const { service, create } = pokemonService(QUOTAS.pokemonPerRun - 1);

    await service.create(actorId, runId, pokemon);

    expect(create).toHaveBeenCalledTimes(1);
  });

  it('rejects a Pokemon beyond the limit, without creating it', async () => {
    const { service, create } = pokemonService(QUOTAS.pokemonPerRun);

    await expect(service.create(actorId, runId, pokemon)).rejects.toMatchObject({
      resource: 'POKEMON',
      limit: QUOTAS.pokemonPerRun,
    });

    expect(create).not.toHaveBeenCalled();
  });
});

describe('quota responses', () => {
  const origin = 'http://localhost:5173';

  it('answers 409 QUOTA_EXCEEDED when a run cannot be created', async () => {
    const app = buildApp({
      allowedOrigins: [origin],
      runs: {
        service: {
          create: async () => {
            throw new QuotaExceededError('RUNS', QUOTAS.runsPerUser);
          },
          list: async () => [],
          getById: async () => null,
          update: async () => null,
          remove: async () => false,
        } as never,
        resolveActorId: () => actorId,
      },
    });

    const response = await app.inject({
      method: 'POST',
      url: '/api/runs',
      headers: { origin, 'content-type': 'application/json' },
      payload: { title: 'Nuzlocke' },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: 'QUOTA_EXCEEDED',
      resource: 'RUNS',
      limit: QUOTAS.runsPerUser,
    });

    await app.close();
  });

  it('answers 409 QUOTA_EXCEEDED when a Pokemon cannot be registered', async () => {
    const app = buildApp({
      allowedOrigins: [origin],
      runPokemon: {
        service: {
          list: async () => ({ found: false }),
          create: async () => {
            throw new QuotaExceededError('POKEMON', QUOTAS.pokemonPerRun);
          },
          update: async () => ({ found: false }),
          move: async () => ({ found: false }),
        } as never,
        resolveActorId: () => actorId,
      },
    });

    const response = await app.inject({
      method: 'POST',
      url: `/api/runs/${runId}/pokemon`,
      headers: { origin, 'content-type': 'application/json' },
      payload: { speciesId: 25, status: 'BOX' },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: 'QUOTA_EXCEEDED', resource: 'POKEMON' });

    await app.close();
  });
});
