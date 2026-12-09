/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OverlayCanvas } from './OverlayCanvas';
import { createDefaultOverlayLayout } from './overlay.api';

beforeEach(() => {
  // jsdom no calcula geometría: el lienzo mide como un 1920×1080 a 1:1.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 1920,
    bottom: 1080,
    width: 1920,
    height: 1080,
    toJSON: () => ({}),
  } as DOMRect);

  Element.prototype.setPointerCapture = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function drag(slot: number, dx: number, dy: number) {
  fireEvent.pointerDown(screen.getByLabelText(`Posición ${slot}`), {
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    clientX: 500,
    clientY: 500,
  });
  fireEvent.pointerMove(screen.getByLabelText('Lienzo del overlay'), {
    pointerId: 1,
    clientX: 500 + dx,
    clientY: 500 + dy,
  });
}

function setup() {
  const layout = createDefaultOverlayLayout();
  const onChange = vi.fn();

  render(
    <OverlayCanvas
      layout={layout}
      pokemon={[]}
      selectedSlot={1}
      onSelectSlot={vi.fn()}
      onChange={onChange}
    />,
  );

  return { layout, onChange };
}

describe('OverlayCanvas moving the whole team', () => {
  it('moves only the dragged slot by default', () => {
    const { layout, onChange } = setup();

    drag(2, 0, -100);

    const moved = onChange.mock.lastCall![0].elements;

    expect(moved[1].y).toBe(layout.elements[1]!.y - 100);
    expect(moved[0].y).toBe(layout.elements[0]!.y);
  });

  it('moves every slot together once the option is on', () => {
    const { layout, onChange } = setup();

    fireEvent.click(screen.getByLabelText('Mover todo el equipo junto'));
    drag(2, 40, -100);

    const moved = onChange.mock.lastCall![0].elements as typeof layout.elements;

    moved.forEach((element, index) => {
      expect(element.x).toBe(layout.elements[index]!.x + 40);
      expect(element.y).toBe(layout.elements[index]!.y - 100);
    });
  });

  it('keeps the group inside the canvas', () => {
    const { onChange } = setup();

    fireEvent.click(screen.getByLabelText('Mover todo el equipo junto'));
    drag(1, 5000, 0);

    const moved = onChange.mock.lastCall![0].elements as { x: number; width: number }[];

    expect(Math.max(...moved.map((element) => element.x + element.width))).toBe(1920);
  });
});
