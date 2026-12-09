import { describe, expect, it } from 'vitest';

import { createRunPokemonSchema, updateRunPokemonSchema } from './run-pokemon.schemas.js';

describe('Run Pokemon held item schemas', () => {
  it('accepts a known held item key on create', () => {
    const result = createRunPokemonSchema.safeParse({ speciesId: 25, heldItem: 'leftovers' });

    expect(result.success).toBe(true);
    expect(result.success && result.data.heldItem).toBe('leftovers');
  });

  it('allows creating without a held item', () => {
    const result = createRunPokemonSchema.safeParse({ speciesId: 25 });

    expect(result.success).toBe(true);
    expect(result.success && result.data.heldItem).toBeUndefined();
  });

  it('rejects unknown or differently cased held item keys', () => {
    for (const heldItem of ['no-existe', 'LEFTOVERS', '']) {
      expect(createRunPokemonSchema.safeParse({ speciesId: 25, heldItem }).success).toBe(false);
    }
  });

  it('accepts null on update to remove the held item', () => {
    expect(updateRunPokemonSchema.safeParse({ heldItem: null }).success).toBe(true);
  });

  it('rejects unknown held item keys on update', () => {
    expect(updateRunPokemonSchema.safeParse({ heldItem: 'pokeball-falsa' }).success).toBe(false);
  });
});
