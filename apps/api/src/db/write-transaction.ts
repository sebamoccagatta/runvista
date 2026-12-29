import type { Prisma, PrismaClient } from '../generated/prisma/client.js';

import { assertWritesAllowed } from './write-pause.js';

/**
 * Tiempos de espera de las escrituras (T-12). Las mediciones están en el ADR 0009 y se repiten
 * con `scripts/measure-write-timeouts.ts`.
 *
 * El orden importa: `lockWaitMs < poolWaitMs < transactionMs`.
 * - Quien espera el candado de una partida ocupa una conexión. Se rinde antes que quien espera una
 *   conexión, para que una partida trabada no haga fallar a las demás.
 * - La transacción tiene que poder esperar el candado entero y después hacer su trabajo.
 */
export const WRITE_TIMEOUTS = Object.freeze({
  /** Espera de una conexión libre del pool. */
  poolWaitMs: 3_000,
  /** Espera del candado de la partida. No limita a las consultas que le siguen. */
  lockWaitMs: 2_000,
  /** Duración total de la transacción, con la espera del candado incluida. */
  transactionMs: 5_000,
});

/** Cuánto se le pide esperar al cliente: el tiempo en que se vence una espera del candado. */
export const WRITE_RETRY_AFTER_SECONDS = 2;

export type WriteTransaction = Prisma.TransactionClient;

export type DatabaseBusyReason = 'POOL' | 'LOCK' | 'TRANSACTION_TIMEOUT' | 'CONFLICT';

/** La operación no se guardó, con certeza, y repetirla es seguro. */
export class DatabaseBusyError extends Error {
  readonly reason: DatabaseBusyReason;

  constructor(reason: DatabaseBusyReason, cause: unknown) {
    super(`Database is busy: ${reason}`, { cause });
    this.name = 'DatabaseBusyError';
    this.reason = reason;
  }
}

/** Se cortó la confirmación: el cambio pudo guardarse o no. No se invita a repetirlo. */
export class WriteOutcomeUnknownError extends Error {
  constructor(cause: unknown) {
    super('The write may or may not have been committed', { cause });
    this.name = 'WriteOutcomeUnknownError';
  }
}

function prismaCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}

/** Código de PostgreSQL. Prisma usa códigos propios distintos según el tipo de consulta. */
export function postgresCode(error: unknown): string | undefined {
  const meta = (error as { meta?: { driverAdapterError?: { cause?: { originalCode?: string } } } })
    ?.meta;

  return meta?.driverAdapterError?.cause?.originalCode;
}

/** `pg` no le pone código a este error: solo se reconoce por el mensaje. */
function isConnectionWaitExpired(error: unknown): boolean {
  return error instanceof Error && error.message === 'timeout exceeded when trying to connect';
}

type Phase = 'START' | 'WORK' | 'COMMIT';

/** `query_canceled`: venció `statement_timeout`. */
export const STATEMENT_TIMEOUT_CODE = '57014';

/**
 * Prisma se negó a confirmar porque el tiempo ya había vencido y había revertido. P2028 agrupa
 * varios errores de transacción: este es el único que informa el tiempo de una confirmación.
 */
function isCommitRefusedByTimeout(error: unknown): boolean {
  const meta = (error as { meta?: { operation?: unknown; timeout?: unknown } } | null)?.meta;

  return (
    prismaCode(error) === 'P2028' &&
    meta?.operation === 'commit' &&
    typeof meta.timeout === 'number'
  );
}

function classify(phase: Phase, error: unknown): unknown {
  // El trabajo no empezó: no hay nada que confirmar.
  if (phase === 'START') {
    return prismaCode(error) === 'P2028' || isConnectionWaitExpired(error)
      ? new DatabaseBusyError('POOL', error)
      : error;
  }

  // Ante la duda, el resultado es desconocido.
  if (phase === 'COMMIT') {
    return isCommitRefusedByTimeout(error)
      ? new DatabaseBusyError('TRANSACTION_TIMEOUT', error)
      : new WriteOutcomeUnknownError(error);
  }

  // De acá en adelante, la confirmación nunca se pidió.
  if (prismaCode(error) === 'P2028') {
    return new DatabaseBusyError('TRANSACTION_TIMEOUT', error);
  }

  if (postgresCode(error) === STATEMENT_TIMEOUT_CODE) {
    return new DatabaseBusyError('TRANSACTION_TIMEOUT', error);
  }

  // Interbloqueo o conflicto: PostgreSQL ya deshizo esta transacción.
  if (prismaCode(error) === 'P2034') {
    return new DatabaseBusyError('CONFLICT', error);
  }

  return error;
}

export interface WriteOptions {
  poolWaitMs?: number;
  transactionMs?: number;
  /** Solo para quitar acceso, que sigue disponible con la pausa. Todo lo demás se rechaza. */
  allowPaused?: true;
}

/**
 * Transacción corta de escritura, en `ReadCommitted` y con los tiempos de T-12. No reintenta: las
 * escrituras no son idempotentes, salvo las altas con id (ADR 0012), así que decide quien llamó.
 *
 * `work` usa solo `tx` y no llama a servicios externos ni emite avisos: eso va después de que
 * esta función resuelve, cuando el cambio ya está confirmado.
 *
 * Es también el control de la pausa: se comprueba antes de pedir una conexión.
 */
export async function runWriteTransaction<T>(
  prisma: PrismaClient,
  work: (tx: WriteTransaction) => Promise<T>,
  {
    poolWaitMs = WRITE_TIMEOUTS.poolWaitMs,
    transactionMs = WRITE_TIMEOUTS.transactionMs,
    allowPaused,
  }: WriteOptions = {},
): Promise<T> {
  if (!allowPaused) {
    assertWritesAllowed();
  }

  // La fase, y no el mensaje del error, dice si pudo haberse guardado algo.
  let phase: Phase = 'START';

  try {
    return await prisma.$transaction(
      async (tx) => {
        phase = 'WORK';

        const result = await work(tx);

        phase = 'COMMIT';

        return result;
      },
      {
        isolationLevel: 'ReadCommitted',
        maxWait: poolWaitMs,
        timeout: transactionMs,
      },
    );
  } catch (error) {
    throw classify(phase, error);
  }
}

/**
 * Para una operación de **una sola** consulta sin transacción. Si no consiguió conexión, la
 * consulta nunca se envió.
 */
export async function rejectWhenPoolIsBusy<T>(query: () => Promise<T>): Promise<T> {
  try {
    return await query();
  } catch (error) {
    throw isConnectionWaitExpired(error) ? new DatabaseBusyError('POOL', error) : error;
  }
}
