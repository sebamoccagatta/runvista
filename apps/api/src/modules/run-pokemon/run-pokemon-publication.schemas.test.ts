import { describe, expect, it } from 'vitest';

import { publishedTeamSchema, storedTeamSchema } from './run-pokemon-publication.schemas.js';

const charizard = {
  speciesId: 6,
  pokemonId: null,
  nickname: 'Chorizard',
  level: 52,
  isShiny: true,
  teamSlot: 1,
};

describe('Published Pokemon team', () => {
  it('accepts an empty team', () => {
    expect(publishedTeamSchema.safeParse([]).success).toBe(true);
  });

  it('accepts a valid published team', () => {
    expect(publishedTeamSchema.safeParse([charizard]).success).toBe(true);
  });

  it('accepts up to six positions', () => {
    const team = Array.from({ length: 6 }, (_, index) => ({
      ...charizard,
      teamSlot: index + 1,
    }));

    expect(publishedTeamSchema.safeParse(team).success).toBe(true);
  });

  it('rejects more than six Pokemon', () => {
    const team = Array.from({ length: 7 }, (_, index) => ({
      ...charizard,
      teamSlot: index + 1,
    }));

    expect(publishedTeamSchema.safeParse(team).success).toBe(false);
  });

  it('rejects duplicated team slots', () => {
    expect(
      publishedTeamSchema.safeParse([charizard, { ...charizard, speciesId: 25 }]).success,
    ).toBe(false);
  });

  it('rejects invalid levels', () => {
    expect(publishedTeamSchema.safeParse([{ ...charizard, level: 150 }]).success).toBe(false);
  });

  it('rejects unexpected fields', () => {
    expect(
      publishedTeamSchema.safeParse([
        {
          ...charizard,
          ownerId: 'private-user-id',
        },
      ]).success,
    ).toBe(false);
  });
});

describe('Stored Pokemon team', () => {
  it.each(['heldItem', 'pokeBall'])('reads a retired %s key as empty', (field) => {
    const member = { ...charizard, heldItem: 'leftovers', pokeBall: 'ultra-ball' };

    expect(storedTeamSchema.parse([{ ...member, [field]: 'retired-key' }])).toEqual([
      { ...member, [field]: null },
    ]);
  });

  it('still refuses to publish a retired key', () => {
    for (const field of ['heldItem', 'pokeBall']) {
      expect(
        publishedTeamSchema.safeParse([{ ...charizard, [field]: 'retired-key' }]).success,
      ).toBe(false);
    }
  });

  it('reads teams stored before balls and held items existed', () => {
    expect(storedTeamSchema.parse([charizard])).toEqual([
      { ...charizard, pokeBall: null, heldItem: null },
    ]);
  });

  it.each([
    ['a key that is not a string', { heldItem: 7 }],
    ['a value without the shape of a key', { pokeBall: '<img src=x>' }],
    ['an oversized key', { heldItem: 'a'.repeat(41) }],
    ['an unexpected field', { ownerId: 'private-user-id' }],
    ['an invalid level', { level: 150 }],
    ['an invalid slot', { teamSlot: 7 }],
  ])('still rejects %s', (_name, overrides) => {
    expect(storedTeamSchema.safeParse([{ ...charizard, ...overrides }]).success).toBe(false);
  });

  it('still rejects duplicated slots and oversized teams', () => {
    expect(storedTeamSchema.safeParse([charizard, charizard]).success).toBe(false);
    expect(
      storedTeamSchema.safeParse(
        Array.from({ length: 7 }, (_, index) => ({ ...charizard, teamSlot: index + 1 })),
      ).success,
    ).toBe(false);
  });
});
