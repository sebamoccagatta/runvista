import type { Prisma } from '../../generated/prisma/client.js';

import { isRunEventType, runEventDataSchemas } from './run-event.schemas.js';

/** Lo único que se lee para mostrar. No incluye ids de cuentas. */
export const runEventSelect = {
  id: true,
  sequence: true,
  type: true,
  occurredAt: true,
  pokemonId: true,
  parentId: true,
  data: true,
  voidedAt: true,
  actor: { select: { displayName: true } },
} satisfies Prisma.RunEventSelect;

type RunEventRow = Prisma.RunEventGetPayload<{ select: typeof runEventSelect }>;

export type RunEventView = Omit<RunEventRow, 'sequence' | 'actor' | 'data'> & {
  sequence: string;
  /** Nombre visible actual; `null` si la cuenta ya no existe. */
  actorName: string | null;
  /** `null` si no se reconoce: la línea se muestra sin detalle. */
  data: Record<string, unknown> | null;
};

const MAX_SEQUENCE = 9_223_372_036_854_775_807n;

/**
 * Forma segura de un acontecimiento para miembros de la partida. Nunca para OBS: lleva el autor.
 *
 * `sequence` va como texto porque JSON no admite `bigint` y un `number` pierde precisión.
 */
export function toRunEventView({ sequence, actor, data, ...row }: RunEventRow): RunEventView {
  const parsed = isRunEventType(row.type) ? runEventDataSchemas[row.type].safeParse(data) : null;

  return {
    ...row,
    sequence: sequence.toString(),
    actorName: actor?.displayName ?? null,
    data: parsed?.success ? parsed.data : null,
  };
}

/** Lee un cursor recibido como texto, o `null` si no es una `sequence` posible. */
export function parseSequence(value: string): bigint | null {
  if (!/^[1-9]\d{0,18}$/.test(value)) {
    return null;
  }

  const sequence = BigInt(value);

  return sequence <= MAX_SEQUENCE ? sequence : null;
}
