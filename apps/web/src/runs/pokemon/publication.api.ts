import { RunApiError, getRejectedWriteMessage } from '../api/runs.api';
import { requestRead, requestWrite } from '../api/transport';

/** Última vez que el equipo se publicó en OBS; `null` si nunca se publicó. */
export type TeamPublication = { version: number; publishedAt: string } | null;

function isPublicationResponse(value: unknown): value is { publication: TeamPublication } {
  if (typeof value !== 'object' || value === null || !('publication' in value)) {
    return false;
  }

  const { publication } = value;

  return (
    publication === null ||
    (typeof publication === 'object' &&
      'version' in publication &&
      typeof publication.version === 'number' &&
      'publishedAt' in publication &&
      typeof publication.publishedAt === 'string')
  );
}

export async function getTeamPublication(
  runId: string,
  signal?: AbortSignal,
): Promise<TeamPublication> {
  const payload = await requestRead(
    `/api/runs/${encodeURIComponent(runId)}/pokemon/publication`,
    signal,
  );

  if (!isPublicationResponse(payload)) {
    throw new Error('Invalid publication response');
  }

  return payload.publication;
}

export async function publishTeam(runId: string): Promise<TeamPublication> {
  const { publication } = await requestWrite(
    `/api/runs/${encodeURIComponent(runId)}/pokemon/publish`,
    { method: 'POST' },
    isPublicationResponse,
  );

  return publication;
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
