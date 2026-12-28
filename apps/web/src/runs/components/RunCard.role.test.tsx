/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Run } from '../types';
import { RunCard } from './RunCard';

afterEach(() => {
  cleanup();
});

const run: Run = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  ownerId: '650e8400-e29b-41d4-a716-446655440000',
  title: 'Pokémon Y',
  description: null,
  status: 'ACTIVE',
  createdAt: '2026-11-21T20:00:00.000Z',
  updatedAt: '2026-11-22T01:00:00.000Z',
};

function renderCard(overrides: Partial<Run> = {}) {
  return render(
    <MemoryRouter>
      <RunCard run={{ ...run, ...overrides }} onEdit={vi.fn()} onDelete={vi.fn()} />
    </MemoryRouter>,
  );
}

const actions = () => screen.queryByRole('button', { name: 'Acciones de Pokémon Y' });

describe('RunCard by role', () => {
  it('gives the owner the edit and delete actions inside the menu', () => {
    renderCard({ role: 'OWNER' });
    fireEvent.click(actions()!);

    expect(screen.getByRole('menuitem', { name: 'Editar' })).toBeDefined();
    expect(screen.getByRole('menuitem', { name: 'Eliminar' })).toBeDefined();
    expect(screen.queryByText('Colaborás')).toBeNull();
  });

  it('treats a run without a role as the owner’s, as the API always did before', () => {
    renderCard();

    expect(actions()).not.toBeNull();
    expect(screen.queryByText('Colaborás')).toBeNull();
  });

  it('marks a shared run and hides the actions a collaborator cannot use', () => {
    renderCard({ role: 'COLLABORATOR' });

    expect(screen.getByText('Colaborás')).toBeDefined();
    expect(actions()).toBeNull();
  });

  it('still lets a collaborator open the run', () => {
    renderCard({ role: 'COLLABORATOR' });

    expect(screen.getByRole('link', { name: 'Abrir Pokémon Y' })).toBeDefined();
  });

  it('closes the menu with Escape or an outside press and returns the focus', () => {
    renderCard({ role: 'OWNER' });
    const trigger = actions()!;

    fireEvent.click(trigger);
    const edit = screen.getByRole('menuitem', { name: 'Editar' });
    expect(document.activeElement).toBe(edit);

    fireEvent.keyDown(edit, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Eliminar' }));

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
