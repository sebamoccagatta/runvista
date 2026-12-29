import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildApp } from '../../app.js';
import { IdConflictError } from '../runs/id-conflict.js';
import { TeamSlotOccupiedError } from './run-pokemon.service.js';

const actorId = '550e8400-e29b-41d4-a716-446655440000';
const runId = '660e8400-e29b-41d4-a716-446655440000';
const pokemonId = '770e8400-e29b-41d4-a716-446655440000';
const origin = 'http://localhost:5173';

const pokemon = {
  id: pokemonId,
  runId,
  speciesId: 658,
  nickname: 'Ninja',
  level: 42,
  isShiny: false,
  status: 'TEAM',
  teamSlot: 1,
  createdAt: new Date('2026-11-23T12:00:00.000Z'),
  updatedAt: new Date('2026-11-23T12:00:00.000Z'),
};

const apps: ReturnType<typeof buildApp>[] = [];

function createTestApp(overrides: Record<string, unknown> = {}) {
  const service = {
    list: vi.fn().mockResolvedValue({ found: true, pokemon: [pokemon] }),
    create: vi.fn().mockResolvedValue({ found: true, created: true, pokemon }),
    update: vi.fn().mockResolvedValue({ found: true, pokemon }),
    move: vi.fn().mockResolvedValue({ found: true, pokemon }),
    ...overrides,
  };

  const onTeamMayHaveChanged = vi.fn().mockResolvedValue(undefined);

  const app = buildApp({
    allowedOrigins: [origin],
    runPokemon: { service, resolveActorId: () => actorId, onTeamMayHaveChanged },
  });

  apps.push(app);

  return { app, service, onTeamMayHaveChanged };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('automatic team publication from the Pokémon routes', () => {
  it('publishes after a Pokémon is created', async () => {
    const { app, onTeamMayHaveChanged } = createTestApp();

    const response = await app.inject({
      method: 'POST',
      url: `/api/runs/${runId}/pokemon`,
      headers: { origin },
      payload: { speciesId: 658, nickname: 'Ninja', level: 42, status: 'TEAM', teamSlot: 1 },
    });

    expect(response.statusCode).toBe(201);
    expect(onTeamMayHaveChanged).toHaveBeenCalledExactlyOnceWith(runId);
  });

  it('publishes too when the Pokémon already existed: the first answer may have been lost', async () => {
    const { app, onTeamMayHaveChanged } = createTestApp({
      create: vi.fn().mockResolvedValue({ found: true, created: false, pokemon }),
    });

    const response = await app.inject({
      method: 'POST',
      url: `/api/runs/${runId}/pokemon`,
      headers: { origin },
      payload: { id: pokemonId, speciesId: 658 },
    });

    expect(response.statusCode).toBe(200);
    expect(onTeamMayHaveChanged).toHaveBeenCalledExactlyOnceWith(runId);
  });

  it('answers 409 without details, and does not publish, when the id is taken elsewhere', async () => {
    const { app, onTeamMayHaveChanged } = createTestApp({
      create: vi.fn().mockRejectedValue(new IdConflictError()),
    });

    const response = await app.inject({
      method: 'POST',
      url: `/api/runs/${runId}/pokemon`,
      headers: { origin },
      payload: { id: pokemonId, speciesId: 658 },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: 'ID_CONFLICT' });
    expect(onTeamMayHaveChanged).not.toHaveBeenCalled();
  });

  it('publishes after a Pokémon is edited', async () => {
    const { app, onTeamMayHaveChanged } = createTestApp();

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/runs/${runId}/pokemon/${pokemonId}`,
      headers: { origin },
      payload: { level: 43 },
    });

    expect(response.statusCode).toBe(200);
    expect(onTeamMayHaveChanged).toHaveBeenCalledExactlyOnceWith(runId);
  });

  it('publishes after a Pokémon is moved', async () => {
    const { app, onTeamMayHaveChanged } = createTestApp();

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/runs/${runId}/pokemon/${pokemonId}/move`,
      headers: { origin },
      payload: { status: 'BOX' },
    });

    expect(response.statusCode).toBe(200);
    expect(onTeamMayHaveChanged).toHaveBeenCalledExactlyOnceWith(runId);
  });

  it('does not publish when the request is rejected', async () => {
    const { app, onTeamMayHaveChanged } = createTestApp({
      create: vi.fn().mockRejectedValue(new TeamSlotOccupiedError()),
    });

    const response = await app.inject({
      method: 'POST',
      url: `/api/runs/${runId}/pokemon`,
      headers: { origin },
      payload: { speciesId: 658, status: 'TEAM', teamSlot: 1 },
    });

    expect(response.statusCode).toBe(409);
    expect(onTeamMayHaveChanged).not.toHaveBeenCalled();
  });

  it('does not publish when the Pokémon does not exist', async () => {
    const { app, onTeamMayHaveChanged } = createTestApp({
      update: vi.fn().mockResolvedValue({ found: false }),
    });

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/runs/${runId}/pokemon/${pokemonId}`,
      headers: { origin },
      payload: { level: 43 },
    });

    expect(response.statusCode).toBe(404);
    expect(onTeamMayHaveChanged).not.toHaveBeenCalled();
  });

  // El servicio responde lo mismo si la partida no existe o si la persona no tiene permiso.
  it.each([
    ['POST', '', { speciesId: 658, status: 'TEAM', teamSlot: 1 }],
    ['PATCH', `/${pokemonId}`, { level: 43 }],
    ['PATCH', `/${pokemonId}/move`, { status: 'BOX' }],
  ] as const)('does not publish when %s %s is not authorized', async (method, path, payload) => {
    const denied = vi.fn().mockResolvedValue({ found: false });
    const { app, onTeamMayHaveChanged } = createTestApp({
      create: denied,
      update: denied,
      move: denied,
    });

    const response = await app.inject({
      method,
      url: `/api/runs/${runId}/pokemon${path}`,
      headers: { origin },
      payload,
    });

    expect(response.statusCode).toBe(404);
    expect(denied).toHaveBeenCalledOnce();
    expect(onTeamMayHaveChanged).not.toHaveBeenCalled();
  });

  it('does not publish for a request that fails validation', async () => {
    const { app, onTeamMayHaveChanged } = createTestApp();

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/runs/${runId}/pokemon/${pokemonId}`,
      headers: { origin },
      payload: { level: 9999 },
    });

    expect(response.statusCode).toBe(400);
    expect(onTeamMayHaveChanged).not.toHaveBeenCalled();
  });

  it('keeps the user’s change even if publishing to OBS fails', async () => {
    const { app, onTeamMayHaveChanged } = createTestApp();
    onTeamMayHaveChanged.mockRejectedValue(new Error('database unavailable'));

    const response = await app.inject({
      method: 'PATCH',
      url: `/api/runs/${runId}/pokemon/${pokemonId}`,
      headers: { origin },
      payload: { level: 43 },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().pokemon.id).toBe(pokemonId);
  });

  it('does not publish anything when listing', async () => {
    const { app, onTeamMayHaveChanged } = createTestApp();

    await app.inject({ method: 'GET', url: `/api/runs/${runId}/pokemon` });

    expect(onTeamMayHaveChanged).not.toHaveBeenCalled();
  });
});
