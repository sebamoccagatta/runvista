import { describe, expect, it } from 'vitest';

import { createDefaultBadgesGeometry, createDefaultOverlayLayout, upgradeLayout } from './layout';

function v2WithoutBadges() {
  const layout: Partial<ReturnType<typeof createDefaultOverlayLayout>> =
    createDefaultOverlayLayout();

  delete layout.badges;

  return layout;
}

describe('badges block in the layout', () => {
  it('starts hidden by default, so existing overlays look the same', () => {
    expect(createDefaultOverlayLayout().badges.visible).toBe(false);
    expect(createDefaultBadgesGeometry().visible).toBe(false);
  });

  it('accepts the default block, which is wider than a Pokémon slot', () => {
    expect(upgradeLayout(createDefaultOverlayLayout())).not.toBeNull();
  });

  it('fills in the hidden default when a saved version 2 layout has no badges', () => {
    const upgraded = upgradeLayout(v2WithoutBadges());

    expect(upgraded).not.toBeNull();
    expect(upgraded?.badges).toEqual(createDefaultBadgesGeometry());
  });

  it('keeps the saved badges block when it is valid', () => {
    const layout = createDefaultOverlayLayout();
    layout.badges = { visible: true, x: 200, y: 60, width: 1500, height: 100 };

    expect(upgradeLayout(layout)?.badges).toEqual({
      visible: true,
      x: 200,
      y: 60,
      width: 1500,
      height: 100,
    });
  });

  it('gives a version 1 layout the hidden default block', () => {
    const v1 = {
      version: 1,
      canvas: { width: 1920, height: 1080 },
      elements: createDefaultOverlayLayout().elements.map((element) => {
        const geometry: Partial<typeof element> = { ...element };
        delete geometry.style;
        return geometry;
      }),
    };

    expect(upgradeLayout(v1)?.badges.visible).toBe(false);
  });

  it('rejects a badges block outside the canvas', () => {
    const layout = {
      ...createDefaultOverlayLayout(),
      badges: { visible: true, x: 1900, y: 0, width: 200, height: 100 },
    };

    expect(upgradeLayout(layout)).toBeNull();
  });

  it('rejects a badges block with unknown keys or a wrong type', () => {
    const extra = {
      ...createDefaultOverlayLayout(),
      badges: { ...createDefaultBadgesGeometry(), color: 'red' },
    };
    const wrongType = {
      ...createDefaultOverlayLayout(),
      badges: { ...createDefaultBadgesGeometry(), visible: 'yes' },
    };

    expect(upgradeLayout(extra)).toBeNull();
    expect(upgradeLayout(wrongType)).toBeNull();
  });

  it('rejects a badges block smaller than the minimum size', () => {
    const layout = {
      ...createDefaultOverlayLayout(),
      badges: { ...createDefaultBadgesGeometry(), height: 40 },
    };

    expect(upgradeLayout(layout)).toBeNull();
  });
});
