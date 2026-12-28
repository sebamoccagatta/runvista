/**
 * @vitest-environment jsdom
 */

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { listRunPokemon, type RunPokemon } from './pokemon.api';
import { RunPokemonPanel } from './RunPokemonPanel';

vi.mock('./TeamPublicationStatus', () => ({ TeamPublicationStatus: () => null }));

vi.mock('./pokemon.api', () => ({
  listRunPokemon: vi.fn(),
  moveRunPokemon: vi.fn(),
  getPokemonErrorMessage: vi.fn(() => 'No pudimos completar la operación.'),
}));

vi.mock('./CreatePokemonForm', () => ({
  CreatePokemonForm: () => null,
}));

const runId = '550e8400-e29b-41d4-a716-446655440000';

const pikachu: RunPokemon = {
  id: '660e8400-e29b-41d4-a716-446655440000',
  runId,
  speciesId: 25,
  nickname: 'Rayo',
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

beforeEach(() => {
  vi.mocked(listRunPokemon).mockReset();
  vi.mocked(listRunPokemon).mockResolvedValue([pikachu]);
});

afterEach(() => {
  cleanup();
});

describe('RunPokemonPanel live updates', () => {
  it('shows what someone else did as soon as the refresh key changes', async () => {
    const { rerender } = render(
      <RunPokemonPanel tab="team" onTabChange={vi.fn()} runId={runId} refreshKey={0} />,
    );

    expect(await screen.findByText('Rayo')).toBeDefined();
    expect(screen.getByRole('tab', { name: 'Caja 0' })).toBeDefined();

    vi.mocked(listRunPokemon).mockResolvedValue([pikachu, greninja]);

    rerender(<RunPokemonPanel tab="team" onTabChange={vi.fn()} runId={runId} refreshKey={1} />);

    expect(await screen.findByRole('tab', { name: 'Caja 1' })).toBeDefined();
    expect(listRunPokemon).toHaveBeenCalledTimes(2);
  });

  it('refreshes without going back to the loading state', async () => {
    const { rerender } = render(
      <RunPokemonPanel tab="team" onTabChange={vi.fn()} runId={runId} refreshKey={0} />,
    );

    await screen.findByText('Rayo');

    vi.mocked(listRunPokemon).mockReturnValue(new Promise(() => undefined));

    rerender(<RunPokemonPanel tab="team" onTabChange={vi.fn()} runId={runId} refreshKey={1} />);

    expect(screen.queryByText('Cargando Pokémon...')).toBeNull();
    expect(screen.getByText('Rayo')).toBeDefined();
  });

  it('keeps what is on screen when a background refresh fails', async () => {
    const { rerender } = render(
      <RunPokemonPanel tab="team" onTabChange={vi.fn()} runId={runId} refreshKey={0} />,
    );

    await screen.findByText('Rayo');

    vi.mocked(listRunPokemon).mockRejectedValue(new Error('network'));

    rerender(<RunPokemonPanel tab="team" onTabChange={vi.fn()} runId={runId} refreshKey={1} />);

    await waitFor(() => {
      expect(listRunPokemon).toHaveBeenCalledTimes(2);
    });

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Rayo')).toBeDefined();
  });

  it('still reports an error when the first load fails', async () => {
    vi.mocked(listRunPokemon).mockRejectedValue(new Error('network'));

    render(<RunPokemonPanel tab="team" onTabChange={vi.fn()} runId={runId} refreshKey={0} />);

    expect(await screen.findByRole('alert')).toBeDefined();
  });

  it('does not reload when nothing changed', async () => {
    const { rerender } = render(
      <RunPokemonPanel tab="team" onTabChange={vi.fn()} runId={runId} refreshKey={0} />,
    );

    await screen.findByText('Rayo');

    rerender(<RunPokemonPanel tab="team" onTabChange={vi.fn()} runId={runId} refreshKey={0} />);

    expect(listRunPokemon).toHaveBeenCalledTimes(1);
  });
});
