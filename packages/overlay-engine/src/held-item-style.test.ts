import { describe, expect, it } from 'vitest';

import { createDefaultOverlayLayout, resolveElementStyle, upgradeLayout } from './layout';
import { applyStyleChanges, isValidOverlayStyle, isValidStylePatch } from './styles';

describe('held item style in the overlay layout', () => {
  it('keeps accepting layouts saved before held items existed', () => {
    const legacy = createDefaultOverlayLayout();
    delete legacy.style.item;

    expect(upgradeLayout(legacy)).not.toBeNull();
    expect(isValidOverlayStyle(legacy.style)).toBe(true);
  });

  it('resolves the default item style when the layout has none', () => {
    const layout = createDefaultOverlayLayout();
    delete layout.style.item;

    expect(resolveElementStyle(layout, layout.elements[0]!).item).toEqual({
      corner: 'top-right',
      size: 30,
    });
  });

  it('lets a slot override only the item corner', () => {
    const layout = createDefaultOverlayLayout();
    layout.elements[0]!.style = { item: { corner: 'bottom-left' } };

    expect(resolveElementStyle(layout, layout.elements[0]!).item).toEqual({
      corner: 'bottom-left',
      size: 30,
    });
  });

  it('rejects an unknown corner or an out-of-range size', () => {
    const layout = createDefaultOverlayLayout();

    expect(isValidOverlayStyle({ ...layout.style, item: { corner: 'center', size: 30 } })).toBe(
      false,
    );
    expect(isValidOverlayStyle({ ...layout.style, item: { corner: 'top-left', size: 99 } })).toBe(
      false,
    );
    expect(isValidStylePatch({ item: { size: 5 } })).toBe(false);
  });

  it('accepts showItem as optional on each slot', () => {
    const layout = createDefaultOverlayLayout();
    const withFlag = {
      ...layout,
      elements: layout.elements.map((element, index) =>
        index === 0 ? { ...element, showItem: false } : element,
      ),
    };

    expect(upgradeLayout(withFlag)?.elements[0]?.showItem).toBe(false);
    expect(
      upgradeLayout({
        ...layout,
        elements: [{ ...layout.elements[0], showItem: 1 }, ...layout.elements.slice(1)],
      }),
    ).toBeNull();
  });
});

describe('applyStyleChanges on the common style', () => {
  it('produces a valid style when editing the item of a layout saved before held items', () => {
    const layout = createDefaultOverlayLayout();
    delete layout.style.item;

    const corner = applyStyleChanges(layout.style, 'item', { corner: 'bottom-left' });
    const size = applyStyleChanges(layout.style, 'item', { size: 45 });

    expect(isValidOverlayStyle(corner)).toBe(true);
    expect(corner.item).toEqual({ corner: 'bottom-left', size: 30 });
    expect(isValidOverlayStyle(size)).toBe(true);
    expect(size.item).toEqual({ corner: 'top-right', size: 45 });
  });

  it('keeps the saved item values that were not edited', () => {
    const layout = createDefaultOverlayLayout();
    layout.style.item = { corner: 'top-left', size: 50 };

    expect(applyStyleChanges(layout.style, 'item', { size: 20 }).item).toEqual({
      corner: 'top-left',
      size: 20,
    });
  });

  it('still merges the other groups without touching the rest', () => {
    const layout = createDefaultOverlayLayout();
    const next = applyStyleChanges(layout.style, 'label', { fontSize: 50 });

    expect(next.label.fontSize).toBe(50);
    expect(next.label.color).toBe(layout.style.label.color);
    expect(next.card).toEqual(layout.style.card);
  });
});
