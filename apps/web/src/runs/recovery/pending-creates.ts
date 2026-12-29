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
  /** Quién la envió. Sin una sesión confirmada no se envía ninguna. */
  userId: string;
}

export interface PendingScope {
  kind: PendingCreate['kind'];
  runId: string | null;
}

export const RUN_SCOPE: PendingScope = { kind: 'run', runId: null };

const STORAGE_KEY = 'runvista.pendingCreates.v1';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const listeners = new Set<() => void>();

/** Solo se usa si el almacenamiento no está disponible. */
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
  memory = [];

  try {
    // Primero se borra: si después no se puede guardar, no queda una versión anterior.
    window.sessionStorage.removeItem(STORAGE_KEY);

    if (records.length > 0) {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    }
  } catch {
    memory = records;
  }

  for (const listener of listeners) listener();
}

/** El id de la última alta sin confirmar, solo si es de quien tiene la sesión. */
export function findPendingCreate({ kind, runId }: PendingScope): string | null {
  const record = readAll().findLast(
    (item) => item.kind === kind && item.runId === runId && item.userId === sessionUserId,
  );

  return record?.id ?? null;
}

/**
 * Hay que llamarla antes de enviar: si la página se recarga después, el id ya está anotado.
 * Falla si no se sabe quién es: podría haber otra pendiente sin reconocer, y no habría a quién
 * atribuirle esta.
 */
export function rememberPendingCreate({ kind, runId }: PendingScope, id: string): void {
  if (sessionUserId === null) {
    throw new Error('The session is not confirmed');
  }

  replaceAll([
    ...readAll().filter((item) => item.id !== id),
    { kind, id, runId, userId: sessionUserId },
  ]);
}

export function forgetPendingCreate(id: string): void {
  replaceAll(readAll().filter((item) => item.id !== id));
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

export function usePendingCreate(scope: PendingScope): string | null {
  return useSyncExternalStore(
    subscribe,
    () => findPendingCreate(scope),
    () => null,
  );
}

/** Hasta que la API confirme quién es no se empieza un alta: puede haber una anterior pendiente. */
export function useSessionConfirmed(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => sessionUserId !== null,
    () => false,
  );
}

/** La API confirmó quién es. Lo que haya de otra persona se borra sin mostrarlo. */
export function confirmSessionUser(userId: string): void {
  sessionUserId = userId;

  replaceAll(readAll().filter((item) => item.userId === userId));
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
