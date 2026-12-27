import { z } from 'zod';

/**
 * Texto guardado en JSONB. PostgreSQL rechaza ahí el carácter nulo y los emojis cortados por la
 * mitad; en una columna de texto, los segundos se aceptan. Se limpian para que un apodo que hoy se
 * guarda bien no impida registrar el hecho.
 */
const text = (max: number) =>
  z
    .string()
    .transform((value) => value.replaceAll('\0', '').replace(/\p{Surrogate}/gu, '\uFFFD'))
    .pipe(z.string().max(max));

const key = z.string().min(1).max(60);
const mode = z.string().min(1).max(40);
const speciesId = z.number().int().min(1).max(9999);
const nickname = text(50).nullable();

const pokemonStage = z.strictObject({
  speciesId,
  pokemonId: z.number().int().positive().nullable(),
  level: z.number().int().min(1).max(100).nullable(),
});

/**
 * Lo mínimo de cada tipo para que la línea se entienda aunque la fuente cambie. Los topes acotan
 * cada fila y nunca son menores que los del dato original: no pueden rechazar una acción válida.
 */
export const runEventDataSchemas = {
  POKEMON_REGISTERED: z.strictObject({ speciesId, nickname }),
  ENCOUNTER_FAILED: z.strictObject({
    encounterId: z.uuid(),
    location: text(80).nullable(),
    speciesId: speciesId.nullable(),
  }),
  EVOLVED: z.strictObject({ from: pokemonStage, to: pokemonStage }),
  DIED: z.strictObject({
    cause: text(80).nullable(),
    details: text(200).nullable(),
    previousStatus: z.enum(['TEAM', 'BOX']),
    previousSlot: z.number().int().min(1).max(6).nullable(),
  }),
  REVIVED: z.strictObject({
    /** Si la muerte previa tenía acontecimiento. Sin este dato, esa muerte saldría del total. */
    deathRecorded: z.boolean(),
  }),
  BADGE_OBTAINED: z.strictObject({ key }),
  LEAGUE_WON: z.strictObject({ key }),
  OBJECTIVE_COMPLETED: z.strictObject({ objectiveId: z.uuid(), text: text(120) }),
  RULE_EXCEPTION: z.strictObject({
    rule: key,
    action: key,
    reason: text(200).nullable(),
    /** La situación que la persona vio y confirmó. */
    situation: text(300),
  }),
  RULES_CHANGED: z.strictObject({
    preset: z.strictObject({ from: mode.nullable(), to: mode.nullable() }).optional(),
    rules: z
      .array(z.strictObject({ key, from: mode.nullable(), to: mode.nullable() }))
      .max(50)
      .default([]),
    // Hay hasta 20 reglas propias: 20 textos de antes y 20 de después, sueltos o en pares.
    custom: z
      .array(z.strictObject({ from: text(200).nullable(), to: text(200).nullable() }))
      .max(40)
      .refine(
        (changes) =>
          changes.filter(({ from }) => from !== null).length <= 20 &&
          changes.filter(({ to }) => to !== null).length <= 20,
        { error: 'At most 20 custom rules before and after' },
      )
      .default([]),
  }),
  RUN_FINISHED: z.strictObject({ outcome: z.enum(['completed', 'lost', 'abandoned']) }),
  RUN_REOPENED: z.strictObject({ outcome: z.enum(['completed', 'lost', 'abandoned']) }),
  CORRECTION: z.strictObject({
    kind: z.enum(['SPECIES_CHANGED', 'POKEMON_DELETED', 'UNRECORDED_DEATH_VOIDED']),
    speciesId,
    nickname,
    previousSpeciesId: speciesId.optional(),
  }),
} satisfies Record<string, z.ZodType>;

export type RunEventType = keyof typeof runEventDataSchemas;
export type RunEventData<T extends RunEventType> = z.input<(typeof runEventDataSchemas)[T]>;

export function isRunEventType(type: string): type is RunEventType {
  return Object.hasOwn(runEventDataSchemas, type);
}

/** Se anulan de a uno, junto con sus excepciones. */
export const VOIDABLE_EVENT_TYPES = [
  'ENCOUNTER_FAILED',
  'EVOLVED',
  'DIED',
  'REVIVED',
  'BADGE_OBTAINED',
  'LEAGUE_WON',
  'OBJECTIVE_COMPLETED',
] as const satisfies readonly RunEventType[];

/** Además de los anteriores, estos se anulan al eliminar su Pokémon (D-10). El resto, nunca. */
export const POKEMON_VOIDABLE_EVENT_TYPES = [
  ...VOIDABLE_EVENT_TYPES,
  'POKEMON_REGISTERED',
  'RULE_EXCEPTION',
] as const satisfies readonly RunEventType[];

type AboutPokemon = 'POKEMON_REGISTERED' | 'EVOLVED' | 'DIED' | 'REVIVED';

/** Un hecho nuevo. Sin autor, partida, fecha ni orden: no los elige quien lo registra. */
export type NewRunEvent = {
  [T in RunEventType]: { type: T; data: RunEventData<T> } & (T extends AboutPokemon
    ? { pokemonId: string }
    : T extends 'RULE_EXCEPTION' | 'CORRECTION'
      ? { pokemonId?: string }
      : { pokemonId?: never }) &
    // El hecho que causó la excepción. Puede faltar: una edición menor no deja acontecimiento (T-15).
    (T extends 'RULE_EXCEPTION' ? { parentId?: string } : { parentId?: never });
}[RunEventType];
