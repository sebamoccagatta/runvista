import { apiUrl } from '../../config/api-url';
import {
  RUN_STATUSES,
  type CreateRunInput,
  type Run,
  type RunStatus,
  type UpdateRunInput,
} from '../types';

export class RunApiError extends Error {
  readonly status: number;
  /** Código de error de la API (por ejemplo `QUOTA_EXCEEDED`), si la respuesta lo trae. */
  readonly code: string | null | undefined;

  constructor(message: string, status: number, code?: string | null) {
    super(message);
    this.name = 'RunApiError';
    this.status = status;
    this.code = code;
  }
}

/** Lee el código de error de una respuesta fallida. Nunca lanza: sin cuerpo, devuelve undefined. */
export async function readErrorCode(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();

    if (typeof body === 'object' && body !== null && 'error' in body) {
      return typeof body.error === 'string' ? body.error : undefined;
    }
  } catch {
    // Sin cuerpo JSON, el estado HTTP alcanza.
  }

  return undefined;
}

export const RATE_LIMITED_MESSAGE =
  'Hiciste demasiadas solicitudes seguidas. Esperá un momento e intentá nuevamente.';

function isRunStatus(value: unknown): value is RunStatus {
  return RUN_STATUSES.some((status) => status === value);
}

export function isRun(value: unknown): value is Run {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const data = value as Record<string, unknown>;

  return (
    typeof data.id === 'string' &&
    typeof data.title === 'string' &&
    (typeof data.description === 'string' || data.description === null) &&
    isRunStatus(data.status) &&
    typeof data.createdAt === 'string' &&
    typeof data.updatedAt === 'string' &&
    (data.ownerId === undefined || typeof data.ownerId === 'string') &&
    (data.role === undefined || data.role === 'OWNER' || data.role === 'COLLABORATOR')
  );
}

async function request(path: string, options: RequestInit = {}): Promise<unknown> {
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

  if (response.status === 204) {
    return undefined;
  }

  return response.json();
}

export async function listRuns(signal?: AbortSignal): Promise<Run[]> {
  const data = await request('/api/runs', {
    method: 'GET',
    signal,
  });

  if (!Array.isArray(data) || !data.every(isRun)) {
    throw new Error('Invalid runs response');
  }

  return data;
}

export async function getRun(id: string, signal?: AbortSignal): Promise<Run> {
  const data = await request(`/api/runs/${encodeURIComponent(id)}`, {
    method: 'GET',
    signal,
  });

  if (!isRun(data)) {
    throw new Error('Invalid run response');
  }

  return data;
}

export async function createRun(input: CreateRunInput): Promise<Run> {
  const data = await request('/api/runs', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });

  if (!isRun(data)) {
    throw new Error('Invalid create run response');
  }

  return data;
}

export async function updateRun(id: string, input: UpdateRunInput): Promise<Run> {
  const data = await request(`/api/runs/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });

  if (!isRun(data)) {
    throw new Error('Invalid update run response');
  }

  return data;
}

export async function deleteRun(id: string): Promise<void> {
  await request(`/api/runs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/**
 * `WRITE_OUTCOME_UNKNOWN`: la API no sabe si la escritura se guardó. Nunca se debe asumir que falló
 * ni repetir la operación sin antes volver a consultar la biblioteca.
 */
export function isWriteOutcomeUnknown(error: unknown): boolean {
  return error instanceof RunApiError && error.code === 'WRITE_OUTCOME_UNKNOWN';
}

/** Mensaje de los rechazos que garantizan que no se guardó nada; `null` para cualquier otro error. */
export function getRejectedWriteMessage(error: unknown): string | null {
  if (error instanceof RunApiError) {
    if (error.code === 'DATABASE_BUSY') {
      return 'La base de datos está ocupada y no se guardó nada. Esperá un momento e intentá nuevamente.';
    }

    if (error.code === 'WRITES_PAUSED') {
      return 'Los cambios están pausados temporalmente y no se guardó nada. Intentá más tarde.';
    }
  }

  return null;
}

export function getRunErrorMessage(
  error: unknown,
  action: 'load' | 'create' | 'update' | 'delete',
): string {
  if (error instanceof RunApiError) {
    if (error.code === 'WRITE_OUTCOME_UNKNOWN') {
      return 'No pudimos confirmar si el cambio se guardó. Revisá tu biblioteca antes de volver a intentarlo.';
    }

    const rejected = getRejectedWriteMessage(error);

    if (rejected) {
      return rejected;
    }

    if (error.status === 401) {
      return 'Tu sesión expiró. Iniciá sesión nuevamente.';
    }

    if (error.status === 400) {
      return 'Revisá los datos de la partida.';
    }

    if (error.status === 404) {
      return 'La partida ya no existe o no está disponible.';
    }

    if (error.status === 409 && error.code === 'QUOTA_EXCEEDED') {
      return 'Llegaste al máximo de partidas. Eliminá alguna para crear otra.';
    }

    if (error.status === 429) {
      return RATE_LIMITED_MESSAGE;
    }
  }

  const messages = {
    load: 'No pudimos cargar tus partidas.',
    create: 'No pudimos crear la partida.',
    update: 'No pudimos guardar los cambios.',
    delete: 'No pudimos eliminar la partida.',
  };

  return `${messages[action]} Intentá nuevamente.`;
}
