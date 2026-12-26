import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildApp } from '../../app.js';
import { streamConnectionLimiter } from '../../security/connection-limit.js';
import { overlayEventBus } from '../run-overlays/overlay-events.js';

const runId = '660e8400-e29b-41d4-a716-446655440000';
const ownerId = '550e8400-e29b-41d4-a716-446655440000';
const leaverId = '770e8400-e29b-41d4-a716-446655440000';
const otherId = '880e8400-e29b-41d4-a716-446655440000';
const origin = 'http://localhost:5173';

const leave = vi.fn<(actorId: string, runId: string) => Promise<boolean>>();

let app: ReturnType<typeof buildApp>;
let baseUrl: string;
let aborts: AbortController[] = [];

beforeEach(async () => {
  const members = new Set([ownerId, leaverId, otherId]);

  leave.mockReset();
  leave.mockImplementation(async (actorId) => members.delete(actorId));

  const resolveActorId = (request: { headers: Record<string, unknown> }) =>
    String(request.headers['x-test-user']);

  app = buildApp({
    allowedOrigins: [origin],
    runEvents: {
      service: { canView: async (actorId) => members.has(actorId) },
      resolveActorId,
    },
    runCollaborators: {
      service: {
        createInvitation: vi.fn(),
        list: vi.fn(),
        revokeInvitation: vi.fn(),
        removeCollaborator: vi.fn(),
        preview: vi.fn(),
        accept: vi.fn(),
        leave,
      },
      resolveActorId,
    },
  });

  baseUrl = await app.listen({ host: '127.0.0.1', port: 0 });
});

afterEach(async () => {
  aborts.forEach((controller) => controller.abort());
  aborts = [];

  await app.close();
});

/** Abre el canal en vivo de una persona y acumula los eventos que recibe. */
async function openChannel(userId: string) {
  const controller = new AbortController();

  aborts.push(controller);

  const response = await fetch(`${baseUrl}/api/runs/${runId}/events`, {
    signal: controller.signal,
    headers: { 'x-test-user': userId },
  });

  expect(response.status).toBe(200);

  const channel = { events: [] as string[], ended: false };

  void (async () => {
    const decoder = new TextDecoder();
    let text = '';

    for await (const chunk of response.body!) {
      text += decoder.decode(chunk, { stream: true });
      channel.events = [...text.matchAll(/^event: (.+)$/gm)].map((match) => match[1]!);
    }

    channel.ended = true;
  })().catch(() => undefined);

  await vi.waitFor(() => expect(channel.events).toEqual(['connected']));

  return channel;
}

function requestLeave(userId: string) {
  return fetch(`${baseUrl}/api/runs/${runId}/leave`, {
    method: 'POST',
    headers: { origin, 'x-test-user': userId },
  });
}

describe('leaving a run with its live channel open', () => {
  it('closes every channel of who left and frees their slots, and nobody else notices', async () => {
    const firstTab = await openChannel(leaverId);
    const secondTab = await openChannel(leaverId);
    const owner = await openChannel(ownerId);
    const other = await openChannel(otherId);

    expect((await requestLeave(leaverId)).status).toBe(204);

    overlayEventBus.notifyPokemon(runId);

    await vi.waitFor(() => {
      expect(firstTab.ended).toBe(true);
      expect(secondTab.ended).toBe(true);
      expect(owner.events).toEqual(['connected', 'pokemon-changed']);
      expect(other.events).toEqual(['connected', 'pokemon-changed']);
    });

    expect(firstTab.events).toEqual(['connected', 'access-revoked']);
    expect(secondTab.events).toEqual(['connected', 'access-revoked']);
    expect(owner.ended).toBe(false);
    expect(other.ended).toBe(false);

    expect(streamConnectionLimiter.count(`member:${leaverId}`)).toBe(0);
    expect(streamConnectionLimiter.count(`member:${ownerId}`)).toBe(1);
    expect(streamConnectionLimiter.count(`member:${otherId}`)).toBe(1);
    expect(overlayEventBus.getMemberSubscriberCount(runId)).toBe(2);
  });

  it.each([
    ['is rejected', 404, () => leave.mockResolvedValue(false)],
    ['fails', 500, () => leave.mockRejectedValue(new Error('database unavailable'))],
  ])('keeps the channel open when leaving %s', async (_, status, arrange) => {
    arrange();

    const channel = await openChannel(leaverId);

    expect((await requestLeave(leaverId)).status).toBe(status);

    overlayEventBus.notifyPokemon(runId);

    await vi.waitFor(() => expect(channel.events).toEqual(['connected', 'pokemon-changed']));
    expect(channel.ended).toBe(false);
    expect(streamConnectionLimiter.count(`member:${leaverId}`)).toBe(1);
  });
});
