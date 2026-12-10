import { describe, expect, it } from 'vitest';

import { isSameTeam } from './published-team.js';
import type { PublishedPokemon } from './run-pokemon-publication.schemas.js';

function member(overrides: Partial<PublishedPokemon> = {}): PublishedPokemon {
  return {
    speciesId: 25,
    pokemonId: null,
    nickname: 'Pika',
    level: 20,
    isShiny: false,
    pokeBall: 'great-ball',
    heldItem: null,
    teamSlot: 1,
    ...overrides,
  };
}

describe('published team comparison with held items', () => {
  it('detects a held item change, so the overlay gets a new version', () => {
    expect(isSameTeam([member()], [member({ heldItem: 'leftovers' })])).toBe(false);
  });

  it('treats the same held item as the same team', () => {
    expect(
      isSameTeam([member({ heldItem: 'leftovers' })], [member({ heldItem: 'leftovers' })]),
    ).toBe(true);
  });
});
