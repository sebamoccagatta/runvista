import { once } from 'node:events';
import { connect as connectSocket, type AddressInfo, type Socket } from 'node:net';
import { setImmediate as nextTurn } from 'node:timers/promises';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildApp } from '../../app.js';
import { streamConnectionLimiter } from '../../security/connection-limit.js';
import { overlayEventBus } from './overlay-events.js';
import { OVERLAY_STREAM_CONFIG } from './overlay-stream.config.js';

// Ciclo de vida de una conexión en vivo con sockets reales. El momento exacto de cada
// desconexión se controla con promesas diferidas, no con esperas de tiempo.

const actorId = '550e8400-e29b-41d4-a716-446655440000';
const runId = '660e8400-e29b-41d4-a716-446655440000';
const overlayId = '770e8400-e29b-41d4-a716-446655440000';
const token = 'a'.repeat(64);

type App = ReturnType<typeof buildApp>;
type Validation = ReturnType<typeof vi.fn<() => Promise<unknown>>>;

interface Channel {
  name: string;
  path: string;
  allowed: unknown;
  actorKey: string;
  actorLimit: number;
  subscribers: () => number;
  build: (validate: Validation) => App;
}

const channels: Channel[] = [
  {
    name: 'OBS',
    path: `/api/obs/overlays/${token}/events`,
    allowed: { runId, overlayId },
    actorKey: `overlay:${overlayId}`,
    actorLimit: OVERLAY_STREAM_CONFIG.maxConnectionsPerOverlay,
    subscribers: () => overlayEventBus.getTotalSubscriberCount(),
    build: (validate) =>
      buildApp({
        obsOverlays: {
          service: {
            getObsAccess: vi.fn(),
            issueObsToken: vi.fn(),
            revokeObsToken: vi.fn(),
            getPublicOverlay: vi.fn(),
            getObsStreamAccess: validate as never,
          },
          resolveActorId: () => null,
        },
      }),
  },
  {
    name: 'members',
    path: `/api/runs/${runId}/events`,
    allowed: true,
    actorKey: `member:${actorId}`,
    actorLimit: OVERLAY_STREAM_CONFIG.maxMemberConnectionsPerUser,
    subscribers: () => overlayEventBus.getTotalMemberSubscriberCount(),
    build: (validate) =>
      buildApp({
        runEvents: {
          service: { canView: validate as never },
          resolveActorId: () => actorId,
        },
      }),
  },
];

function deferred() {
  let resolve: (value: unknown) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;

  const promise = new Promise<unknown>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });

  return { promise, resolve, reject };
}

/** Deja correr lo que el handler tenga pendiente después de resolver una validación. */
async function settle() {
  for (let turn = 0; turn < 10; turn += 1) {
    await nextTurn();
  }
}

const apps: App[] = [];
const sockets: Socket[] = [];

afterEach(async () => {
  for (const socket of sockets.splice(0)) {
    socket.destroy();
  }

  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe.each(channels)('$name live channel lifecycle', (channel) => {
  const request = `GET ${channel.path} HTTP/1.1\r\nHost: localhost\r\n\r\n`;

  async function start(validate: Validation) {
    const app = channel.build(validate);

    apps.push(app);

    await app.listen({ host: '127.0.0.1', port: 0 });

    return app;
  }

  /** Abre una conexión y devuelve los dos extremos, para saber cuándo la ve cerrada la API. */
  async function open(app: App, payload = request) {
    const accepted = once(app.server, 'connection') as Promise<[Socket]>;
    const client = connectSocket((app.server.address() as AddressInfo).port, '127.0.0.1');

    client.on('error', () => undefined);
    client.write(payload);
    sockets.push(client);

    const [server] = await accepted;

    let received = '';

    client.on('data', (chunk: Buffer) => {
      received += chunk.toString('utf8');
    });

    return {
      received: () => received,
      async disconnect() {
        const closed = once(server, 'close');

        client.destroy();
        await closed;
      },
    };
  }

  function expectNothingHeld() {
    expect(streamConnectionLimiter.count(channel.actorKey)).toBe(0);
    expect(streamConnectionLimiter.count('ip:127.0.0.1')).toBe(0);
    expect(channel.subscribers()).toBe(0);
  }

  it('holds nothing when the client leaves during the first access check', async () => {
    const firstCheck = deferred();
    const validate: Validation = vi.fn(() => firstCheck.promise);
    const app = await start(validate);
    const connection = await open(app);

    await vi.waitFor(() => expect(validate).toHaveBeenCalledTimes(1));
    await connection.disconnect();

    firstCheck.resolve(channel.allowed);
    await settle();

    expectNothingHeld();
  });

  it('still accepts connections after many clients left early', async () => {
    let pending: ReturnType<typeof deferred> | null = null;
    const validate: Validation = vi.fn(() => pending?.promise ?? Promise.resolve(channel.allowed));
    const app = await start(validate);

    for (let index = 0; index < channel.actorLimit; index += 1) {
      pending = deferred();

      const calls = validate.mock.calls.length;
      const connection = await open(app);

      await vi.waitFor(() => expect(validate).toHaveBeenCalledTimes(calls + 1));
      await connection.disconnect();

      pending.resolve(channel.allowed);
      await settle();
    }

    pending = null;

    const connection = await open(app);

    await vi.waitFor(() => expect(connection.received()).toContain('event: connected'));
    expect(streamConnectionLimiter.count(channel.actorKey)).toBe(1);
  });

  it('holds nothing when the client leaves during the second access check', async () => {
    const secondCheck = deferred();
    const validate: Validation = vi
      .fn(() => secondCheck.promise)
      .mockResolvedValueOnce(channel.allowed);
    const app = await start(validate);
    const connection = await open(app);

    await vi.waitFor(() => expect(validate).toHaveBeenCalledTimes(2));
    expect(streamConnectionLimiter.count(channel.actorKey)).toBe(1);
    expect(channel.subscribers()).toBe(1);

    await connection.disconnect();
    expectNothingHeld();

    secondCheck.resolve(channel.allowed);
    await settle();

    expectNothingHeld();
  });

  it.each([
    ['first', 0],
    ['second', 1],
  ])('holds nothing when the %s access check fails', async (_, successes) => {
    const validate: Validation = vi.fn().mockRejectedValue(new Error('database unavailable'));

    if (successes === 1) {
      validate.mockResolvedValueOnce(channel.allowed);
    }

    const app = await start(validate);
    const connection = await open(app);

    await vi.waitFor(() => expect(validate).toHaveBeenCalledTimes(successes + 1));
    await vi.waitFor(() => expect(connection.received()).toContain('HTTP/1.1'));
    await vi.waitFor(expectNothingHeld);

    expect(connection.received()).not.toContain('event: connected');
  });

  it('holds nothing for a pipelined request whose response never got the socket', async () => {
    const validate: Validation = vi.fn().mockResolvedValue(channel.allowed);
    const app = await start(validate);

    // La segunda respuesta queda en cola detrás de un stream que no termina: Node nunca le
    // asigna el socket, así que tampoco le avisa con `close` cuando la conexión se corta.
    const connection = await open(app, request + request);

    await vi.waitFor(() => expect(validate).toHaveBeenCalledTimes(4));
    await settle();
    expect(streamConnectionLimiter.count(channel.actorKey)).toBe(2);

    await connection.disconnect();
    await settle();

    expectNothingHeld();
  });

  it('does not open a stream once the server started closing', async () => {
    const firstCheck = deferred();
    const validate: Validation = vi.fn(() => firstCheck.promise);
    const app = await start(validate);
    const connection = await open(app);

    await vi.waitFor(() => expect(validate).toHaveBeenCalledTimes(1));

    const closing = app.close();

    await settle();
    firstCheck.resolve(channel.allowed);

    await vi.waitFor(() => expect(connection.received()).toContain('HTTP/1.1'));
    expect(connection.received()).toContain('HTTP/1.1 503');
    expectNothingHeld();

    await closing;
  });
});
