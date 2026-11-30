import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildApp } from '../../app.js';

const actorId = '550e8400-e29b-41d4-a716-446655440000';
const runId = '660e8400-e29b-41d4-a716-446655440000';
const userId = '770e8400-e29b-41d4-a716-446655440000';
const invitationId = '880e8400-e29b-41d4-a716-446655440000';
const token = 'a'.repeat(64);
const allowedOrigin = 'http://localhost:5173';

const apps: ReturnType<typeof buildApp>[] = [];

function createTestApp(
  overrides: { authenticated?: boolean; service?: Record<string, unknown> } = {},
) {
  const service = {
    createInvitation: vi.fn().mockResolvedValue({
      status: 'CREATED',
      token,
      invitation: { id: invitationId, expiresAt: new Date('2026-12-06T12:00:00.000Z') },
    }),
    list: vi.fn().mockResolvedValue({
      found: true,
      collaborators: [
        { userId, displayName: 'Colaborador', joinedAt: new Date('2026-11-29T12:00:00.000Z') },
      ],
      invitations: [
        {
          id: invitationId,
          createdAt: new Date('2026-11-29T12:00:00.000Z'),
          expiresAt: new Date('2026-12-06T12:00:00.000Z'),
        },
      ],
    }),
    revokeInvitation: vi.fn().mockResolvedValue(true),
    removeCollaborator: vi.fn().mockResolvedValue(true),
    leave: vi.fn().mockResolvedValue(true),
    preview: vi.fn().mockResolvedValue({ runTitle: 'Mi Nuzlocke', ownerName: 'Dueño' }),
    accept: vi.fn().mockResolvedValue({ status: 'ACCEPTED', runId }),
    ...overrides.service,
  };

  const app = buildApp({
    allowedOrigins: [allowedOrigin],
    runCollaborators: {
      service,
      resolveActorId: () => (overrides.authenticated === false ? null : actorId),
    },
  });

  apps.push(app);

  return { app, service };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

const headers = { origin: allowedOrigin };

describe('authentication', () => {
  it.each([
    ['POST', `/api/runs/${runId}/invitations`],
    ['GET', `/api/runs/${runId}/collaborators`],
    ['DELETE', `/api/runs/${runId}/invitations/${invitationId}`],
    ['DELETE', `/api/runs/${runId}/collaborators/${userId}`],
    ['POST', `/api/runs/${runId}/leave`],
    ['GET', `/api/invitations/${token}`],
    ['POST', `/api/invitations/${token}/accept`],
  ] as const)('requires a session for %s %s', async (method, url) => {
    const { app, service } = createTestApp({ authenticated: false });

    const response = await app.inject({ method, url, headers });

    expect(response.statusCode).toBe(401);

    for (const operation of Object.values(service)) {
      expect(operation).not.toHaveBeenCalled();
    }
  });
});

describe('creating an invitation', () => {
  it('returns the link token once, with its expiry', async () => {
    const { app, service } = createTestApp();

    const response = await app.inject({
      method: 'POST',
      url: `/api/runs/${runId}/invitations`,
      headers,
    });

    expect(response.statusCode).toBe(201);
    expect(service.createInvitation).toHaveBeenCalledWith(actorId, runId);
    expect(response.json()).toEqual({
      invitationId,
      token,
      expiresAt: '2026-12-06T12:00:00.000Z',
    });
  });

  it.each([
    ['RUN_NOT_FOUND', 404],
    ['RUN_FULL', 409],
    ['TOO_MANY_INVITATIONS', 409],
  ])('maps %s to HTTP %i', async (status, code) => {
    const { app } = createTestApp({
      service: { createInvitation: vi.fn().mockResolvedValue({ status }) },
    });

    const response = await app.inject({
      method: 'POST',
      url: `/api/runs/${runId}/invitations`,
      headers,
    });

    expect(response.statusCode).toBe(code);
    expect(response.json()).toEqual({ error: status });
  });

  it('rejects a write from an origin that is not allowed', async () => {
    const { app, service } = createTestApp();

    const response = await app.inject({
      method: 'POST',
      url: `/api/runs/${runId}/invitations`,
      headers: { origin: 'https://evil.example' },
    });

    expect(response.statusCode).toBe(403);
    expect(service.createInvitation).not.toHaveBeenCalled();
  });

  it('rejects a run id that is not a UUID', async () => {
    const { app, service } = createTestApp();

    const response = await app.inject({
      method: 'POST',
      url: '/api/runs/not-a-uuid/invitations',
      headers,
    });

    expect(response.statusCode).toBe(400);
    expect(service.createInvitation).not.toHaveBeenCalled();
  });
});

describe('listing collaborators', () => {
  it('returns collaborators and pending invitations without any link', async () => {
    const { app } = createTestApp();

    const response = await app.inject({ method: 'GET', url: `/api/runs/${runId}/collaborators` });

    expect(response.statusCode).toBe(200);
    expect(response.json().collaborators[0]).toMatchObject({ userId, displayName: 'Colaborador' });
    expect(response.json().invitations[0]).toMatchObject({ id: invitationId });
    expect(response.body).not.toContain(token);
    expect(JSON.stringify(response.json().invitations)).not.toContain('token');
  });

  it('returns 404 when the actor is not the owner', async () => {
    const { app } = createTestApp({
      service: { list: vi.fn().mockResolvedValue({ found: false }) },
    });

    const response = await app.inject({ method: 'GET', url: `/api/runs/${runId}/collaborators` });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'RUN_NOT_FOUND' });
  });
});

describe('revoking and removing', () => {
  it('revokes a pending invitation', async () => {
    const { app, service } = createTestApp();

    const response = await app.inject({
      method: 'DELETE',
      url: `/api/runs/${runId}/invitations/${invitationId}`,
      headers,
    });

    expect(response.statusCode).toBe(204);
    expect(service.revokeInvitation).toHaveBeenCalledWith(actorId, runId, invitationId);
  });

  it('answers 404 when there is nothing to revoke', async () => {
    const { app } = createTestApp({
      service: { revokeInvitation: vi.fn().mockResolvedValue(false) },
    });

    const response = await app.inject({
      method: 'DELETE',
      url: `/api/runs/${runId}/invitations/${invitationId}`,
      headers,
    });

    expect(response.statusCode).toBe(404);
  });

  it('removes a collaborator from the run', async () => {
    const { app, service } = createTestApp();

    const response = await app.inject({
      method: 'DELETE',
      url: `/api/runs/${runId}/collaborators/${userId}`,
      headers,
    });

    expect(response.statusCode).toBe(204);
    expect(service.removeCollaborator).toHaveBeenCalledWith(actorId, runId, userId);
  });

  it('answers 404 when the collaborator is not in the run', async () => {
    const { app } = createTestApp({
      service: { removeCollaborator: vi.fn().mockResolvedValue(false) },
    });

    const response = await app.inject({
      method: 'DELETE',
      url: `/api/runs/${runId}/collaborators/${userId}`,
      headers,
    });

    expect(response.statusCode).toBe(404);
  });

  it('lets a collaborator leave', async () => {
    const { app, service } = createTestApp();

    const response = await app.inject({
      method: 'POST',
      url: `/api/runs/${runId}/leave`,
      headers,
    });

    expect(response.statusCode).toBe(204);
    expect(service.leave).toHaveBeenCalledWith(actorId, runId);
  });

  it('answers 404 when someone who is not a collaborator tries to leave', async () => {
    const { app } = createTestApp({ service: { leave: vi.fn().mockResolvedValue(false) } });

    const response = await app.inject({
      method: 'POST',
      url: `/api/runs/${runId}/leave`,
      headers,
    });

    expect(response.statusCode).toBe(404);
  });
});

describe('opening an invitation', () => {
  it('shows what the invitation opens without spending it', async () => {
    const { app, service } = createTestApp();

    const response = await app.inject({ method: 'GET', url: `/api/invitations/${token}` });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ runTitle: 'Mi Nuzlocke', ownerName: 'Dueño' });
    expect(service.accept).not.toHaveBeenCalled();
  });

  it('answers the same for an invalid, expired or used link', async () => {
    const { app } = createTestApp({ service: { preview: vi.fn().mockResolvedValue(null) } });

    const response = await app.inject({ method: 'GET', url: '/api/invitations/cualquier-cosa' });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'INVITATION_INVALID' });
  });

  it('accepts a valid invitation and returns the run to open', async () => {
    const { app, service } = createTestApp();

    const response = await app.inject({
      method: 'POST',
      url: `/api/invitations/${token}/accept`,
      headers,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ runId });
    expect(service.accept).toHaveBeenCalledWith(actorId, token);
  });

  it.each([
    ['INVALID', 404, 'INVITATION_INVALID'],
    ['ALREADY_MEMBER', 409, 'ALREADY_MEMBER'],
    ['RUN_FULL', 409, 'RUN_FULL'],
  ])('maps %s to HTTP %i', async (status, code, error) => {
    const { app } = createTestApp({ service: { accept: vi.fn().mockResolvedValue({ status }) } });

    const response = await app.inject({
      method: 'POST',
      url: `/api/invitations/${token}/accept`,
      headers,
    });

    expect(response.statusCode).toBe(code);
    expect(response.json()).toEqual({ error });
  });

  it('checks the origin when accepting, even though the route is not under /api/runs', async () => {
    const { app, service } = createTestApp();

    const withoutOrigin = await app.inject({
      method: 'POST',
      url: `/api/invitations/${token}/accept`,
    });
    const foreignOrigin = await app.inject({
      method: 'POST',
      url: `/api/invitations/${token}/accept`,
      headers: { origin: 'https://evil.example' },
    });

    expect(withoutOrigin.statusCode).toBe(403);
    expect(foreignOrigin.statusCode).toBe(403);
    expect(service.accept).not.toHaveBeenCalled();
  });
});

describe('responses', () => {
  it('are never cached, because they can carry a one-time link', async () => {
    const { app } = createTestApp();

    const created = await app.inject({
      method: 'POST',
      url: `/api/runs/${runId}/invitations`,
      headers,
    });
    const listed = await app.inject({ method: 'GET', url: `/api/runs/${runId}/collaborators` });

    expect(created.headers['cache-control']).toBe('no-store');
    expect(listed.headers['cache-control']).toBe('no-store');
  });
});
