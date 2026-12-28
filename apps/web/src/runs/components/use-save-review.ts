import { useRef, useState } from 'react';

/**
 * Qué se sabe de un guardado con resultado desconocido (`WRITE_OUTCOME_UNKNOWN`):
 * - `checking`: se están volviendo a pedir los datos.
 * - `failed`: no se pudieron pedir; repetir sigue bloqueado.
 * - `checked`: en pantalla está lo que hay guardado; repetir lo decide la persona.
 */
export type SaveReview = 'checking' | 'failed' | 'checked';

/** `requery` vuelve a pedir los datos afectados y dice si lo logró. Nunca reenvía la operación. */
export function useSaveReview(requery: () => Promise<boolean>) {
  const [review, setReview] = useState<SaveReview | null>(null);
  const runningRef = useRef(false);

  async function check() {
    if (runningRef.current) {
      return;
    }

    runningRef.current = true;
    setReview('checking');

    const updated = await requery().catch(() => false);

    runningRef.current = false;
    setReview(updated ? 'checked' : 'failed');
  }

  return {
    review,
    check,
    clear: () => setReview(null),
    blocked: review === 'checking' || review === 'failed',
  };
}
