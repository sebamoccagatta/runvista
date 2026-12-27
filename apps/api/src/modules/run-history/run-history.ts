import type { WriteTransaction } from '../../db/write-transaction.js';

import { HISTORY_EVENTS_PER_ACTION, historyLimits, type HistoryLimits } from './history-limits.js';
import {
  POKEMON_VOIDABLE_EVENT_TYPES,
  runEventDataSchemas,
  VOIDABLE_EVENT_TYPES,
  type NewRunEvent,
  type RunEventType,
} from './run-event.schemas.js';

/** Un hecho mal armado es un error de programación, no de quien hizo la solicitud. */
export class InvalidRunEventError extends Error {
  constructor(type: string, cause: unknown) {
    super(`Invalid data for run event ${type}`, { cause });
    this.name = 'InvalidRunEventError';
  }
}

/** Quien arma la acción tiene que acotar antes lo que recibe: llegar acá es un error de programación. */
export class TooManyRunEventsError extends Error {
  constructor() {
    super(`An action can record at most ${HISTORY_EVENTS_PER_ACTION} events`);
    this.name = 'TooManyRunEventsError';
  }
}

export interface RecordedEvent {
  id: string;
  /** Orden real dentro de la partida. Puede tener saltos y no entra en un `number`. */
  sequence: bigint;
}

/**
 * Historial de una partida durante una escritura. Lo entrega `writeToRun`, así que siempre usa la
 * transacción del cambio, con el candado tomado: el acontecimiento y el cambio se guardan juntos o
 * no se guarda ninguno, y `sequence` refleja el orden real.
 *
 * No permite elegir la partida ni el autor, y no tiene forma de editar o borrar.
 */
export class RunHistory {
  private last: bigint | null = null;
  private attempts = 0;

  constructor(
    private readonly tx: Pick<WriteTransaction, 'runEvent'>,
    private readonly runId: string,
    private readonly actorId: string,
    private readonly limits: HistoryLimits = historyLimits,
  ) {}

  /** `sequence` del último hecho registrado en esta escritura, o `null`. */
  get lastSequence(): bigint | null {
    return this.last;
  }

  async record({ type, data, pokemonId, parentId }: NewRunEvent): Promise<RecordedEvent> {
    const parsed = runEventDataSchemas[type].safeParse(data);

    if (!parsed.success) {
      throw new InvalidRunEventError(type, parsed.error);
    }

    // Una acción cuenta una sola vez, aunque deje varios acontecimientos; por eso tienen su tope.
    if (this.attempts === 0) {
      this.limits.countAction(this.actorId, this.runId);
    }

    this.attempts += 1;

    if (this.attempts > HISTORY_EVENTS_PER_ACTION) {
      throw new TooManyRunEventsError();
    }

    const event = await this.tx.runEvent.create({
      data: {
        runId: this.runId,
        actorId: this.actorId,
        type,
        data: parsed.data,
        ...(pokemonId !== undefined && { pokemonId }),
        ...(parentId !== undefined && { parentId }),
      },
      select: { id: true, sequence: true },
    });

    this.last = event.sequence;

    return event;
  }

  /** El último acontecimiento vigente de esos tipos, o `null`. `key` es la de medallas y Liga. */
  async findCurrent(filter: {
    types: readonly RunEventType[];
    pokemonId?: string;
    key?: string;
  }): Promise<(RecordedEvent & { type: string }) | null> {
    return this.tx.runEvent.findFirst({
      where: {
        runId: this.runId,
        type: { in: [...filter.types] },
        voidedAt: null,
        ...(filter.pokemonId !== undefined && { pokemonId: filter.pokemonId }),
        ...(filter.key !== undefined && { data: { path: ['key'], equals: filter.key } }),
      },
      orderBy: { sequence: 'desc' },
      select: { id: true, sequence: true, type: true },
    });
  }

  /**
   * Anula un hecho y las excepciones que causó. Devuelve `false` si no existe en esta partida, ya
   * estaba anulado o es de un tipo que no se anula por separado.
   */
  async void(eventId: string): Promise<boolean> {
    const mark = this.voidMark();

    const { count } = await this.tx.runEvent.updateMany({
      where: {
        id: eventId,
        runId: this.runId,
        voidedAt: null,
        type: { in: [...VOIDABLE_EVENT_TYPES] },
      },
      data: mark,
    });

    if (count === 0) {
      return false;
    }

    await this.tx.runEvent.updateMany({
      where: { runId: this.runId, parentId: eventId, type: 'RULE_EXCEPTION', voidedAt: null },
      data: mark,
    });

    return true;
  }

  /**
   * Anula todo lo vigente de un Pokémon (D-10). Va antes de borrarlo: después, sus acontecimientos
   * ya no lo mencionan. Las correcciones se conservan.
   */
  async voidPokemon(pokemonId: string): Promise<number> {
    const { count } = await this.tx.runEvent.updateMany({
      where: {
        runId: this.runId,
        voidedAt: null,
        OR: [
          { pokemonId, type: { in: [...POKEMON_VOIDABLE_EVENT_TYPES] } },
          { type: 'RULE_EXCEPTION', parent: { pokemonId } },
        ],
      },
      data: this.voidMark(),
    });

    return count;
  }

  private voidMark() {
    return { voidedAt: new Date(), voidedById: this.actorId };
  }
}
