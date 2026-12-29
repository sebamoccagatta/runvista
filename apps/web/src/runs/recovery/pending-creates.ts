import { useSyncExternalStore } from 'react';

/**
 * Altas enviadas cuyo resultado todavía no se conoce (ADR 0012).
 *
 * Se anotan antes de enviar, para que una recarga no pierda el id con el que se pueden reconocer.
 * Solo se guardan ids: nunca lo escrito en el formulario, credenciales, invitaciones ni enlaces.
 */
interface PendingCreate {
  kind: 'run' | 'pokemon';
  /** El de la entidad que se quiso crear. */
  id: string;
  /** La partida del Pokémon; `null` si el alta es de una partida. */
  runId: string | null;
  /** `null` si se envió antes de saber quién es: vive en memoria hasta que se sepa. */
  userId: string | null;
}

export interface PendingScope {
  kind: PendingCreate['kind'];
  runId: string | null;
}

export const RUN_SCOPE: PendingScope = { kind: 'run', runId: null };

const STORAGE_KEY = 'runvista.pendingCreates.v1';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const listeners = new Set<() => void>();

/** Lo que no se puede guardar: sin usuario confirmado o sin almacenamiento disponible. */
let memory: PendingCreate[] = [];
let sessionUserId: string | null = null;

const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

function isStoredCreate(value: unknown): value is PendingCreate {
  if (typeof value !== 'object' || value === null || Object.keys(value).length !== 4) {
    return false;
  }

  const { kind, id, runId, userId } = value as Record<string, unknown>;

  return (
    isUuid(id) &&
    isUuid(userId) &&
    ((kind === 'run' && runId === null) || (kind === 'pokemon' && isUuid(runId)))
  );
}

function readStored(): PendingCreate[] {
  try {
    const data: unknown = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? '[]');

    return Array.isArray(data) ? data.filter(isStoredCreate) : [];
  } catch {
    return [];
  }
}

function readAll(): PendingCreate[] {
  return [
    ...readStored().filter((stored) => !memory.some((item) => item.id === stored.id)),
    ...memory,
  ];
}

function replaceAll(records: PendingCreate[]): void {
  const storable = records.filter((record) => record.userId !== null);

  memory = records.filter((record) => record.userId === null);

  try {
    // Primero se borra: si después no se puede guardar, no queda una versión anterior.
    window.sessionStorage.removeItem(STORAGE_KEY);

    if (storable.length > 0) {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(storable));
    }
  } catch {
    memory = records;
  }

  for (const listener of listeners) listener();
}

/** El id de la última alta sin confirmar, solo si es de quien tiene la sesión. */
export function findPendingCreate({ kind, runId }: PendingScope): string | null {
  const record = readAll().findLast(
    (item) =>
      item.kind === kind &&
      item.runId === runId &&
      (item.userId === null || item.userId === sessionUserId),
  );

  return record?.id ?? null;
}

/** Hay que llamarla antes de enviar: si la página se recarga después, el id ya está anotado. */
export function rememberPendingCreate({ kind, runId }: PendingScope, id: string): void {
  replaceAll([
    ...readAll().filter((item) => item.id !== id),
    { kind, id, runId, userId: sessionUserId },
  ]);
}

export function forgetPendingCreate(id: string): void {
  replaceAll(readAll().filter((item) => item.id !== id));
}

export function usePendingCreate(scope: PendingScope): string | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    () => findPendingCreate(scope),
    () => null,
  );
}

/** La API confirmó quién es. Lo que haya de otra persona se borra sin mostrarlo. */
export function confirmSessionUser(userId: string): void {
  sessionUserId = userId;

  replaceAll(
    readAll()
      .map((item) => ({ ...item, userId: item.userId ?? userId }))
      .filter((item) => item.userId === userId),
  );
}

/** No hay sesión o no se pudo comprobar: las altas se conservan, pero no se ofrecen. */
export function loseSessionUser(): void {
  sessionUserId = null;

  for (const listener of listeners) listener();
}

/** Se cerró la sesión a propósito y la API lo confirmó: no queda nada para quien siga. */
export function closeSession(): void {
  sessionUserId = null;
  replaceAll([]);
}
