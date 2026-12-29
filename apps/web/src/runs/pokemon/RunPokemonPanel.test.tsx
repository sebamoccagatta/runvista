/**
 * @vitest-environment jsdom
 */

import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import {
  getPokemonErrorMessage,
  listRunPokemon,
  moveRunPokemon,
  type RunPokemon,
} from './pokemon.api';

import { RunApiError } from '../api/runs.api';
import { confirmSessionUser } from '../recovery/pending-creates';
import type { PokemonTab } from './pokemon-tabs';
import { RunPokemonPanel } from './RunPokemonPanel';

vi.mock('./TeamPublicationStatus', () => ({ TeamPublicationStatus: () => null }));

vi.mock('./pokemon.api', () => ({
  listRunPokemon: vi.fn(),
  moveRunPokemon: vi.fn(),
  getPokemonErrorMessage: vi.fn(() => 'No pudimos completar la operación.'),
}));

const runId = '550e8400-e29b-41d4-a716-446655440000';

const pikachu: RunPokemon = {
  id: '660e8400-e29b-41d4-a716-446655440000',
  runId,
  speciesId: 25,
  nickname: null,
  level: 25,
  isShiny: false,
  status: 'TEAM',
  teamSlot: 1,
  createdAt: '2026-11-23T12:00:00.000Z',
  updatedAt: '2026-11-23T12:00:00.000Z',
};

const greninja: RunPokemon = {
  ...pikachu,
  id: '770e8400-e29b-41d4-a716-446655440000',
  speciesId: 658,
  nickname: 'Ninja',
  level: 42,
  status: 'BOX',
  teamSlot: null,
};

vi.mock('./CreatePokemonForm', () => ({
  CreatePokemonForm: ({ onCreated }: { onCreated: (pokemon: RunPokemon) => void }) => (
    <button type="button" onClick={() => onCreated(greninja)}>
      Simular registro
    </button>
  ),
}));

beforeEach(() => {
  confirmSessionUser('11111111-1111-4111-8111-111111111111');
  vi.mocked(listRunPokemon).mockReset();
  vi.mocked(moveRunPokemon).mockReset();

  vi.mocked(listRunPokemon).mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
});

function Panel({ initialTab = 'team' }: { initialTab?: PokemonTab }) {
  const [tab, setTab] = useState(initialTab);

  return <RunPokemonPanel runId={runId} tab={tab} onTabChange={setTab} />;
}

describe('RunPokemonPanel', () => {
  it('shows the six empty team slots', async () => {
    render(<Panel />);

    expect(await screen.findByText('Posición 1 libre')).toBeDefined();
    expect(screen.getByText('Posición 6 libre')).toBeDefined();
    expect(screen.getByRole('tab', { name: 'Equipo 0 / 6', selected: true })).toBeDefined();
  });

  it('separates team, box and cemetery in tabs', async () => {
    vi.mocked(listRunPokemon).mockResolvedValue([pikachu, greninja]);

    render(<Panel />);

    const team = await screen.findByRole('tabpanel', { name: 'Equipo 1 / 6' });

    expect(within(team).getByRole('heading', { name: 'Pikachu' })).toBeDefined();
    expect(within(team).queryByText('Ninja')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Caja 1' }));

    const box = screen.getByRole('tabpanel', { name: 'Caja 1' });

    expect(within(box).getByText('Ninja')).toBeDefined();
    expect(within(box).queryByRole('heading', { name: 'Pikachu' })).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Cementerio 0' }));

    expect(screen.getByText('No hay Pokémon en el cementerio.')).toBeDefined();
    // Cambiar de pestaña no vuelve a pedir la lista.
    expect(listRunPokemon).toHaveBeenCalledTimes(1);
  });

  it('moves between tabs with the arrow keys', async () => {
    render(<Panel />);

    const team = await screen.findByRole('tab', { name: /^Equipo/ });

    team.focus();
    fireEvent.keyDown(team, { key: 'ArrowLeft' });

    const cemetery = screen.getByRole('tab', { name: /^Cementerio/, selected: true });

    expect(document.activeElement).toBe(cemetery);
  });

  it('adds a newly registered Pokemon and shows where it went', async () => {
    render(<Panel />);

    fireEvent.click(await screen.findByRole('button', { name: 'Registrar Pokémon' }));

    const dialog = screen.getByRole('dialog', { name: 'Registrar Pokémon' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Simular registro' }));

    const box = screen.getByRole('tabpanel', { name: 'Caja 1' });

    expect(within(box).getByText('Ninja')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('moves a Pokemon from box into the team', async () => {
    vi.mocked(listRunPokemon).mockResolvedValue([greninja]);
    vi.mocked(moveRunPokemon).mockResolvedValue({ ...greninja, status: 'TEAM', teamSlot: 2 });

    render(<Panel initialTab="box" />);

    fireEvent.change(await screen.findByRole('combobox', { name: 'Mover Ninja' }), {
      target: { value: 'TEAM:2' },
    });

    await waitFor(() => {
      expect(moveRunPokemon).toHaveBeenCalledWith(runId, greninja.id, {
        status: 'TEAM',
        teamSlot: 2,
      });
    });

    fireEvent.click(await screen.findByRole('tab', { name: 'Equipo 1 / 6' }));

    expect(screen.getByText('Ninja')).toBeDefined();
  });

  it('prevents moving to an occupied team slot', async () => {
    vi.mocked(listRunPokemon).mockResolvedValue([pikachu, greninja]);

    render(<Panel initialTab="box" />);

    const selector = await screen.findByRole('combobox', { name: 'Mover Ninja' });

    const slotOne = within(selector).getByRole('option', { name: 'Equipo · Posición 1' });

    expect(slotOne).toHaveProperty('disabled', true);
  });

  it('displays errors without losing loaded Pokemon', async () => {
    vi.mocked(listRunPokemon).mockResolvedValue([greninja]);
    vi.mocked(moveRunPokemon).mockRejectedValue(new Error('Conflict'));
    vi.mocked(getPokemonErrorMessage).mockReturnValue('Esa posición del equipo ya está ocupada.');

    render(<Panel initialTab="box" />);

    fireEvent.change(await screen.findByRole('combobox', { name: 'Mover Ninja' }), {
      target: { value: 'TEAM:1' },
    });

    expect(await screen.findByText('Esa posición del equipo ya está ocupada.')).toBeDefined();
    expect(screen.getByText('Ninja')).toBeDefined();
  });

  it('blocks moving until the list is read again when the result is unknown', async () => {
    vi.mocked(listRunPokemon)
      .mockResolvedValueOnce([greninja])
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce([{ ...greninja, status: 'TEAM', teamSlot: 1 }]);
    vi.mocked(moveRunPokemon).mockRejectedValue(
      new RunApiError('Unknown', 500, 'WRITE_OUTCOME_UNKNOWN'),
    );

    render(<Panel initialTab="box" />);

    const selector = await screen.findByRole('combobox', { name: 'Mover Ninja' });

    fireEvent.change(selector, { target: { value: 'TEAM:1' } });

    const recheck = await screen.findByRole('button', { name: 'Volver a consultar' });

    expect(selector).toHaveProperty('disabled', true);

    fireEvent.click(recheck);

    expect(await screen.findByText(/Ya actualizamos la lista/)).toBeDefined();
    expect(screen.getByRole('tab', { name: 'Equipo 1 / 6' })).toBeDefined();
    expect(moveRunPokemon).toHaveBeenCalledTimes(1);
  });
});
