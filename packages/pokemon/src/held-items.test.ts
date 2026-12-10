import { describe, expect, it } from 'vitest';

import { getHeldItem, HELD_ITEMS, isHeldItemKey } from './held-items';

describe('held item catalog', () => {
  it('has unique keys and names', () => {
    const keys = HELD_ITEMS.map((item) => item.key);

    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(HELD_ITEMS.map((item) => item.name)).size).toBe(HELD_ITEMS.length);
  });

  it('points every item to a PokeAPI item sprite', () => {
    for (const item of HELD_ITEMS) {
      expect(item.imageUrl).toBe(
        `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/${item.key}.png`,
      );
    }
  });

  it('gives every item a Spanish name and a category', () => {
    for (const item of HELD_ITEMS) {
      expect(item.name.trim()).not.toBe('');
      expect(item.category.trim()).not.toBe('');
    }
  });

  it('finds an item by key and rejects unknown keys', () => {
    expect(getHeldItem('leftovers')?.name).toBe('Restos');
    expect(isHeldItemKey('leftovers')).toBe(true);
    expect(isHeldItemKey('no-existe')).toBe(false);
    expect(isHeldItemKey('LEFTOVERS')).toBe(false);
  });
});
