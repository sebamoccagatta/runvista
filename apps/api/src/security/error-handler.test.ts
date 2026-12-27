import { Writable } from 'node:stream';

import { describe, expect, it, vi } from 'vitest';

import { buildApp } from '../app.js';
import { WritesPausedError } from '../db/write-pause.js';
import { DatabaseBusyError, WriteOutcomeUnknownError } from '../db/write-transaction.js';
import { HistoryRateLimitedError } from '../modules/run-history/history-limits.js';
import { overlayEventBus } from '../modules/run-overlays/overlay-events.js';
import { RunFinishedError } from '../modules/runs/run-write.js';

const origin = 'https://runvista.example.com';
const runId = '660e8400-e29b-41d4-a716-446655440000';

/** Registra un Pokémon con un servicio que falla y devuelve la respuesta y los avisos. */
async function registerWith(error: Error) {
  const onTeamMayHaveChanged = vi.fn();
  const events: string[] = [];
  const stop = overlayEventBus.subscribeMember(runId, (event) => events.push(event.type));

  const app = buildApp({
    allowedOrigins: [origin],
    logStream: new Writable({ write: (_chunk, _encoding, done) => done() }),
    runPokemon: {
      service: { create: vi.fn().mockRejectedValue(error) } as never,
      resolveActorId: () => 'actor',
      onTeamMayHaveChanged,
    },
  });

  const response = await app.inject({
    method: 'POST',
    url: `/api/runs/${runId}/pokemon`,
    headers: { origin },
    payload: { speciesId: 25 },
  });

  stop();
  await app.close();

  expect(events).toEqual([]);
  expect(onTeamMayHaveChanged).not.toHaveBeenCalled();

  return response;
}

describe('database errors over HTTP', () => {
  it('answers a retryable 503 when nothing was saved', async () => {
    const response = await registerWith(new DatabaseBusyError('LOCK', new Error('secret SQL')));

    expect(response.statusCode).toBe(503);
    expect(response.headers['retry-after']).toBe('2');
    expect(response.headers['access-control-expose-headers']).toBe('Retry-After');
    expect(response.json().error).toBe('DATABASE_BUSY');
    expect(response.body).not.toContain('secret SQL');
  });

  it('does not invite to retry when the outcome is unknown', async () => {
    const response = await registerWith(new WriteOutcomeUnknownError(new Error('secret SQL')));

    expect(response.statusCode).toBe(500);
    expect(response.headers['retry-after']).toBeUndefined();
    expect(response.json().error).toBe('WRITE_OUTCOME_UNKNOWN');
    expect(response.body).not.toContain('secret SQL');
  });

  it('answers 503 without a retry time while writes are paused', async () => {
    const response = await registerWith(new WritesPausedError());

    expect(response.statusCode).toBe(503);
    expect(response.json().error).toBe('WRITES_PAUSED');
    expect(response.headers['retry-after']).toBeUndefined();
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('answers 409 on a finished run', async () => {
    const response = await registerWith(new RunFinishedError());

    expect(response.statusCode).toBe(409);
    expect(response.json().error).toBe('RUN_FINISHED');
    expect(response.headers['retry-after']).toBeUndefined();
  });

  it('answers 429 with the time left when a run records too fast', async () => {
    const response = await registerWith(new HistoryRateLimitedError(17));

    expect(response.statusCode).toBe(429);
    expect(response.headers['retry-after']).toBe('17');
    expect(response.json().error).toBe('RATE_LIMITED');
  });

  it('keeps any other database error as a generic 500', async () => {
    const response = await registerWith(Object.assign(new Error('secret SQL'), { code: 'P2010' }));

    expect(response.statusCode).toBe(500);
    expect(response.headers['retry-after']).toBeUndefined();
    expect(response.json()).toEqual({ statusCode: 500, error: 'INTERNAL_SERVER_ERROR' });
  });
});
