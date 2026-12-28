import { RunApiError, getRejectedWriteMessage } from '../api/runs.api';
import { requestRead, requestWrite, requestWriteWithoutBody } from '../api/transport';

const TOKEN_PATTERN = /^[a-f0-9]{64}$/;

export interface ObsAccessStatus {
  token: string | null;
  hasLegacyAccess: boolean;
}

function accessPath(runId: string, overlayId: string): string {
  return (
    `/api/runs/${encodeURIComponent(runId)}` +
    `/overlays/${encodeURIComponent(overlayId)}/obs-access`
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_PATTERN.test(value);
}

export async function getObsAccess(runId: string, overlayId: string): Promise<ObsAccessStatus> {
  const data = await requestRead(accessPath(runId, overlayId));

  if (!isRecord(data)) {
    throw new Error('Invalid OBS access response');
  }

  const rawToken = data.token;
  const rawLegacyAccess = data.hasLegacyAccess;

  let token: string | null;

  if (rawToken === null) {
    token = null;
  } else if (isValidToken(rawToken)) {
    token = rawToken;
  } else {
    throw new Error('Invalid OBS token response');
  }

  if (typeof rawLegacyAccess !== 'boolean') {
    throw new Error('Invalid OBS access response');
  }

  return {
    token,
    hasLegacyAccess: rawLegacyAccess,
  };
}

function isGeneratedAccess(value: unknown): value is { token: string } {
  return isRecord(value) && isValidToken(value.token);
}

export async function generateObsAccess(runId: string, overlayId: string): Promise<string> {
  const { token } = await requestWrite(
    accessPath(runId, overlayId),
    { method: 'POST' },
    isGeneratedAccess,
  );

  return token;
}

export function revokeObsAccess(runId: string, overlayId: string): Promise<void> {
  return requestWriteWithoutBody(accessPath(runId, overlayId), { method: 'DELETE' });
}

export function getObsAccessErrorMessage(error: unknown): string {
  const rejected = getRejectedWriteMessage(error);

  if (rejected) {
    return rejected;
  }

  if (error instanceof RunApiError) {
    if (error.status === 401) {
      return 'Tu sesión expiró. Iniciá sesión nuevamente.';
    }

    if (error.status === 403) {
      return 'No tenés permiso para realizar esta operación.';
    }

    if (error.status === 404) {
      return 'El overlay ya no está disponible.';
    }
  }

  return 'No pudimos completar la operación. Intentá nuevamente.';
}
