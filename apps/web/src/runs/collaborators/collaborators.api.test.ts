import { afterEach, describe, expect, it, vi } from 'vitest';

import { RunApiError } from '../api/runs.api';
import {
  acceptInvitation,
  buildInvitationUrl,
  createInvitation,
  isInvitationToken,
  leaveRun,
  listCollaborators,
  previewInvitation,
  removeCollaborator,
  revokeInvitation,
} from './collaborators.api';

const runId = '660e8400-e29b-41d4-a716-446655440000';
const userId = '770e8400-e29b-41d4-a716-446655440000';
const invitationId = '880e8400-e29b-41d4-a716-446655440000';
const token = 'a'.repeat(64);

const fetchMock = vi.fn();

vi.stubGlobal('fetch', fetchMock);

afterEach(() => {
  fetchMock.mockReset();
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('invitation links', () => {
  it('builds the link a person opens from the token', () => {
    expect(buildInvitationUrl(token, 'https://runvista.example')).toBe(
      `https://runvista.example/invite/${token}`,
    );
  });

  it('recognizes only the exact token format', () => {
    expect(isInvitationToken(token)).toBe(true);
    expect(isInvitationToken('abc')).toBe(false);
    expect(isInvitationToken(`${'a'.repeat(63)}Z`)).toBe(false);
    expect(isInvitationToken('')).toBe(false);
  });
});

describe('listCollaborators', () => {
  it('returns collaborators and pending invitations', async () => {
    fetchMock.mockResolvedValue(
      json({
        collaborators: [{ userId, displayName: 'Ana', joinedAt: '2026-11-29T12:00:00.000Z' }],
        invitations: [
          {
            id: invitationId,
            createdAt: '2026-11-29T12:00:00.000Z',
            expiresAt: '2026-12-06T12:00:00.000Z',
          },
        ],
      }),
    );

    const result = await listCollaborators(runId);

    expect(result.collaborators[0]?.displayName).toBe('Ana');
    expect(result.invitations[0]?.id).toBe(invitationId);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/runs/${runId}/collaborators`,
      expect.objectContaining({ method: 'GET', credentials: 'include', cache: 'no-store' }),
    );
  });

  it('rejects a response with the wrong shape', async () => {
    fetchMock.mockResolvedValue(json({ collaborators: [{ userId }], invitations: [] }));

    await expect(listCollaborators(runId)).rejects.toThrow('Invalid collaborators response');
  });
});

describe('createInvitation', () => {
  it('returns the one-time token', async () => {
    fetchMock.mockResolvedValue(
      json({ invitationId, token, expiresAt: '2026-12-06T12:00:00.000Z' }, 201),
    );

    expect(await createInvitation(runId)).toEqual({
      invitationId,
      token,
      expiresAt: '2026-12-06T12:00:00.000Z',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/runs/${runId}/invitations`,
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('does not accept a token that is not in the expected format', async () => {
    fetchMock.mockResolvedValue(
      json({ invitationId, token: 'short', expiresAt: '2026-12-06T12:00:00.000Z' }, 201),
    );

    await expect(createInvitation(runId)).rejects.toMatchObject({
      code: 'WRITE_OUTCOME_UNKNOWN',
    });
  });

  it('keeps the reason the API gave', async () => {
    fetchMock.mockResolvedValue(json({ error: 'RUN_FULL' }, 409));

    await expect(createInvitation(runId)).rejects.toMatchObject({
      name: 'RunApiError',
      status: 409,
      code: 'RUN_FULL',
    });
  });

  it('copes with an error body that is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('boom', { status: 500 }));

    const error = await createInvitation(runId).catch((cause: unknown) => cause);

    expect(error).toBeInstanceOf(RunApiError);
    expect((error as RunApiError).code).toBe('WRITE_OUTCOME_UNKNOWN');
    expect((error as RunApiError).status).toBe(500);
  });
});

describe('revoking, removing and leaving', () => {
  it('revokes an invitation', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await revokeInvitation(runId, invitationId);

    expect(fetchMock).toHaveBeenCalledWith(
      `/api/runs/${runId}/invitations/${invitationId}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('removes a collaborator', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await removeCollaborator(runId, userId);

    expect(fetchMock).toHaveBeenCalledWith(
      `/api/runs/${runId}/collaborators/${userId}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('leaves a run', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await leaveRun(runId);

    expect(fetchMock).toHaveBeenCalledWith(
      `/api/runs/${runId}/leave`,
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('fails when the API refuses', async () => {
    fetchMock.mockResolvedValue(json({ error: 'RUN_NOT_FOUND' }, 404));

    await expect(leaveRun(runId)).rejects.toMatchObject({ status: 404 });
  });
});

describe('opening an invitation', () => {
  it('previews what the invitation opens', async () => {
    fetchMock.mockResolvedValue(json({ runTitle: 'Mi Nuzlocke', ownerName: 'Dueño' }));

    expect(await previewInvitation(token)).toEqual({ runTitle: 'Mi Nuzlocke', ownerName: 'Dueño' });
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/invitations/${token}`,
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('rejects a preview with the wrong shape', async () => {
    fetchMock.mockResolvedValue(json({ runTitle: 'Solo título' }));

    await expect(previewInvitation(token)).rejects.toThrow('Invalid invitation preview response');
  });

  it('accepts an invitation and returns the run to open', async () => {
    fetchMock.mockResolvedValue(json({ runId }));

    expect(await acceptInvitation(token)).toEqual({ runId });
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/invitations/${token}/accept`,
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('keeps the reason when accepting fails', async () => {
    fetchMock.mockResolvedValue(json({ error: 'ALREADY_MEMBER' }, 409));

    await expect(acceptInvitation(token)).rejects.toMatchObject({
      status: 409,
      code: 'ALREADY_MEMBER',
    });
  });
});
