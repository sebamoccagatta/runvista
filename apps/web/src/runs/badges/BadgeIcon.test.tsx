/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { BadgeIcon } from './BadgeIcon';

afterEach(() => {
  cleanup();
});

const colors = { primary: '#9e8f7a', secondary: '#5d4b3a' };
const imageUrl = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/badges/1.png';

function element(container: HTMLElement): HTMLElement {
  return container.querySelector('[data-badge-obtained]') as HTMLElement;
}

describe('BadgeIcon', () => {
  it('shows the real image of the badge', () => {
    const { container } = render(<BadgeIcon colors={colors} imageUrl={imageUrl} obtained />);

    const image = container.querySelector('img');

    expect(image?.getAttribute('src')).toBe(imageUrl);
    expect(container.querySelector('svg')).toBeNull();
  });

  it('draws the colored shield when the badge has no image', () => {
    const { container } = render(<BadgeIcon colors={colors} obtained />);

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg[data-badge-fallback]')).not.toBeNull();
  });

  it('falls back to the shield when the image fails to load', () => {
    const { container } = render(<BadgeIcon colors={colors} imageUrl={imageUrl} obtained />);

    fireEvent.error(container.querySelector('img') as HTMLImageElement);

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg[data-badge-fallback]')).not.toBeNull();
  });

  it('tries a different image again after a previous one failed', () => {
    const { container, rerender } = render(
      <BadgeIcon colors={colors} imageUrl={imageUrl} obtained />,
    );

    fireEvent.error(container.querySelector('img') as HTMLImageElement);

    rerender(
      <BadgeIcon
        colors={colors}
        imageUrl="https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/badges/2.png"
        obtained
      />,
    );

    expect(container.querySelector('img')).not.toBeNull();
  });

  it('dims a badge that has not been obtained, with the image or the shield', () => {
    const withImage = render(<BadgeIcon colors={colors} imageUrl={imageUrl} obtained={false} />);

    expect(element(withImage.container).style.filter).toContain('grayscale');
    expect(element(withImage.container).getAttribute('data-badge-obtained')).toBe('false');

    cleanup();

    const shield = render(<BadgeIcon colors={colors} obtained={false} />);

    expect(element(shield.container).style.filter).toContain('grayscale');
  });

  it('keeps the full color of an obtained badge', () => {
    const { container } = render(<BadgeIcon colors={colors} imageUrl={imageUrl} obtained />);

    expect(element(container).style.filter).toBe('');
    expect(element(container).getAttribute('data-badge-obtained')).toBe('true');
  });
});
