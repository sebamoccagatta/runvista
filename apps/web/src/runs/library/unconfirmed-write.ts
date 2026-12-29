import type { Run, RunStatus } from '../types';

export interface RunDraft {
  title: string;
  description: string | null;
  status: RunStatus;
}

/**
 * Escritura que terminó con `WRITE_OUTCOME_UNKNOWN`. Lo escrito vive solo en memoria: de un alta
 * recuperada al recargar queda el id, sin `values`.
 */
export type UnconfirmedWrite =
  | { type: 'create'; id: string; values: RunDraft | null }
  | { type: 'edit'; values: RunDraft; run: Run }
  | { type: 'delete'; run: Run };

/** `GET /api/runs` devuelve como máximo esta cantidad: faltar de la lista no prueba que no exista. */
export const RUN_LIST_LIMIT = 50;

/**
 * Lo que muestra la biblioteca después de consultarla de nuevo.
 * - `applied`: la partida, identificada por su id, ya está como se pedía.
 * - `exists`: el alta existe. Se muestra como está ahora, que puede no ser como se la pidió.
 * - `not-visible`: no está a la vista. No prueba que haya fallado: decide la persona.
 * - `run-missing`: la partida que se editaba ya no está.
 * - `unlisted`: la lista llegó a su límite y la partida no entra en ella.
 */
export type WriteReview =
  | { result: 'applied'; run: Run | null }
  | { result: 'exists'; run: Run; differs: boolean }
  | { result: 'not-visible'; run: Run | null }
  | { result: 'run-missing' }
  | { result: 'unlisted' };

/** Si tiene sentido ofrecer los datos escritos. Nunca se reenvían solos. */
export function canRecover(write: UnconfirmedWrite, review: WriteReview | null): boolean {
  return (
    write.type !== 'delete' &&
    review !== null &&
    review.result !== 'applied' &&
    review.result !== 'exists' &&
    review.result !== 'run-missing'
  );
}

/** Un alta se busca por su id, con una consulta propia: la lista tiene un tope. */
export function reviewCreate(values: RunDraft | null, run: Run | null): WriteReview {
  if (!run) {
    return { result: 'not-visible', run: null };
  }

  const differs =
    values !== null && (run.title !== values.title || run.description !== values.description);

  return { result: 'exists', run, differs };
}

export function reviewUnconfirmedWrite(
  write: Exclude<UnconfirmedWrite, { type: 'create' }>,
  runs: readonly Run[],
): WriteReview {
  const current = runs.find((run) => run.id === write.run.id);

  if (!current) {
    if (runs.length >= RUN_LIST_LIMIT) {
      return { result: 'unlisted' };
    }

    return write.type === 'delete' ? { result: 'applied', run: null } : { result: 'run-missing' };
  }

  if (write.type === 'delete') {
    return { result: 'not-visible', run: current };
  }

  const applied =
    current.title === write.values.title &&
    current.description === write.values.description &&
    current.status === write.values.status;

  return { result: applied ? 'applied' : 'not-visible', run: current };
}
