import type { Run, RunStatus } from '../types';

export interface RunDraft {
  title: string;
  description: string | null;
  status: RunStatus;
}

/** Escritura que terminó con `WRITE_OUTCOME_UNKNOWN`. Vive solo en memoria. */
export type UnconfirmedWrite =
  | { type: 'create'; values: RunDraft; knownRunIds: readonly string[] }
  | { type: 'edit'; values: RunDraft; run: Run }
  | { type: 'delete'; run: Run };

/** `GET /api/runs` devuelve como máximo esta cantidad: faltar de la lista no prueba que no exista. */
export const RUN_LIST_LIMIT = 50;

/**
 * Lo que muestra la biblioteca después de consultarla de nuevo.
 * - `applied`: la partida, identificada por su id, ya está como se pedía.
 * - `possible-match`: hay una partida nueva con ese contenido. No prueba que sea la de este intento.
 * - `not-visible`: no está a la vista. No prueba que haya fallado: decide la persona.
 * - `run-missing`: la partida que se editaba ya no está.
 * - `unlisted`: la lista llegó a su límite y la partida no entra en ella.
 */
export type WriteReview =
  | { result: 'applied'; run: Run | null }
  | { result: 'possible-match'; run: Run }
  | { result: 'not-visible'; run: Run | null }
  | { result: 'run-missing' }
  | { result: 'unlisted' };

/** Si tiene sentido ofrecer los datos escritos. Nunca se reenvían solos. */
export function canRecover(write: UnconfirmedWrite, review: WriteReview | null): boolean {
  return (
    write.type !== 'delete' &&
    review !== null &&
    review.result !== 'applied' &&
    review.result !== 'run-missing'
  );
}

export function reviewUnconfirmedWrite(write: UnconfirmedWrite, runs: readonly Run[]): WriteReview {
  if (write.type === 'create') {
    // Sin id ni idempotencia, el contenido nunca confirma una creación: otra pudo hacer lo mismo.
    const match = runs.find(
      (run) =>
        !write.knownRunIds.includes(run.id) &&
        run.role !== 'COLLABORATOR' &&
        run.title === write.values.title &&
        run.description === write.values.description,
    );

    return match ? { result: 'possible-match', run: match } : { result: 'not-visible', run: null };
  }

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
