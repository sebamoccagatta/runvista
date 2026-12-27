import type { PrismaClient } from '../../generated/prisma/client.js';

import { FixedWindowRateLimiter } from '../../security/rate-limit.js';

/**
 * Protección del historial frente al abuso (T-1). Limita la frecuencia, nunca la cantidad: una
 * partida con mucho historial sigue registrando.
 *
 * El tope supera lo más que una persona puede marcar de corrido: todas las medallas y la Liga del
 * juego más largo, y los 30 objetivos. Una prueba lo compara con el catálogo.
 */
export const HISTORY_ACTIONS_PER_MINUTE = 60;

/**
 * Acontecimientos que puede dejar una sola acción. El límite anterior cuenta acciones: sin este, una
 * con muchas excepciones agregaría filas sin control.
 *
 * Son el hecho, una corrección y una excepción por cada una de las ocho reglas automáticas.
 */
export const HISTORY_EVENTS_PER_ACTION = 10;

/** Desde esta cantidad se avisa en el log. Solo informa. */
export const HISTORY_WARNING_EVENTS = 5_000;

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * Una de cada 97 filas, contando las de todas las partidas, dispara la comprobación del volumen. Es
 * primo para no quedar siempre en la misma cuando dos partidas escriben alternadas.
 */
const VOLUME_CHECK_INTERVAL = 97n;

/** Cada clave es una persona con permiso sobre una partida: nadie de afuera puede crearlas. */
export const MAX_TRACKED_KEYS = 10_000;

export class HistoryRateLimitedError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super('Too many recorded actions on this run');
    this.name = 'HistoryRateLimitedError';
  }
}

export class HistoryLimits {
  private readonly limiter: FixedWindowRateLimiter;

  constructor(now: () => number = Date.now) {
    this.limiter = new FixedWindowRateLimiter(now, MAX_TRACKED_KEYS);
  }

  /** Claves en memoria. Solo para pruebas. */
  get trackedKeys(): number {
    return this.limiter.size;
  }

  /** Cuenta una acción que agrega historial, o la rechaza. Deshace la transacción completa. */
  countAction(actorId: string, runId: string): void {
    const { allowed, retryAfterSeconds } = this.limiter.hit(
      `action:${actorId}:${runId}`,
      HISTORY_ACTIONS_PER_MINUTE,
      MINUTE_MS,
    );

    if (!allowed) {
      throw new HistoryRateLimitedError(retryAfterSeconds);
    }
  }

  /**
   * Avisa si la partida acumuló muchos acontecimientos, como máximo una vez por día. Va después de
   * confirmar y sin el candado. Nunca falla: es un aviso, no parte de la escritura.
   */
  async checkVolume(
    prisma: Pick<PrismaClient, 'runEvent'>,
    runId: string,
    sequence: bigint,
  ): Promise<void> {
    if (sequence % VOLUME_CHECK_INTERVAL !== 0n) {
      return;
    }

    try {
      // Recorre el índice hasta el umbral y no más, por grande que sea la partida.
      const beyond = await prisma.runEvent.findFirst({
        where: { runId },
        orderBy: { sequence: 'desc' },
        skip: HISTORY_WARNING_EVENTS - 1,
        select: { sequence: true },
      });

      if (beyond && this.limiter.hit(`warning:${runId}`, 1, DAY_MS).allowed) {
        console.warn(
          `[Runvista History] HIGH_VOLUME: run ${runId} has ${HISTORY_WARNING_EVENTS} events or more`,
        );
      }
    } catch {
      console.warn('[Runvista History] VOLUME_CHECK_FAILED');
    }
  }
}

/** Memoria de una sola instancia, igual que el rate limiting por IP. */
export const historyLimits = new HistoryLimits();
