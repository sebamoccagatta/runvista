import { describe, expect, it } from 'vitest';

import { createDefaultOverlayLayout, translateElements } from './layout';

describe('translateElements', () => {
  it('moves every slot by the same distance, keeping the arrangement', () => {
    const { elements } = createDefaultOverlayLayout();

    const moved = translateElements(elements, 0, -100);

    moved.forEach((element, index) => {
      expect(element.x).toBe(elements[index]!.x);
      expect(element.y).toBe(elements[index]!.y - 100);
    });
  });

  it('stops the whole group when one slot reaches the canvas edge', () => {
    const { elements } = createDefaultOverlayLayout();
    const lastRight = Math.max(...elements.map((element) => element.x + element.width));

    const moved = translateElements(elements, 5000, 0);

    expect(Math.max(...moved.map((element) => element.x + element.width))).toBe(1920);
    // Todos recorrieron lo mismo: la separación entre espacios no cambia.
    expect(moved[1]!.x - moved[0]!.x).toBe(elements[1]!.x - elements[0]!.x);
    expect(moved[0]!.x - elements[0]!.x).toBe(1920 - lastRight);
  });

  it('does not push the group past the top-left corner', () => {
    const { elements } = createDefaultOverlayLayout();

    const moved = translateElements(elements, -5000, -5000);

    expect(Math.min(...moved.map((element) => element.x))).toBe(0);
    expect(Math.min(...moved.map((element) => element.y))).toBe(0);
  });

  it('does not mutate the original slots and keeps their other fields', () => {
    const { elements } = createDefaultOverlayLayout();
    elements[0]!.style = { label: { color: '#ff0000' } };
    const before = JSON.stringify(elements);

    const moved = translateElements(elements, 40, 40);

    expect(JSON.stringify(elements)).toBe(before);
    expect(moved[0]!.style).toEqual({ label: { color: '#ff0000' } });
    expect(moved[0]!.slot).toBe(1);
  });
});
