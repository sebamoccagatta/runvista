export const POKEMON_TABS = ['team', 'box', 'cemetery'] as const;

export type PokemonTab = (typeof POKEMON_TABS)[number];

/** Pestaña pedida en la URL; cualquier otro valor abre el equipo. */
export function readPokemonTab(value: string | null): PokemonTab {
  return POKEMON_TABS.find((tab) => tab === value) ?? 'team';
}
