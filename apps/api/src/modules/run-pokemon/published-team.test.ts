import { describe, expect, it } from 'vitest';

import { isSameTeam, isTransactionConflict } from './published-team.js';
import type { PublishedPokemon } from './run-pokemon-publication.schemas.js';

function member(slot: number, overrides: Partial<PublishedPokemon> = {}): PublishedPokemon {
  return {
    speciesId: 25,
    pokemonId: null,
    nickname: `Pika${slot}`,
    level: 20,
    isShiny: false,
    pokeBall: null,
    teamSlot: slot,
    ...overrides,
  };
}

describe('isSameTeam', () => {
  it('treats two empty teams as the same', () => {
    expect(isSameTeam([], [])).toBe(true);
  });

  it('is true when everything visible matches', () => {
    expect(isSameTeam([member(1), member(2)], [member(1), member(2)])).toBe(true);
  });

  it('does not depend on the order the rows arrive in', () => {
    expect(isSameTeam([member(2), member(1)], [member(1), member(2)])).toBe(true);
  });

  it('is false when a Pokémon arrives or leaves', () => {
    expect(isSameTeam([member(1)], [member(1), member(2)])).toBe(false);
    expect(isSameTeam([member(1), member(2)], [member(1)])).toBe(false);
  });

  it.each([
    ['level', { level: 21 }],
    ['nickname', { nickname: 'Otro' }],
    ['species', { speciesId: 4 }],
    ['form', { pokemonId: 10001 }],
    ['shiny', { isShiny: true }],
    ['ball', { pokeBall: 'great-ball' }],
  ])('is false when the %s changes', (_name, change) => {
    expect(isSameTeam([member(1)], [member(1, change)])).toBe(false);
  });

  it('is false when a Pokémon moves to another slot', () => {
    expect(isSameTeam([member(1)], [member(1, { teamSlot: 2 })])).toBe(false);
  });
});

describe('isTransactionConflict', () => {
  it('recognizes the Prisma serialization error', () => {
    expect(isTransactionConflict({ code: 'P2034' })).toBe(true);
  });

  it('ignores any other error', () => {
    expect(isTransactionConflict({ code: 'P2002' })).toBe(false);
    expect(isTransactionConflict(new Error('boom'))).toBe(false);
    expect(isTransactionConflict(null)).toBe(false);
    expect(isTransactionConflict('P2034')).toBe(false);
  });
});
