/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RunApiError } from '../api/runs.api';
import { getRunBadges, setRunBadge, type RunBadge, type RunBadgesState } from './badges.api';
import { RunBadgesPanel } from './RunBadgesPanel';

vi.mock('./badges.api', () => ({
  getRunBadges: vi.fn(),
  setRunBadge: vi.fn(),
}));

const runId = '550e8400-e29b-41d4-a716-446655440000';

function badge(overrides: Partial<RunBadge> = {}): RunBadge {
  return {
    key: 'kanto-boulder',
    region: 'kanto',
    name: 'Medalla Roca',
    leader: 'Brock',
    colors: { primary: '#9e8f7a', secondary: '#5d4b3a' },
    imageUrl: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/badges/1.png',
    levelCap: 16,
    obtained: false,
    obtainedAt: null,
    ...overrides,
  };
}

function configured(badges: RunBadge[]): RunBadgesState {
  return { configured: true, gameId: 'red', levelCapIncrease: 10, badges };
}

beforeEach(() => {
  vi.mocked(getRunBadges).mockResolvedValue(configured([badge()]));
  vi.mocked(setRunBadge).mockResolvedValue({ obtainedAt: '2026-11-28T12:00:00.000Z' });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('RunBadgesPanel', () => {
  it('asks for a configuration when the run has none', async () => {
    vi.mocked(getRunBadges).mockResolvedValue({ configured: false, badges: [] });

    render(<RunBadgesPanel runId={runId} />);

    expect(
      await screen.findByText(/Elegí el juego de la partida en la configuración/),
    ).toBeTruthy();
  });

  it('does not ask a collaborator to open a configuration they cannot reach', async () => {
    vi.mocked(getRunBadges).mockResolvedValue({ configured: false, badges: [] });

    render(<RunBadgesPanel runId={runId} isOwner={false} />);

    expect(
      await screen.findByText(/El dueño de la partida todavía no eligió el juego/),
    ).toBeTruthy();
    expect(screen.queryByText(/Elegí el juego de la partida en la configuración/)).toBeNull();
  });

  it('says when the game has no badges yet', async () => {
    vi.mocked(getRunBadges).mockResolvedValue(configured([]));

    render(<RunBadgesPanel runId={runId} />);

    expect(await screen.findByText('Este juego todavía no tiene medallas cargadas.')).toBeTruthy();
  });

  it('shows each badge with its level cap, with its name and leader', async () => {
    render(<RunBadgesPanel runId={runId} />);

    const button = await screen.findByRole('button', {
      name: 'Medalla Roca, líder Brock, tope Nv. 16',
    });

    expect(button.textContent).toContain('Nv. 16');
    expect(button.getAttribute('aria-pressed')).toBe('false');
  });

  it('marks a badge as obtained and sends it to the API', async () => {
    render(<RunBadgesPanel runId={runId} />);

    const button = await screen.findByRole('button', { name: /Medalla Roca/ });

    fireEvent.click(button);

    await waitFor(() => {
      expect(setRunBadge).toHaveBeenCalledWith(runId, 'kanto-boulder', true);
    });

    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Todas las medallas de este juego están marcadas.')).toBeTruthy();
  });

  it('reverts the badge and explains the error when saving fails', async () => {
    vi.mocked(setRunBadge).mockRejectedValue(new RunApiError('Server error', 500));

    render(<RunBadgesPanel runId={runId} />);

    const button = await screen.findByRole('button', { name: /Medalla Roca/ });

    fireEvent.click(button);

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'No pudimos guardar la medalla. Intentá nuevamente.',
    );
    expect(button.getAttribute('aria-pressed')).toBe('false');
  });

  it('reads the saved badges again when the result is unknown, without resending', async () => {
    vi.mocked(setRunBadge).mockRejectedValue(
      new RunApiError('Unknown', 500, 'WRITE_OUTCOME_UNKNOWN'),
    );
    vi.mocked(getRunBadges)
      .mockResolvedValueOnce(configured([badge()]))
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(configured([badge({ obtained: true })]));

    render(<RunBadgesPanel runId={runId} />);

    const button = await screen.findByRole('button', { name: /Medalla Roca/ });

    fireEvent.click(button);

    // Sin poder consultar, no se puede repetir.
    const recheck = await screen.findByRole('button', { name: 'Volver a consultar' });
    expect(button).toHaveProperty('disabled', true);

    fireEvent.click(recheck);

    expect(await screen.findByText(/son las que figuran guardadas ahora/)).toBeTruthy();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button).toHaveProperty('disabled', false);
    expect(setRunBadge).toHaveBeenCalledTimes(1);
  });

  it('reads again when a second badge ends unconfirmed during the first check', async () => {
    const unknown = new RunApiError('Unknown', 0, 'WRITE_OUTCOME_UNKNOWN');
    const cascade = (obtained = false) =>
      badge({ key: 'kanto-cascade', name: 'Medalla Cascada', obtained });
    let failSecond = () => {};
    let answerFirstCheck = () => {};

    vi.mocked(setRunBadge)
      .mockRejectedValueOnce(unknown)
      .mockReturnValueOnce(new Promise((_, reject) => (failSecond = () => reject(unknown))));
    vi.mocked(getRunBadges)
      .mockResolvedValueOnce(configured([badge(), cascade()]))
      .mockReturnValueOnce(
        new Promise((resolve) => {
          answerFirstCheck = () => resolve(configured([badge({ obtained: true }), cascade()]));
        }),
      )
      .mockResolvedValueOnce(configured([badge({ obtained: true }), cascade(true)]));

    render(<RunBadgesPanel runId={runId} />);

    const second = await screen.findByRole('button', { name: /Medalla Cascada/ });

    fireEvent.click(screen.getByRole('button', { name: /Medalla Roca/ }));
    fireEvent.click(second);
    await screen.findByText(/Estamos consultando/);
    failSecond();
    await Promise.resolve();
    answerFirstCheck();

    expect(await screen.findByText(/son las que figuran guardadas ahora/)).toBeTruthy();
    expect(second.getAttribute('aria-pressed')).toBe('true');
    expect(getRunBadges).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['DATABASE_BUSY', /base de datos está ocupada y no se guardó nada/],
    ['WRITES_PAUSED', /cambios están pausados temporalmente y no se guardó nada/],
  ])('explains %s and reverts the badge', async (code, message) => {
    vi.mocked(setRunBadge).mockRejectedValue(new RunApiError('Unavailable', 503, code));

    render(<RunBadgesPanel runId={runId} />);

    const button = await screen.findByRole('button', { name: /Medalla Roca/ });

    fireEvent.click(button);

    expect(await screen.findByText(message)).toBeTruthy();
    expect(button.getAttribute('aria-pressed')).toBe('false');
  });

  it('does not title the group when the game has a single region', async () => {
    render(<RunBadgesPanel runId={runId} />);

    await screen.findByRole('button', { name: /Medalla Roca/ });

    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
  });

  it('groups the badges by region, in order, when the game has two', async () => {
    vi.mocked(getRunBadges).mockResolvedValue(
      configured([
        badge({ key: 'johto-zephyr', region: 'johto', name: 'Medalla Céfiro', leader: 'Falkner' }),
        badge({ key: 'kanto-boulder', region: 'kanto', name: 'Medalla Roca', leader: 'Brock' }),
      ]),
    );

    render(<RunBadgesPanel runId={runId} />);

    await screen.findByRole('button', { name: /Medalla Céfiro/ });

    const titles = screen.getAllByRole('heading', { level: 3 }).map((item) => item.textContent);

    expect(titles).toEqual(['Johto', 'Kanto']);
  });

  it('warns when the team is above the next level cap', async () => {
    render(<RunBadgesPanel runId={runId} highestTeamLevel={20} />);

    expect(
      await screen.findByText(/Tu equipo llega al Nv. 20, por encima del tope de Brock/),
    ).toBeTruthy();
  });

  it('does not warn when the team stays within the cap', async () => {
    render(<RunBadgesPanel runId={runId} highestTeamLevel={16} />);

    await screen.findByRole('button', { name: /Medalla Roca/ });

    expect(screen.queryByText(/por encima del tope/)).toBeNull();
  });

  it('follows the team level as it changes, without reloading', async () => {
    const { rerender } = render(<RunBadgesPanel runId={runId} highestTeamLevel={10} />);

    await screen.findByRole('button', { name: /Medalla Roca/ });

    expect(screen.queryByText(/por encima del tope/)).toBeNull();

    rerender(<RunBadgesPanel runId={runId} highestTeamLevel={20} />);

    expect(screen.getByText(/Tu equipo llega al Nv. 20/)).toBeTruthy();

    rerender(<RunBadgesPanel runId={runId} highestTeamLevel={14} />);

    expect(screen.queryByText(/por encima del tope/)).toBeNull();
    expect(getRunBadges).toHaveBeenCalledTimes(1);
  });

  it('does not warn when every badge is already marked', async () => {
    vi.mocked(getRunBadges).mockResolvedValue(
      configured([badge({ obtained: true, obtainedAt: '2026-11-28T12:00:00.000Z' })]),
    );

    render(<RunBadgesPanel runId={runId} highestTeamLevel={40} />);

    await screen.findByRole('button', { name: /Medalla Roca/ });

    expect(screen.queryByText(/por encima del tope/)).toBeNull();
  });

  it('does not warn without a team level', async () => {
    render(<RunBadgesPanel runId={runId} />);

    await screen.findByRole('button', { name: /Medalla Roca/ });

    expect(screen.queryByText(/por encima del tope/)).toBeNull();
  });

  it('shows a badge someone else marked as soon as the refresh key changes', async () => {
    const { rerender } = render(<RunBadgesPanel runId={runId} refreshKey={0} />);

    const button = await screen.findByRole('button', { name: /Medalla Roca/ });

    expect(button.getAttribute('aria-pressed')).toBe('false');

    vi.mocked(getRunBadges).mockResolvedValue(
      configured([badge({ obtained: true, obtainedAt: '2026-11-28T12:00:00.000Z' })]),
    );

    rerender(<RunBadgesPanel runId={runId} refreshKey={1} />);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Medalla Roca/ }).getAttribute('aria-pressed'),
      ).toBe('true');
    });

    expect(screen.queryByText('Cargando medallas...')).toBeNull();
  });

  it('keeps the badges on screen when a background refresh fails', async () => {
    const { rerender } = render(<RunBadgesPanel runId={runId} refreshKey={0} />);

    await screen.findByRole('button', { name: /Medalla Roca/ });

    vi.mocked(getRunBadges).mockRejectedValue(new RunApiError('Server error', 500));

    rerender(<RunBadgesPanel runId={runId} refreshKey={1} />);

    await waitFor(() => {
      expect(getRunBadges).toHaveBeenCalledTimes(2);
    });

    expect(screen.queryByText('No pudimos cargar las medallas.')).toBeNull();
    expect(screen.getByRole('button', { name: /Medalla Roca/ })).toBeDefined();
  });

  it('asks to sign in when the session has expired', async () => {
    vi.mocked(getRunBadges).mockRejectedValue(new RunApiError('Unauthorized', 401));

    render(<RunBadgesPanel runId={runId} />);

    expect(await screen.findByText('Necesitás iniciar sesión para ver las medallas.')).toBeTruthy();
  });
});

describe('RunBadgesPanel league', () => {
  it('lists every league member with its level cap, champion last', async () => {
    vi.mocked(getRunBadges).mockResolvedValue({
      configured: true,
      gameId: 'red',
      levelCapIncrease: 10,
      badges: [badge()],
      league: [
        { name: 'Lorelei', role: 'elite', levelCap: 62 },
        { name: 'Blue', role: 'champion', levelCap: 72 },
      ],
    });

    render(<RunBadgesPanel runId={runId} />);

    expect(await screen.findByText('Liga Pokémon')).toBeTruthy();
    expect(screen.getByText('Lorelei')).toBeTruthy();
    expect(screen.getByText('Campeón')).toBeTruthy();
    expect(screen.getByText('Nv. 72')).toBeTruthy();
  });

  it('omits the league when the response does not include it', async () => {
    render(<RunBadgesPanel runId={runId} />);

    await screen.findByText(/Próximo tope/);
    expect(screen.queryByText('Liga Pokémon')).toBeNull();
  });
});
