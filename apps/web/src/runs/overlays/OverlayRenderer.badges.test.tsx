/**
 * @vitest-environment jsdom
 */

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import type { OverlayBadge } from '../badges/badges.api';
import { createDefaultOverlayLayout, type OverlayLayout } from './overlay.api';
import { OverlayRenderer } from './OverlayRenderer';

afterEach(() => {
  cleanup();
});

function badge(key: string, obtained: boolean): OverlayBadge {
  return {
    key,
    name: `Medalla ${key}`,
    colors: { primary: '#9e8f7a', secondary: '#5d4b3a' },
    imageUrl: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/badges/1.png',
    obtained,
  };
}

function layout(options: { visible?: boolean; animations?: boolean } = {}): OverlayLayout {
  const value = createDefaultOverlayLayout();

  value.badges = { ...value.badges, visible: options.visible ?? true };
  value.animations = { enabled: options.animations ?? true };

  return value;
}

function icons(): HTMLElement[] {
  const row = screen.getByLabelText('Medallas');

  return Array.from(row.querySelectorAll<HTMLElement>('[data-badge-obtained]'));
}

describe('OverlayRenderer badges row', () => {
  it('draws nothing while the block is hidden, which is the default', () => {
    render(
      <OverlayRenderer
        layout={createDefaultOverlayLayout()}
        pokemon={[]}
        badges={[badge('a', true)]}
      />,
    );

    expect(screen.queryByLabelText('Medallas')).toBeNull();
  });

  it('draws nothing when the game has no badges', () => {
    render(<OverlayRenderer layout={layout()} pokemon={[]} badges={[]} />);

    expect(screen.queryByLabelText('Medallas')).toBeNull();
  });

  it('draws every badge, marking the obtained ones', () => {
    render(
      <OverlayRenderer
        layout={layout()}
        pokemon={[]}
        badges={[badge('a', true), badge('b', false)]}
      />,
    );

    expect(icons().map((icon) => icon.getAttribute('data-badge-obtained'))).toEqual([
      'true',
      'false',
    ]);
  });

  it('names each badge for the screen reader without showing text', () => {
    render(<OverlayRenderer layout={layout()} pokemon={[]} badges={[badge('a', true)]} />);

    expect(screen.getByTitle('Medalla a')).toBeTruthy();
    expect(screen.getByLabelText('Medallas').textContent).toBe('');
  });

  it('does not animate the badges it loads with', () => {
    render(<OverlayRenderer layout={layout()} pokemon={[]} badges={[badge('a', true)]} />);

    expect(document.querySelector('.runvista-badge-earned')).toBeNull();
  });

  it('animates a badge when it is obtained after loading', () => {
    const { rerender } = render(
      <OverlayRenderer
        layout={layout()}
        pokemon={[]}
        badges={[badge('a', false), badge('b', false)]}
      />,
    );

    rerender(
      <OverlayRenderer
        layout={layout()}
        pokemon={[]}
        badges={[badge('a', true), badge('b', false)]}
      />,
    );

    const animated = document.querySelectorAll('.runvista-badge-earned');

    expect(animated).toHaveLength(1);
    expect(
      animated[0]?.querySelector('[data-badge-obtained]')?.getAttribute('data-badge-obtained'),
    ).toBe('true');
  });

  it('does not animate a badge that is removed or unchanged', () => {
    const { rerender } = render(
      <OverlayRenderer layout={layout()} pokemon={[]} badges={[badge('a', true)]} />,
    );

    rerender(<OverlayRenderer layout={layout()} pokemon={[]} badges={[badge('a', true)]} />);

    expect(document.querySelector('.runvista-badge-earned')).toBeNull();
  });

  it('does not animate when animations are disabled', () => {
    const { rerender } = render(
      <OverlayRenderer
        layout={layout({ animations: false })}
        pokemon={[]}
        badges={[badge('a', false)]}
      />,
    );

    rerender(
      <OverlayRenderer
        layout={layout({ animations: false })}
        pokemon={[]}
        badges={[badge('a', true)]}
      />,
    );

    expect(document.querySelector('.runvista-badge-earned')).toBeNull();
  });
});
