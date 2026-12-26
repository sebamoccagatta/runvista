/**
 * @vitest-environment jsdom
 */

import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { OverlayRenderer, type OverlayTeamPokemon } from './OverlayRenderer';
import { createDefaultOverlayLayout } from './overlay.api';

afterEach(() => {
  cleanup();
});

function member(overrides: Partial<OverlayTeamPokemon> = {}): OverlayTeamPokemon {
  return {
    speciesId: 25,
    pokemonId: null,
    nickname: 'Pika',
    level: 20,
    isShiny: false,
    teamSlot: 1,
    ...overrides,
  };
}

function itemIcons(container: HTMLElement) {
  return container.querySelectorAll<HTMLImageElement>('img[src*="/items/"]');
}

describe('OverlayRenderer held item icon', () => {
  it('draws the item icon in the card corner', () => {
    const { container } = render(
      <OverlayRenderer
        layout={createDefaultOverlayLayout()}
        pokemon={[member({ heldItem: 'leftovers' })]}
      />,
    );

    const icons = itemIcons(container);

    expect(icons).toHaveLength(1);
    expect(icons[0]!.src).toContain('/items/leftovers.png');
    expect(icons[0]!.style.top).toBe('4px');
    expect(icons[0]!.style.right).toBe('4px');
  });

  it('draws nothing when the Pokémon holds no item', () => {
    const { container } = render(
      <OverlayRenderer layout={createDefaultOverlayLayout()} pokemon={[member()]} />,
    );

    expect(itemIcons(container)).toHaveLength(0);
  });

  it('draws the rest of the team when a key is not in the catalog', () => {
    const { container, getAllByText } = render(
      <OverlayRenderer
        layout={createDefaultOverlayLayout()}
        pokemon={[
          member({ heldItem: 'retired-item', pokeBall: 'retired-ball' }),
          member({ nickname: 'Chori', speciesId: 6, teamSlot: 2, heldItem: 'leftovers' }),
        ]}
      />,
    );

    expect(getAllByText('Pika')).toHaveLength(1);
    expect(getAllByText('Chori')).toHaveLength(1);
    expect(itemIcons(container)).toHaveLength(1);
    expect(container.innerHTML).not.toContain('retired');
  });

  it('hides the icon on a slot that turned off showItem', () => {
    const layout = createDefaultOverlayLayout();
    layout.elements[0]!.showItem = false;

    const { container } = render(
      <OverlayRenderer layout={layout} pokemon={[member({ heldItem: 'leftovers' })]} />,
    );

    expect(itemIcons(container)).toHaveLength(0);
  });

  it('places the icon in the chosen corner from the common style', () => {
    const layout = createDefaultOverlayLayout();
    layout.style.item = { corner: 'bottom-left', size: 30 };

    const { container } = render(
      <OverlayRenderer layout={layout} pokemon={[member({ heldItem: 'leftovers' })]} />,
    );

    const icon = itemIcons(container)[0];

    expect(icon!.style.bottom).toBe('4px');
    expect(icon!.style.left).toBe('4px');
  });
});
