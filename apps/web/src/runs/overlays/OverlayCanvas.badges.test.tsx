/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OverlayCanvas } from './OverlayCanvas';
import { createDefaultOverlayLayout, type OverlayLayout } from './overlay.api';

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

function renderCanvas(layout: OverlayLayout, onChange = vi.fn()) {
  render(
    <OverlayCanvas
      layout={layout}
      pokemon={[]}
      selectedSlot={1}
      onSelectSlot={vi.fn()}
      onChange={onChange}
    />,
  );

  return onChange;
}

describe('OverlayCanvas badges block', () => {
  it('is not drawn while hidden, which is the default', () => {
    renderCanvas(createDefaultOverlayLayout());

    expect(screen.queryByLabelText('Bloque de medallas')).toBeNull();
  });

  it('is drawn where the layout puts it when visible', () => {
    const layout = createDefaultOverlayLayout();
    layout.badges = { visible: true, x: 192, y: 108, width: 960, height: 108 };

    renderCanvas(layout);

    const block = screen.getByLabelText('Bloque de medallas') as HTMLElement;

    expect(block.style.left).toBe('10%');
    expect(block.style.top).toBe('10%');
    expect(block.style.width).toBe('50%');
  });

  it('moves the block when it is dragged, leaving the Pokémon untouched', () => {
    const layout = createDefaultOverlayLayout();
    layout.badges = { visible: true, x: 120, y: 40, width: 800, height: 120 };

    const onChange = renderCanvas(layout);

    const block = screen.getByLabelText('Bloque de medallas');
    const canvas = screen.getByLabelText('Lienzo del overlay');

    fireEvent.pointerDown(block, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 160, clientY: 130 });

    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        badges: expect.objectContaining({ x: 180, y: 70, width: 800, height: 120 }),
        elements: layout.elements,
      }),
    );
  });

  it('resizes the block up to the full width of the canvas', () => {
    const layout = createDefaultOverlayLayout();
    layout.badges = { visible: true, x: 120, y: 40, width: 800, height: 120 };

    const onChange = renderCanvas(layout);

    const handle = screen.getByRole('button', { name: 'Redimensionar medallas' });
    const canvas = screen.getByLabelText('Lienzo del overlay');

    fireEvent.pointerDown(handle, {
      pointerId: 2,
      pointerType: 'mouse',
      button: 0,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: 2000, clientY: 0 });

    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        badges: expect.objectContaining({ width: 1800 }),
      }),
    );
  });
});
