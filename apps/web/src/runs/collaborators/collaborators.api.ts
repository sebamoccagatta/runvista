import { apiUrl } from '../../config/api-url';
import { RunApiError } from '../api/runs.api';

export interface Collaborator {
  userId: string;
  displayName: string;
  joinedAt: string;
}

export interface PendingInvitation {
  id: string;
  createdAt: string;
  expiresAt: string;
}

export interface CollaboratorsState {
  collaborators: Collaborator[];
  invitations: PendingInvitation[];
}

/** El enlace completo solo existe en la respuesta de crear la invitación. */
export interface CreatedInvitation {
  invitationId: string;
  token: string;
  expiresAt: string;
}

export interface InvitationPreview {
  runTitle: string;
  ownerName: string;
}

/** Error de la API con el código que explica el motivo, por ejemplo `ALREADY_MEMBER`. */
export class CollaboratorApiError extends RunApiError {
  constructor(message: string, status: number, code: string | null) {
    super(message, status, code);
    this.name = 'CollaboratorApiError';
  }
}

const TOKEN_PATTERN = /^[a-f0-9]{64}$/;

export function isInvitationToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

/** Dirección que se comparte con la persona invitada. */
export function buildInvitationUrl(token: string, origin: string): string {
  return `${origin}/invite/${token}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readErrorCode(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json();

    return isRecord(body) && typeof body.error === 'string' ? body.error : null;
  } catch {
    return null;
  }
}

async function request(path: string, options: RequestInit = {}): Promise<unknown> {
  const response = await fetch(apiUrl(path), {
    ...options,
    credentials: 'include',
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new CollaboratorApiError(
      `La API respondió con HTTP ${response.status}`,
      response.status,
      await readErrorCode(response),
    );
  }

  if (response.status === 204) {
    return undefined;
  }

  return response.json();
}

function isCollaborator(value: unknown): value is Collaborator {
  return (
    isRecord(value) &&
    typeof value.userId === 'string' &&
    typeof value.displayName === 'string' &&
    typeof value.joinedAt === 'string'
  );
}

function isPendingInvitation(value: unknown): value is PendingInvitation {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.createdAt === 'string' &&
    typeof value.expiresAt === 'string'
  );
}

export async function listCollaborators(
  runId: string,
  signal?: AbortSignal,
): Promise<CollaboratorsState> {
  const data = await request(`/api/runs/${encodeURIComponent(runId)}/collaborators`, {
    method: 'GET',
    signal,
  });

  if (
    !isRecord(data) ||
    !Array.isArray(data.collaborators) ||
    !data.collaborators.every(isCollaborator) ||
    !Array.isArray(data.invitations) ||
    !data.invitations.every(isPendingInvitation)
  ) {
    throw new Error('Invalid collaborators response');
  }

  return { collaborators: data.collaborators, invitations: data.invitations };
}

export async function createInvitation(runId: string): Promise<CreatedInvitation> {
  const data = await request(`/api/runs/${encodeURIComponent(runId)}/invitations`, {
    method: 'POST',
  });

  if (
    !isRecord(data) ||
    typeof data.invitationId !== 'string' ||
    typeof data.token !== 'string' ||
    !isInvitationToken(data.token) ||
    typeof data.expiresAt !== 'string'
  ) {
    throw new Error('Invalid invitation response');
  }

  return { invitationId: data.invitationId, token: data.token, expiresAt: data.expiresAt };
}

export async function revokeInvitation(runId: string, invitationId: string): Promise<void> {
  await request(
    `/api/runs/${encodeURIComponent(runId)}/invitations/${encodeURIComponent(invitationId)}`,
    { method: 'DELETE' },
  );
}

export async function removeCollaborator(runId: string, userId: string): Promise<void> {
  await request(
    `/api/runs/${encodeURIComponent(runId)}/collaborators/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );
}

export async function leaveRun(runId: string): Promise<void> {
  await request(`/api/runs/${encodeURIComponent(runId)}/leave`, { method: 'POST' });
}

export async function previewInvitation(
  token: string,
  signal?: AbortSignal,
): Promise<InvitationPreview> {
  const data = await request(`/api/invitations/${encodeURIComponent(token)}`, {
    method: 'GET',
    signal,
  });

  if (!isRecord(data) || typeof data.runTitle !== 'string' || typeof data.ownerName !== 'string') {
    throw new Error('Invalid invitation preview response');
  }

  return { runTitle: data.runTitle, ownerName: data.ownerName };
}

export async function acceptInvitation(token: string): Promise<{ runId: string }> {
  const data = await request(`/api/invitations/${encodeURIComponent(token)}/accept`, {
    method: 'POST',
  });

  if (!isRecord(data) || typeof data.runId !== 'string') {
    throw new Error('Invalid accept invitation response');
  }

  return { runId: data.runId };
}
