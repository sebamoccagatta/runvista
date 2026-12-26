import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildApp } from '../../app.js';
import { overlayEventBus } from '../run-overlays/overlay-events.js';
import { OVERLAY_STREAM_CONFIG } from '../run-overlays/overlay-stream.config.js';
import { streamConnectionLimiter } from '../../security/connection-limit.js';

const actorId = '550e8400-e29b-41d4-a716-446655440000';
const otherUserId = '990e8400-e29b-41d4-a716-446655440000';
const runId = '660e8400-e29b-41d4-a716-446655440000';
const otherRunId = '880e8400-e29b-41d4-a716-446655440000';

const READ_TIMEOUT_MS = 3000;

type App = ReturnType<typeof buildApp>;

interface SseClient {
  readEvent: () => Promise<string>;
  expectEnd: () => Promise<void>;
  close: () => void;
}

const apps: App[] = [];
const clients: SseClient[] = [];

// Respuestas cuyo cuerpo no se lee. Hay que conservarlas: si el recolector de basura se lleva
// una, `fetch` cancela su conexión y la API libera el cupo en medio del test.
const heldResponses: Response[] = [];

function createTestApp({
  canView = true,
  signedIn = true,
}: { canView?: boolean; signedIn?: boolean } = {}) {
  const service = {
    canView: vi.fn().mockResolvedValue(canView),
  };

  const app = buildApp({
    runEvents: {
      service,
      resolveActorId: () => (signedIn ? actorId : null),
    },
  });

  apps.push(app);

  return { app, service };
}

async function readWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  let timeout: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error('Timed out waiting for SSE data')),
          READ_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timeout !== undefined) {
      clearTimeout(timeout);
    }
  }
}

async function connect(app: App, id = runId): Promise<SseClient> {
  const baseUrl = await app.listen({ host: '127.0.0.1', port: 0 });
  const controller = new AbortController();

  const response = await fetch(`${baseUrl}/api/runs/${id}/events`, {
    signal: controller.signal,
    headers: { Accept: 'text/event-stream' },
  });

  if (response.status !== 200 || !response.body) {
    controller.abort();

    throw new Error(`Expected SSE response 200, got ${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  let buffer = '';

  const client: SseClient = {
    async readEvent() {
      while (true) {
        const separator = buffer.indexOf('\n\n');

        if (separator !== -1) {
          const frame = buffer.slice(0, separator);
          buffer = buffer.slice(separator + 2);

          const eventLine = frame.split('\n').find((line) => line.startsWith('event:'));

          // Los comentarios (heartbeat) y `retry` no son eventos.
          if (eventLine) {
            return eventLine.slice('event:'.length).trim();
          }

          continue;
        }

        const result = await readWithTimeout(reader);

        if (result.done) {
          throw new Error('SSE connection closed unexpectedly');
        }

        buffer += decoder.decode(result.value, { stream: true });
      }
    },

    async expectEnd() {
      const result = await readWithTimeout(reader);

      expect(result.done).toBe(true);
    },

    close() {
      controller.abort();
      void reader.cancel().catch(() => undefined);
    },
  };

  clients.push(client);

  return client;
}

afterEach(async () => {
  heldResponses.length = 0;

  for (const client of clients.splice(0)) {
    client.close();
  }

  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('GET /api/runs/:runId/events', () => {
  it('requires a session', async () => {
    const { app } = createTestApp({ signedIn: false });

    const response = await app.inject({ method: 'GET', url: `/api/runs/${runId}/events` });

    expect(response.statusCode).toBe(401);
  });

  it('answers 404 to someone without access, as for a run that does not exist', async () => {
    const { app } = createTestApp({ canView: false });

    const response = await app.inject({ method: 'GET', url: `/api/runs/${runId}/events` });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'RUN_NOT_FOUND' });
  });

  it('rejects an id that is not a UUID', async () => {
    const { app, service } = createTestApp();

    const response = await app.inject({ method: 'GET', url: '/api/runs/no-es-uuid/events' });

    expect(response.statusCode).toBe(404);
    expect(service.canView).not.toHaveBeenCalled();
  });

  it('confirms the connection and keeps the member out of the OBS quota', async () => {
    const { app, service } = createTestApp();

    const client = await connect(app);

    expect(await client.readEvent()).toBe('connected');
    expect(service.canView).toHaveBeenCalledWith(actorId, runId);

    expect(overlayEventBus.getMemberSubscriberCount(runId)).toBe(1);
    expect(overlayEventBus.getSubscriberCount(runId)).toBe(0);
  });

  it('tells the member when the pokemon or the badges of their run change', async () => {
    const { app } = createTestApp();
    const client = await connect(app);

    await client.readEvent();

    overlayEventBus.notifyPokemon(runId);
    overlayEventBus.notifyBadges(runId);

    expect(await client.readEvent()).toBe('pokemon-changed');
    expect(await client.readEvent()).toBe('badges-changed');
  });

  it('ignores what happens in other runs and the OBS-only team publication', async () => {
    const { app } = createTestApp();
    const client = await connect(app);

    await client.readEvent();

    overlayEventBus.notifyPokemon(otherRunId);
    overlayEventBus.publishTeam(runId, 7);
    overlayEventBus.notifyPokemon(runId);

    expect(await client.readEvent()).toBe('pokemon-changed');
  });

  it('closes the connection of a collaborator who is removed, and only theirs', async () => {
    const { app } = createTestApp();
    const client = await connect(app);

    await client.readEvent();

    overlayEventBus.removeMember(runId, otherUserId);
    overlayEventBus.notifyPokemon(runId);

    expect(await client.readEvent()).toBe('pokemon-changed');

    overlayEventBus.removeMember(runId, actorId);

    expect(await client.readEvent()).toBe('access-revoked');

    await client.expectEnd();
  });

  it('closes the connection when the run is deleted', async () => {
    const { app } = createTestApp();
    const client = await connect(app);

    await client.readEvent();

    overlayEventBus.deleteRun(runId);

    expect(await client.readEvent()).toBe('access-revoked');

    await client.expectEnd();
  });

  it('limits how many connections one user can hold, and frees the slot when one closes', async () => {
    const { app } = createTestApp();
    const baseUrl = await app.listen({ host: '127.0.0.1', port: 0 });

    const limit = OVERLAY_STREAM_CONFIG.maxMemberConnectionsPerUser;
    const aborts: AbortController[] = [];

    for (let index = 0; index < limit; index += 1) {
      const controller = new AbortController();

      aborts.push(controller);

      const response = await fetch(`${baseUrl}/api/runs/${runId}/events`, {
        signal: controller.signal,
      });

      expect(response.status).toBe(200);
      heldResponses.push(response);
    }

    const overLimit = await fetch(`${baseUrl}/api/runs/${runId}/events`);

    expect(overLimit.status).toBe(429);
    expect(overLimit.headers.get('retry-after')).toBe(
      String(OVERLAY_STREAM_CONFIG.retryAfterSeconds),
    );
    expect(await overLimit.json()).toEqual({ error: 'RUN_EVENTS_CONNECTION_LIMIT' });

    // Al cerrarse una conexión, el cupo vuelve a estar disponible.
    aborts[0]!.abort();

    await vi.waitFor(() => {
      expect(streamConnectionLimiter.count(`member:${actorId}`)).toBe(limit - 1);
    });

    const afterRelease = await fetch(`${baseUrl}/api/runs/${runId}/events`);

    expect(afterRelease.status).toBe(200);

    aborts.forEach((controller) => controller.abort());
    await afterRelease.body?.cancel();
  });

  it('does not leave the stream open when access is lost while connecting', async () => {
    const { app, service } = createTestApp();

    service.canView.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    const client = await connect(app);

    expect(await client.readEvent()).toBe('access-revoked');

    await client.expectEnd();
    expect(overlayEventBus.getMemberSubscriberCount(runId)).toBe(0);
  });
});
