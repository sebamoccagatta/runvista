import type { ItemCorner, ItemStyle } from './styles.js';

/** Separación del icono al borde de la tarjeta, en píxeles del lienzo. */
export const ITEM_ICON_INSET = 4;

export interface ItemIconPlacement {
  /** Lado del icono cuadrado, en píxeles del lienzo. */
  size: number;
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

/**
 * Tamaño y ubicación del icono del objeto dentro de una tarjeta. El tamaño sale
 * de la altura de la tarjeta, así que el icono nunca invade la etiqueta ni el sprite.
 */
export function getItemIconPlacement(item: ItemStyle, cardHeight: number): ItemIconPlacement {
  const size = Math.round((cardHeight * item.size) / 100);

  return { size, ...cornerOffsets(item.corner) };
}

function cornerOffsets(corner: ItemCorner): Omit<ItemIconPlacement, 'size'> {
  const vertical = corner.startsWith('top')
    ? { top: ITEM_ICON_INSET }
    : { bottom: ITEM_ICON_INSET };
  const horizontal = corner.endsWith('left')
    ? { left: ITEM_ICON_INSET }
    : { right: ITEM_ICON_INSET };

  return { ...vertical, ...horizontal };
}
