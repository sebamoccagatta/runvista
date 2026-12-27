import type { PrismaClient } from '../../generated/prisma/client.js';

import {
  DatabaseBusyError,
  postgresCode,
  runWriteTransaction,
  STATEMENT_TIMEOUT_CODE,
  WRITE_TIMEOUTS,
  type WriteTransaction,
} from '../../db/write-transaction.js';

import { canPerform, resolveRunRole, type RunAction, type RunRole } from './run-access.js';

/** La fila de la partida, leída con el candado tomado: no cambia hasta el fin de la transacción. */
export interface LockedRun {
  id: string;
  ownerId: string;
  finishedAt: Date | null;
}

export interface RunWriteRequest {
  actorId: string;
  runId: string;
  action: RunAction;
}

/**
 * Limita la duración de cada consulta hasta el fin de la transacción, y devuelve el límite que
 * regía, en milisegundos. `true` lo hace local: la conexión vuelve limpia al pool.
 *
 * Nunca afloja un límite más estricto de la base o del rol (`0` significa que no hay).
 */
async function limitStatements(
  tx: WriteTransaction,
  limitMs: number,
  ceilingMs?: number,
): Promise<number> {
  const [row] = await tx.$queryRaw<{ previousMs: number }[]>`
    SELECT "setting"::int AS "previousMs", set_config(
      'statement_timeout',
      LEAST(${limitMs}::int, NULLIF(COALESCE(${ceilingMs ?? null}::int, "setting"::int), 0))::text,
      true
    )
    FROM pg_settings WHERE "name" = 'statement_timeout'
  `;

  return row?.previousMs ?? 0;
}

/**
 * Toma el candado de la partida, o devuelve `null` si no existe (también si se eliminó durante la
 * espera). Va antes de leer cualquier dato que decida la escritura.
 *
 * `FOR NO KEY UPDATE` ordena las escrituras de una misma partida, sin frenar las lecturas ni la
 * publicación del equipo, que solo necesita que la partida exista.
 */
export async function lockRun(
  tx: WriteTransaction,
  runId: string,
  timeouts: { lockWaitMs: number; transactionMs: number } = WRITE_TIMEOUTS,
): Promise<LockedRun | null> {
  const startedAt = Date.now();

  // Se usa `statement_timeout` porque los otros límites no alcanzan:
  // - El tiempo de Prisma no interrumpe una consulta que está esperando.
  // - `lock_timeout` vuelve a empezar en la segunda etapa de la cola de una fila, así que se podía
  //   esperar el doble.
  const previousMs = await limitStatements(tx, timeouts.lockWaitMs);

  try {
    const [run] = await tx.$queryRaw<LockedRun[]>`
      SELECT "id", "ownerId", "finishedAt" FROM "Run" WHERE "id" = ${runId} FOR NO KEY UPDATE
    `;

    // El límite del candado no es el del trabajo: cada consulta que sigue tiene hasta el final de la
    // transacción, y una que se trabe tampoco espera sin límite.
    const remainingMs = Math.max(1, timeouts.transactionMs - (Date.now() - startedAt));

    await limitStatements(tx, remainingMs, previousMs);

    return run ?? null;
  } catch (error) {
    throw postgresCode(error) === STATEMENT_TIMEOUT_CODE
      ? new DatabaseBusyError('LOCK', error)
      : error;
  }
}

/**
 * Punto de entrada de las escrituras del dominio (DT-3): candado, permiso y recién después `work`.
 * Devuelve `null` si la partida no existe o el actor no puede realizar la acción, sin distinguir.
 *
 * El permiso se lee con el candado tomado. Por eso una escritura termina antes de que se quite a
 * su autor, o se rechaza después.
 */
export async function writeToRun<T>(
  prisma: PrismaClient,
  { actorId, runId, action }: RunWriteRequest,
  work: (tx: WriteTransaction, context: { run: LockedRun; role: RunRole }) => Promise<T>,
): Promise<T | null> {
  return runWriteTransaction(prisma, async (tx) => {
    const run = await lockRun(tx, runId);

    if (!run) {
      return null;
    }

    const role = await resolveRunRole(tx, actorId, run);

    if (role === null || !canPerform(role, action)) {
      return null;
    }

    return work(tx, { run, role });
  });
}
