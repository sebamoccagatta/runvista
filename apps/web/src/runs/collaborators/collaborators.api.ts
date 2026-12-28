import { requestRead, requestWrite, requestWriteWithoutBody } from '../api/transport';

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

function isCreatedInvitation(value: unknown): value is CreatedInvitation {
  return (
    isRecord(value) &&
    typeof value.invitationId === 'string' &&
    typeof value.token === 'string' &&
    isInvitationToken(value.token) &&
    typeof value.expiresAt === 'string'
  );
}

function isAcceptedInvitation(value: unknown): value is { runId: string } {
  return isRecord(value) && typeof value.runId === 'string';
}

const runPath = (runId: string) => `/api/runs/${encodeURIComponent(runId)}`;
const invitationPath = (token: string) => `/api/invitations/${encodeURIComponent(token)}`;

export async function listCollaborators(
  runId: string,
  signal?: AbortSignal,
): Promise<CollaboratorsState> {
  const data = await requestRead(`${runPath(runId)}/collaborators`, signal);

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
  const { invitationId, token, expiresAt } = await requestWrite(
    `${runPath(runId)}/invitations`,
    { method: 'POST' },
    isCreatedInvitation,
  );

  return { invitationId, token, expiresAt };
}

export function revokeInvitation(runId: string, invitationId: string): Promise<void> {
  return requestWriteWithoutBody(
    `${runPath(runId)}/invitations/${encodeURIComponent(invitationId)}`,
    { method: 'DELETE' },
  );
}

export function removeCollaborator(runId: string, userId: string): Promise<void> {
  return requestWriteWithoutBody(`${runPath(runId)}/collaborators/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export function leaveRun(runId: string): Promise<void> {
  return requestWriteWithoutBody(`${runPath(runId)}/leave`, { method: 'POST' });
}

export async function previewInvitation(
  token: string,
  signal?: AbortSignal,
): Promise<InvitationPreview> {
  const data = await requestRead(invitationPath(token), signal);

  if (!isRecord(data) || typeof data.runTitle !== 'string' || typeof data.ownerName !== 'string') {
    throw new Error('Invalid invitation preview response');
  }

  return { runTitle: data.runTitle, ownerName: data.ownerName };
}

export async function acceptInvitation(token: string): Promise<{ runId: string }> {
  const { runId } = await requestWrite(
    `${invitationPath(token)}/accept`,
    { method: 'POST' },
    isAcceptedInvitation,
  );

  return { runId };
}
