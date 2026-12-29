import {
  RUN_STATUSES,
  type CreateRunInput,
  type Run,
  type RunStatus,
  type UpdateRunInput,
} from '../types';
import {
  RunApiError,
  requestCreate,
  requestRead,
  requestWrite,
  requestWriteWithoutBody,
} from './transport';

export { RunApiError, isWriteOutcomeUnknown, readErrorCode } from './transport';

export const RATE_LIMITED_MESSAGE =
  'Hiciste demasiadas solicitudes seguidas. Esperá un momento e intentá nuevamente.';

/** El próximo intento usa otro id: alcanza con volver a enviar. */
export const ID_CONFLICT_MESSAGE = 'No se guardó nada. Volvé a enviarlo.';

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

const runPath = (id: string) => `/api/runs/${encodeURIComponent(id)}`;

export async function listRuns(signal?: AbortSignal): Promise<Run[]> {
  const data = await requestRead('/api/runs', signal);

  if (!Array.isArray(data) || !data.every(isRun)) {
    throw new Error('Invalid runs response');
  }

  return data;
}

export async function getRun(id: string, signal?: AbortSignal): Promise<Run> {
  const data = await requestRead(runPath(id), signal);

  if (!isRun(data)) {
    throw new Error('Invalid run response');
  }

  return data;
}

export async function createRun(input: CreateRunInput): Promise<{ created: boolean; run: Run }> {
  const { created, data } = await requestCreate(
    '/api/runs',
    input,
    (value): value is Run => isRun(value) && value.id === input.id,
  );

  return { created, run: data };
}

export function updateRun(id: string, input: UpdateRunInput): Promise<Run> {
  return requestWrite(runPath(id), { method: 'PATCH', body: input }, isRun);
}

export function deleteRun(id: string): Promise<void> {
  return requestWriteWithoutBody(runPath(id), { method: 'DELETE' });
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

    if (error.code === 'ID_CONFLICT') {
      return ID_CONFLICT_MESSAGE;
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
