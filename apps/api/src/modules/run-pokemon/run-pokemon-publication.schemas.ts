import { isHeldItemKey } from '@runvista/pokemon/held-items';
import { isPokeBallKey } from '@runvista/pokemon/pokeballs';
import { z } from 'zod';

export const publishedPokemonSchema = z.strictObject({
  speciesId: z.number().int().positive(),
  pokemonId: z.number().int().positive().nullable(),
  nickname: z.string().max(50).nullable(),
  level: z.number().int().min(1).max(100).nullable(),
  isShiny: z.boolean(),
  // Snapshots publicados antes de esta versión no tienen pokeBall.
  pokeBall: z
    .string()
    .refine(isPokeBallKey, { error: 'Unsupported Poke Ball' })
    .nullable()
    .default(null),
  // Snapshots publicados antes de esta versión no tienen heldItem.
  heldItem: z
    .string()
    .refine(isHeldItemKey, { error: 'Unsupported held item' })
    .nullable()
    .default(null),
  teamSlot: z.number().int().min(1).max(6),
});

function requireUniqueSlots(team: { teamSlot: number }[], context: z.RefinementCtx) {
  const slots = new Set(team.map((pokemon) => pokemon.teamSlot));

  if (slots.size !== team.length) {
    context.addIssue({
      code: 'custom',
      message: 'Published team contains duplicate slots',
    });
  }
}

/** Lo que se puede publicar: solo claves del catálogo actual. */
export const publishedTeamSchema = z
  .array(publishedPokemonSchema)
  .max(6)
  .superRefine(requireUniqueSlots);

// Forma de cualquier clave de objeto o ball, esté o no en el catálogo actual.
const CATALOG_KEY = /^[a-z0-9-]{1,40}$/;

/**
 * Una clave guardada pudo salir del catálogo después. Se lee como "sin objeto" o "sin ball".
 * Un valor que ni siquiera tiene forma de clave sigue siendo un dato corrupto.
 */
function storedKeySchema(isKnownKey: (key: string) => boolean) {
  return z
    .string()
    .regex(CATALOG_KEY)
    .transform((key) => (isKnownKey(key) ? key : null))
    .nullable()
    .default(null);
}

/**
 * Lo que ya está guardado. Solo tolera claves retiradas del catálogo: el resto se valida
 * igual que al publicar.
 */
export const storedTeamSchema = z
  .array(
    publishedPokemonSchema.extend({
      pokeBall: storedKeySchema(isPokeBallKey),
      heldItem: storedKeySchema(isHeldItemKey),
    }),
  )
  .max(6)
  .superRefine(requireUniqueSlots);

export type PublishedPokemon = z.infer<typeof publishedPokemonSchema>;

export type PublishedTeam = z.infer<typeof publishedTeamSchema>;
