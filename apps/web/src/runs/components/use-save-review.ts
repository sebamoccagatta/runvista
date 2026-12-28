import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { isWriteOutcomeUnknown } from '../api/runs.api';

/**
 * Qué se sabe de un guardado sin confirmar:
 * - `saving`: se salió de la sección con el guardado en curso y todavía no terminó.
 * - `checking`: se están volviendo a pedir los datos.
 * - `failed`: no se pudieron pedir; repetir sigue bloqueado.
 * - `checked`: en pantalla está lo que hay guardado; repetir lo decide la persona.
 */
export type SaveReview = 'saving' | 'checking' | 'failed' | 'checked';

/** Guardados en curso o sin confirmar, por recurso. Lo que una sección sabría si no se desmontara. */
export class UnsettledWrites {
  private readonly running = new Map<string, Set<Promise<void>>>();
  private readonly unknown = new Set<string>();

  track(resource: string, write: Promise<unknown>): void {
    const running = this.running.get(resource) ?? new Set();

    const settled = write
      .then(
        () => undefined,
        (error: unknown) => {
          if (isWriteOutcomeUnknown(error)) {
            this.unknown.add(resource);
          }
        },
      )
      .finally(() => running.delete(settled));

    this.running.set(resource, running.add(settled));
  }

  isRunning(resource: string): boolean {
    return (this.running.get(resource)?.size ?? 0) > 0;
  }

  isUnknown(resource: string): boolean {
    return this.unknown.has(resource);
  }

  async settled(resource: string): Promise<void> {
    await Promise.all(this.running.get(resource) ?? []);
  }

  /** Mantiene el bloqueo, aunque se salga de la sección, hasta que `resolve` lo levante. */
  hold(resource: string): void {
    this.unknown.add(resource);
  }

  resolve(resource: string): void {
    this.unknown.delete(resource);
  }
}

/** Lo provee el contenedor de la partida, que sigue montado al cambiar de sección. */
export const UnsettledWritesContext = createContext<UnsettledWrites | null>(null);

/**
 * Revisión de los guardados de un recurso. `requery` vuelve a pedir los datos afectados y dice si lo
 * logró. Nunca reenvía la operación.
 *
 * Con `resume`, al montar retoma lo que haya quedado pendiente de ese recurso al salir de la sección.
 */
export function useSaveReview(
  resource: string,
  requery: () => Promise<boolean>,
  { resume = true }: { resume?: boolean } = {},
) {
  const shared = useContext(UnsettledWritesContext);
  const [own] = useState(() => new UnsettledWrites());
  const writes = shared ?? own;

  const [review, setReview] = useState<SaveReview | null>(() => {
    if (!resume) {
      return null;
    }

    if (writes.isRunning(resource)) {
      return 'saving';
    }

    return writes.isUnknown(resource) ? 'checking' : null;
  });

  const mountedRef = useRef(false);
  const checkingRef = useRef(false);
  const checkAgainRef = useRef(false);
  const requeryRef = useRef(requery);

  useLayoutEffect(() => {
    requeryRef.current = requery;
  });

  async function check() {
    // Lo que consulte una sección que ya no está no lo ve nadie: queda sin confirmar.
    if (!mountedRef.current) {
      return;
    }

    // Otro guardado terminó sin confirmar después de empezar la consulta: no alcanza con esa.
    if (checkingRef.current) {
      checkAgainRef.current = true;
      return;
    }

    checkingRef.current = true;
    setReview('checking');

    let updated: boolean;

    do {
      checkAgainRef.current = false;
      updated = await requeryRef.current().catch(() => false);
    } while (checkAgainRef.current && mountedRef.current);

    checkingRef.current = false;

    if (!mountedRef.current) {
      return;
    }

    if (updated) {
      writes.resolve(resource);
    }

    setReview(updated ? 'checked' : 'failed');
  }

  async function resumePending() {
    const wasRunning = writes.isRunning(resource);

    await writes.settled(resource);

    if (writes.isUnknown(resource)) {
      return check();
    }

    // Se guardó o se rechazó con certeza: solo faltan los datos posteriores al guardado.
    if (wasRunning && mountedRef.current) {
      writes.hold(resource);

      const updated = await requeryRef.current().catch(() => false);

      if (!mountedRef.current) {
        return;
      }

      if (updated) {
        writes.resolve(resource);
      }

      setReview(updated ? null : 'failed');
    }
  }

  useEffect(() => {
    mountedRef.current = true;

    if (resume) {
      void resumePending();
    }

    return () => {
      mountedRef.current = false;
    };
    // Solo al montar: después, cada guardado se revisa cuando termina.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    review,
    check,
    clear: () => setReview(null),
    /** Registra el guardado, para no perder su resultado si se sale de la sección. */
    track<T>(write: Promise<T>): Promise<T> {
      writes.track(resource, write);

      return write;
    },
    isMounted: () => mountedRef.current,
    blocked: review !== null && review !== 'checked',
  };
}
