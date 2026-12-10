import { HELD_ITEMS_DATA } from './held-items-data.js';

const ITEM_SPRITE_BASE_URL =
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items';

export interface HeldItem {
  key: string;
  name: string;
  category: string;
  imageUrl: string;
}

/**
 * Objetos que un Pokémon puede llevar equipado. Los datos vienen de PokeAPI
 * (`held-items-data.ts`, generado con `scripts/generate-held-items.mjs`).
 */
export const HELD_ITEMS: readonly HeldItem[] = Object.freeze(
  HELD_ITEMS_DATA.map((item) => ({
    key: item.key,
    name: item.name,
    category: item.category,
    imageUrl: `${ITEM_SPRITE_BASE_URL}/${item.key}.png`,
  })),
);

const HELD_ITEMS_BY_KEY: ReadonlyMap<string, HeldItem> = new Map(
  HELD_ITEMS.map((item) => [item.key, item]),
);

export function getHeldItem(key: string): HeldItem | undefined {
  return HELD_ITEMS_BY_KEY.get(key);
}

export function isHeldItemKey(value: string): boolean {
  return HELD_ITEMS_BY_KEY.has(value);
}
