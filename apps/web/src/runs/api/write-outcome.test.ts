import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setRunBadge } from '../badges/badges.api';
import {
  acceptInvitation,
  createInvitation,
  leaveRun,
  removeCollaborator,
  revokeInvitation,
} from '../collaborators/collaborators.api';
import { getRunConfiguration, saveRunConfiguration } from '../configuration/configuration.api';
import { generateObsAccess, getObsAccess, revokeObsAccess } from '../overlays/obs-access.api';
import {
  createDefaultOverlayLayout,
  createRunOverlay,
  deleteRunOverlay,
  listRunOverlays,
  updateRunOverlay,
} from '../overlays/overlay.api';
import {
  createRunPokemon,
  listRunPokemon,
  moveRunPokemon,
  updateRunPokemon,
} from '../pokemon/pokemon.api';
import { getTeamPublication, publishTeam } from '../pokemon/publication.api';
import {
  createRun,
  deleteRun,
  getRejectedWriteMessage,
  getRun,
  isWriteOutcomeUnknown,
  listRuns,
  updateRun,
} from './runs.api';

const id = '550e8400-e29b-41d4-a716-446655440000';
const token = 'a'.repeat(64);
const fetchMock = vi.fn<typeof fetch>();

const withBody: [string, () => Promise<unknown>][] = [
  ['createRun', () => createRun({ id, title: 'A', description: null })],
  ['updateRun', () => updateRun(id, { title: 'A' })],
  ['setRunBadge', () => setRunBadge(id, 'kanto-boulder', true)],
  [
    'saveRunConfiguration',
    () => saveRunConfiguration(id, { gameId: 'x', challengeType: 'NORMAL' }),
  ],
  ['createInvitation', () => createInvitation(id)],
  ['acceptInvitation', () => acceptInvitation(token)],
  ['generateObsAccess', () => generateObsAccess(id, id)],
  ['createRunOverlay', () => createRunOverlay(id, 'A', createDefaultOverlayLayout())],
  ['updateRunOverlay', () => updateRunOverlay(id, id, { name: 'A' })],
  ['createRunPokemon', () => createRunPokemon(id, { id, speciesId: 1 })],
  ['updateRunPokemon', () => updateRunPokemon(id, id, { level: 5 })],
  ['moveRunPokemon', () => moveRunPokemon(id, id, { status: 'BOX' })],
  ['publishTeam', () => publishTeam(id)],
];

const withoutBody: [string, () => Promise<unknown>][] = [
  ['deleteRun', () => deleteRun(id)],
  ['revokeInvitation', () => revokeInvitation(id, id)],
  ['removeCollaborator', () => removeCollaborator(id, id)],
  ['leaveRun', () => leaveRun(id)],
  ['revokeObsAccess', () => revokeObsAccess(id, id)],
  ['deleteRunOverlay', () => deleteRunOverlay(id, id)],
];

const reads: [string, () => Promise<unknown>][] = [
  ['listRuns', () => listRuns()],
  ['getRun', () => getRun(id)],
  ['getRunConfiguration', () => getRunConfiguration(id)],
  ['getObsAccess', () => getObsAccess(id, id)],
  ['listRunOverlays', () => listRunOverlays(id)],
  ['listRunPokemon', () => listRunPokemon(id)],
  ['getTeamPublication', () => getTeamPublication(id)],
];

const writes = [...withBody, ...withoutBody];

const failure = (call: () => Promise<unknown>) =>
  call().then(
    () => {
      throw new Error('Expected a rejection');
    },
    (error: unknown) => error,
  );

const answer = (body: BodyInit | null, status: number) =>
  fetchMock.mockImplementation(() => Promise.resolve(new Response(body, { status })));

/** Respuesta que confirma el estado y se corta en la mitad del cuerpo. */
const interrupted = (status: number) =>
  new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"id":"55'));
        controller.error(new TypeError('network error'));
      },
    }),
    { status },
  );

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each(writes)('%s: resultado de la escritura', (_name, write) => {
  it('is unknown when the connection fails, and is sent only once', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    expect(isWriteOutcomeUnknown(await failure(write))).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['500 without a guarantee', JSON.stringify({ error: 'INTERNAL_SERVER_ERROR' }), 500],
    ['502 from a proxy', '<html>Bad gateway</html>', 502],
    ['503 without a known code', '', 503],
    ['504 from a proxy', '', 504],
    ['408 from a proxy', '', 408],
    ['WRITE_OUTCOME_UNKNOWN', JSON.stringify({ error: 'WRITE_OUTCOME_UNKNOWN' }), 500],
  ])('is unknown after %s', async (_label, body, status) => {
    answer(body, status);

    expect(await failure(write)).toMatchObject({ status, code: 'WRITE_OUTCOME_UNKNOWN' });
  });

  it.each([
    [400, 'INVALID_BODY'],
    [401, 'UNAUTHORIZED'],
    [404, 'RUN_NOT_FOUND'],
    [409, 'QUOTA_EXCEEDED'],
    [429, 'RATE_LIMITED'],
    [503, 'DATABASE_BUSY'],
    [503, 'WRITES_PAUSED'],
  ])('is an explicit rejection after %i %s', async (status, code) => {
    answer(JSON.stringify({ error: code }), status);

    const error = await failure(write);

    expect(error).toMatchObject({ status, code });
    expect(isWriteOutcomeUnknown(error)).toBe(false);
    expect(getRejectedWriteMessage(error) !== null).toBe(status === 503);
  });
});

describe.each(withBody)('%s: respuesta exitosa que no se puede usar', (_name, write) => {
  it.each([
    ['incomplete JSON', '{"id":"55', 200],
    ['HTML', '<html>Portal</html>', 200],
    ['an unexpected body', '{}', 200],
    ['null', 'null', 200],
    ['no body', null, 204],
  ])('is unknown with %s', async (_label, body, status) => {
    answer(body, status);

    expect(isWriteOutcomeUnknown(await failure(write))).toBe(true);
  });

  it('is unknown when the body is cut', async () => {
    fetchMock.mockResolvedValue(interrupted(201));

    expect(isWriteOutcomeUnknown(await failure(write))).toBe(true);
  });
});

describe.each(withoutBody)('%s: respuesta sin cuerpo', (_name, write) => {
  it('accepts a 204', async () => {
    answer(null, 204);

    await expect(write()).resolves.toBeUndefined();
  });

  it('does not take a page from an intermediary as confirmation', async () => {
    answer('<html>Portal</html>', 200);

    expect(isWriteOutcomeUnknown(await failure(write))).toBe(true);
  });
});

describe.each(reads)('%s: una lectura nunca es una escritura sin confirmar', (_name, read) => {
  it('keeps the network error as it is', async () => {
    const offline = new TypeError('Failed to fetch');

    fetchMock.mockRejectedValue(offline);

    expect(await failure(read)).toBe(offline);
  });

  it.each([
    ['500', '', 500],
    ['invalid JSON', '{"id":', 200],
    ['an unexpected body', '"x"', 200],
  ])('is a common failure with %s', async (_label, body, status) => {
    answer(body, status);

    expect(isWriteOutcomeUnknown(await failure(read))).toBe(false);
  });
});

it('does not turn a programming error into an unknown outcome', async () => {
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;

  const error = await failure(() => updateRun(id, cyclic as never));

  expect(error).toBeInstanceOf(TypeError);
  expect(isWriteOutcomeUnknown(error)).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
});
