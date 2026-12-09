/**
 * @vitest-environment jsdom
 */

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { OverlayBadge } from '../badges/badges.api';
import { OverlayRenderer } from './OverlayRenderer';
import { createDefaultOverlayLayout } from './overlay.api';

afterEach(() => {
  cleanup();
});

const pokemon = (nickname: string) => ({
  speciesId: 25,
  pokemonId: null,
  nickname,
  level: 20,
  isShiny: false,
  teamSlot: 1,
});

describe('OverlayRenderer long nicknames', () => {
  it('keeps short nicknames at the configured size', () => {
    render(<OverlayRenderer layout={createDefaultOverlayLayout()} pokemon={[pokemon('Pika')]} />);

    expect(screen.getByText('Pika').style.fontSize).toBe('36px');
  });

  it('shrinks a long nickname instead of wrapping it', () => {
    const name = 'Sir Fluffington Tercero';

    render(<OverlayRenderer layout={createDefaultOverlayLayout()} pokemon={[pokemon(name)]} />);

    const text = screen.getByText(name);
    const label = text.parentElement as HTMLElement;

    expect(parseInt(text.style.fontSize, 10)).toBeLessThan(36);
    expect(label.className).toContain('whitespace-nowrap');
    expect(text.className).toContain('text-ellipsis');
  });

  it('keeps the same number of text lines whatever the nickname length', () => {
    render(
      <OverlayRenderer
        layout={createDefaultOverlayLayout()}
        pokemon={[pokemon('Sir Fluffington Tercero')]}
      />,
    );

    const label = screen.getByText('Sir Fluffington Tercero').parentElement as HTMLElement;

    // Nombre + nivel: el largo del apodo no agrega renglones que achiquen el sprite.
    expect(label.children).toHaveLength(2);
  });
});

describe('OverlayRenderer badges visibility', () => {
  it('draws a shadow only on obtained badges so they read on any background', () => {
    const layout = createDefaultOverlayLayout();
    layout.badges = { ...layout.badges, visible: true };

    const badges: OverlayBadge[] = [true, false].map((obtained, index) => ({
      key: String(index),
      name: `Medalla ${index}`,
      colors: { primary: '#ffffff', secondary: '#eeeeee' },
      imageUrl: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/badges/1.png',
      obtained,
    }));

    render(<OverlayRenderer layout={layout} pokemon={[]} badges={badges} />);

    const icons = screen
      .getByLabelText('Medallas')
      .querySelectorAll<HTMLElement>('[data-badge-obtained]');

    expect(icons).toHaveLength(2);

    expect(icons[0]!.style.filter).toContain('drop-shadow');

    // La pendiente sigue apagada y sin sombra.
    expect(icons[1]!.style.filter).toContain('grayscale');
    expect(icons[1]!.style.filter).not.toContain('drop-shadow');
  });
});
