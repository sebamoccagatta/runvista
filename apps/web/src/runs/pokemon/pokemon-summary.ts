import { getPokemonSpecies } from '@runvista/pokemon/species';
import { getPokemonVariety } from '@runvista/pokemon/varieties';

import type { RunPokemon } from './pokemon.api';

export function getPokemonFormName(pokemon: RunPokemon): string {
  const variety = pokemon.pokemonId != null ? getPokemonVariety(pokemon.pokemonId) : undefined;

  return (
    variety?.displayName ??
    getPokemonSpecies(pokemon.speciesId)?.displayName ??
    `Pokémon #${pokemon.speciesId}`
  );
}

export function getPokemonName(pokemon: RunPokemon): string {
  return pokemon.nickname || getPokemonFormName(pokemon);
}

/** Nombre, nivel y lugar, para reconocerlo sin ver la ficha. */
export function describePokemon(pokemon: RunPokemon): string {
  const place = {
    TEAM: `equipo, posición ${pokemon.teamSlot}`,
    BOX: 'caja',
    FAINTED: 'cementerio',
  }[pokemon.status];

  return [
    getPokemonName(pokemon),
    ...(pokemon.nickname ? [getPokemonFormName(pokemon)] : []),
    ...(pokemon.level !== null ? [`nivel ${pokemon.level}`] : []),
    place,
  ].join(', ');
}
