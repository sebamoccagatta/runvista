import { describe, expect, it } from 'vitest';

import { getItemIconPlacement, ITEM_ICON_INSET } from './item-placement';

describe('getItemIconPlacement', () => {
  it('sizes the icon as a share of the card height', () => {
    expect(getItemIconPlacement({ corner: 'top-left', size: 30 }, 200).size).toBe(60);
  });

  it('anchors each corner to its own edges', () => {
    expect(getItemIconPlacement({ corner: 'top-left', size: 30 }, 200)).toMatchObject({
      top: ITEM_ICON_INSET,
      left: ITEM_ICON_INSET,
    });
    expect(getItemIconPlacement({ corner: 'bottom-right', size: 30 }, 200)).toMatchObject({
      bottom: ITEM_ICON_INSET,
      right: ITEM_ICON_INSET,
    });
  });
});
