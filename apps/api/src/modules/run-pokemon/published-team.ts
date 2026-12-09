import type { PublishedPokemon } from './run-pokemon-publication.schemas.js';

function byTeamSlot(a: PublishedPokemon, b: PublishedPokemon): number {
  return a.teamSlot - b.teamSlot;
}

/**
 * Dos equipos son iguales si se ven igual en el overlay: mismos Pokémon en los
 * mismos espacios, con el mismo apodo, nivel, forma, brillo y ball. El orden en
 * que lleguen las filas no importa.
 */
export function isSameTeam(
  first: readonly PublishedPokemon[],
  second: readonly PublishedPokemon[],
): boolean {
  if (first.length !== second.length) {
    return false;
  }

  const a = [...first].sort(byTeamSlot);
  const b = [...second].sort(byTeamSlot);

  return a.every(
    (pokemon, index) =>
      JSON.stringify(normalize(pokemon)) ===
      JSON.stringify(normalize(b[index] as PublishedPokemon)),
  );
}

// Orden fijo de claves: la comparación no depende de cómo se armó el objeto.
function normalize(pokemon: PublishedPokemon) {
  return [
    pokemon.teamSlot,
    pokemon.speciesId,
    pokemon.pokemonId,
    pokemon.nickname,
    pokemon.level,
    pokemon.isShiny,
    pokemon.pokeBall,
    pokemon.heldItem,
  ];
}

/** Error de serialización de Prisma: otra transacción tocó los mismos datos a la vez. */
export function isTransactionConflict(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034';
}
