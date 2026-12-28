import { apiUrl } from '../../config/api-url';
import { RunApiError, getRejectedWriteMessage, readErrorCode } from '../api/runs.api';

/** Última vez que el equipo se publicó en OBS; `null` si nunca se publicó. */
export type TeamPublication = { version: number; publishedAt: string } | null;

async function request(path: string, options: RequestInit): Promise<TeamPublication> {
  const response = await fetch(apiUrl(path), {
    ...options,
    credentials: 'include',
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new RunApiError(
      `La API respondió con HTTP ${response.status}`,
      response.status,
      await readErrorCode(response),
    );
  }

  const body = (await response.json()) as { publication?: unknown };
  const publication = body.publication;

  if (publication === null) {
    return null;
  }

  if (
    typeof publication !== 'object' ||
    !('version' in publication) ||
    typeof publication.version !== 'number' ||
    !('publishedAt' in publication) ||
    typeof publication.publishedAt !== 'string'
  ) {
    throw new Error('Invalid publication response');
  }

  return { version: publication.version, publishedAt: publication.publishedAt };
}

export function getTeamPublication(runId: string, signal?: AbortSignal): Promise<TeamPublication> {
  return request(`/api/runs/${encodeURIComponent(runId)}/pokemon/publication`, {
    method: 'GET',
    signal,
  });
}

export function publishTeam(runId: string): Promise<TeamPublication> {
  return request(`/api/runs/${encodeURIComponent(runId)}/pokemon/publish`, { method: 'POST' });
}

export function getPublicationErrorMessage(error: unknown): string {
  const rejected = getRejectedWriteMessage(error);

  if (rejected) {
    return rejected;
  }

  if (error instanceof RunApiError) {
    if (error.status === 401) {
      return 'Tu sesión expiró. Iniciá sesión nuevamente.';
    }

    if (error.status === 404) {
      return 'La partida ya no está disponible.';
    }

    if (error.status === 409) {
      return 'El equipo cambió mientras se publicaba. Intentá nuevamente.';
    }
  }

  return 'No pudimos publicar el equipo. Intentá nuevamente.';
}
