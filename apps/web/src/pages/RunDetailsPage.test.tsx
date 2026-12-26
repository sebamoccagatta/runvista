/**
 * @vitest-environment jsdom
 */

import type { ReactNode } from 'react';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { MemoryRouter, Route, Routes } from 'react-router';

import { getRun, RunApiError } from '../runs/api/runs.api';
import { getRunBadges } from '../runs/badges/badges.api';
import { leaveRun } from '../runs/collaborators/collaborators.api';

import type { Run } from '../runs/types';

import { RunDetailsPage } from './RunDetailsPage';

vi.mock('../runs/api/runs.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runs/api/runs.api')>();

  return {
    ...actual,
    getRun: vi.fn(),
  };
});

vi.mock('../runs/configuration/RunConfigurationPanel', () => ({
  RunConfigurationPanel: ({ onSaved }: { onSaved?: () => void }) => (
    <section>
      <h3>Configuración</h3>

      <button type="button" onClick={() => onSaved?.()}>
        Simular configuración guardada
      </button>
    </section>
  ),
}));

vi.mock('../runs/pokemon/RunPokemonPanel', () => ({
  RunPokemonPanel: ({
    runId,
    onPokemonChange,
    afterTeam,
  }: {
    runId: string;
    afterTeam?: ReactNode;
    onPokemonChange?: (pokemon: { status: string; level: number }[]) => void;
  }) => (
    <section aria-label="Panel Pokémon" data-run-id={runId}>
      <h2>Pokémon de la partida</h2>

      <button type="button" onClick={() => onPokemonChange?.([{ status: 'TEAM', level: 20 }])}>
        Subir equipo a Nv. 20
      </button>
      {afterTeam}
    </section>
  ),
}));

vi.mock('../runs/badges/badges.api', () => ({
  getRunBadges: vi.fn(),
  setRunBadge: vi.fn(),
}));

vi.mock('../runs/collaborators/CollaboratorsPanel', () => ({
  CollaboratorsPanel: () => (
    <section>
      <h3>Colaboradores</h3>
    </section>
  ),
}));

vi.mock('../runs/collaborators/collaborators.api', () => ({
  leaveRun: vi.fn(),
}));

const run: Run = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  ownerId: '650e8400-e29b-41d4-a716-446655440000',
  title: 'Pokémon Y',
  description: 'Randomlocke de sexta generación',
  status: 'ACTIVE',
  createdAt: '2026-11-21T20:00:00.000Z',
  updatedAt: '2026-11-22T01:00:00.000Z',
};

function renderDetails(path = `/app/runs/${run.id}`) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/app/runs/:id" element={<RunDetailsPage />} />

        <Route path="/app" element={<div>Dashboard de prueba</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getRun).mockResolvedValue(run);
  vi.mocked(getRunBadges).mockResolvedValue({ configured: false, badges: [] });
});

afterEach(() => {
  cleanup();
});

describe('RunDetailsPage', () => {
  it('shows a loading state initially', () => {
    renderDetails();

    expect(
      screen.getByRole('status', {
        name: 'Cargando detalle de partida',
      }),
    ).toBeDefined();
  });

  it('loads the selected run by its ID', async () => {
    renderDetails();

    expect(
      await screen.findByRole('heading', {
        name: 'Pokémon Y',
      }),
    ).toBeDefined();

    expect(getRun).toHaveBeenCalledWith(run.id, expect.any(AbortSignal));

    expect(screen.getByText('Randomlocke de sexta generación')).toBeDefined();

    expect(screen.getByText('En curso')).toBeDefined();
  });

  it('renders configuration and pending modules', async () => {
    renderDetails();

    await screen.findByRole('heading', {
      name: 'Pokémon Y',
    });

    for (const title of ['Configuración', 'Medallas', 'Capturas']) {
      expect(
        screen.getByRole('heading', {
          name: title,
        }),
      ).toBeDefined();
    }

    expect(screen.getAllByText('Próximamente')).toHaveLength(1);
  });

  it('updates the level cap warning when the team changes, without reloading', async () => {
    vi.mocked(getRunBadges).mockResolvedValue({
      configured: true,
      gameId: 'red',
      levelCapIncrease: 0,
      badges: [
        {
          key: 'kanto-boulder',
          region: 'kanto',
          name: 'Medalla Roca',
          leader: 'Brock',
          colors: { primary: '#9e8f7a', secondary: '#5d4b3a' },
          imageUrl: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/badges/1.png',
          levelCap: 14,
          obtained: false,
          obtainedAt: null,
        },
      ],
    });

    renderDetails();

    await screen.findByRole('button', { name: /Medalla Roca/ });

    expect(screen.queryByText(/por encima del tope/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Subir equipo a Nv. 20' }));

    expect(await screen.findByText(/Tu equipo llega al Nv. 20/)).toBeDefined();
    expect(getRunBadges).toHaveBeenCalledTimes(1);
  });

  it('reloads the badges after saving the configuration, without reloading the page', async () => {
    renderDetails();

    await screen.findByRole('heading', { name: 'Pokémon Y' });
    await screen.findByText(/Elegí el juego de la partida en la configuración/);

    expect(getRunBadges).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Simular configuración guardada' }));

    await waitFor(() => {
      expect(getRunBadges).toHaveBeenCalledTimes(2);
    });
  });

  it('renders the Pokemon panel for the selected run', async () => {
    renderDetails();

    await screen.findByRole('heading', {
      name: 'Pokémon Y',
    });

    const panel = screen.getByRole('region', {
      name: 'Panel Pokémon',
    });

    expect(panel.getAttribute('data-run-id')).toBe(run.id);

    expect(
      screen.getByRole('heading', {
        name: 'Pokémon de la partida',
      }),
    ).toBeDefined();
  });

  it('prioritizes the team and progress before administration', async () => {
    renderDetails();
    await screen.findByRole('heading', { name: 'Pokémon Y' });
    const headings = screen.getAllByRole('heading').map((heading) => heading.textContent);
    expect(headings.indexOf('Pokémon de la partida')).toBeLessThan(headings.indexOf('Medallas'));
    expect(headings.indexOf('Medallas')).toBeLessThan(headings.indexOf('Configuración'));
  });

  it('does not render Pokemon panel while loading', () => {
    vi.mocked(getRun).mockReturnValue(new Promise(() => {}));

    renderDetails();

    expect(
      screen.queryByRole('region', {
        name: 'Panel Pokémon',
      }),
    ).toBeNull();
  });

  it('shows the missing description fallback', async () => {
    vi.mocked(getRun).mockResolvedValue({
      ...run,
      description: null,
    });

    renderDetails();

    expect(
      await screen.findByText('Esta aventura todavía no tiene una descripción.'),
    ).toBeDefined();
  });

  it('shows authentication instructions on HTTP 401', async () => {
    vi.mocked(getRun).mockRejectedValue(new RunApiError('Unauthorized', 401));

    renderDetails();

    expect(await screen.findByText('Iniciá sesión para continuar')).toBeDefined();

    expect(
      screen
        .getByRole('link', {
          name: 'Iniciar con Twitch',
        })
        .getAttribute('href'),
    ).toBe('/api/auth/twitch/login');

    expect(
      screen.queryByRole('region', {
        name: 'Panel Pokémon',
      }),
    ).toBeNull();
  });

  it.each([400, 404])('shows not found for HTTP %i', async (status) => {
    vi.mocked(getRun).mockRejectedValue(new RunApiError('Not found', status));

    renderDetails();

    expect(
      await screen.findByRole('heading', {
        name: 'No encontramos esta partida',
      }),
    ).toBeDefined();
  });

  it('retries when loading fails', async () => {
    vi.mocked(getRun)
      .mockRejectedValueOnce(new RunApiError('Server error', 500))
      .mockResolvedValueOnce(run);

    renderDetails();

    expect(await screen.findByText('No pudimos cargar la partida')).toBeDefined();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Reintentar',
      }),
    );

    expect(
      await screen.findByRole('heading', {
        name: 'Pokémon Y',
      }),
    ).toBeDefined();
  });

  it('navigates back to the dashboard', async () => {
    renderDetails();

    await screen.findByRole('heading', {
      name: 'Pokémon Y',
    });

    fireEvent.click(
      screen.getByRole('link', {
        name: 'Mis partidas',
      }),
    );

    expect(await screen.findByText('Dashboard de prueba')).toBeDefined();
  });
});

describe('RunDetailsPage live connection', () => {
  class FakeEventSource {
    static readonly CLOSED = 2;
    static last: FakeEventSource | null = null;

    readyState = 1;
    private readonly listeners = new Map<string, () => void>();

    constructor() {
      FakeEventSource.last = this;
    }

    addEventListener(type: string, listener: () => void) {
      this.listeners.set(type, listener);
    }

    close() {
      this.readyState = FakeEventSource.CLOSED;
    }

    emit(type: string) {
      act(() => this.listeners.get(type)?.());
    }
  }

  // El canal se abre en un efecto, que React puede correr después de mostrar la partida: ver
  // el título en pantalla no garantiza que la conexión exista.
  async function openedSource(): Promise<FakeEventSource> {
    await waitFor(() => expect(FakeEventSource.last).not.toBeNull());

    return FakeEventSource.last!;
  }

  beforeEach(() => {
    // Sin esto, un test podría emitir sobre la conexión ya cerrada del anterior.
    FakeEventSource.last = null;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('warns while disconnected and refreshes the panels when the connection returns', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);

    renderDetails();

    await screen.findByRole('heading', { name: 'Pokémon Y' });

    const source = await openedSource();

    source.emit('connected');
    expect(screen.queryByText('Reconectando...')).toBeNull();

    const loads = vi.mocked(getRunBadges).mock.calls.length;

    source.readyState = 0;
    source.emit('error');
    expect(screen.getByText('Reconectando...')).toBeDefined();

    // La partida sigue en pantalla: es un corte, no una pérdida de acceso.
    expect(screen.getByRole('heading', { name: 'Pokémon Y' })).toBeDefined();

    source.emit('connected');
    expect(screen.queryByText('Reconectando...')).toBeNull();
    await waitFor(() => expect(getRunBadges).toHaveBeenCalledTimes(loads + 1));
  });

  it('shows the run as unavailable, without a connection warning, when access is lost', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.mocked(getRun)
      .mockResolvedValueOnce(run)
      .mockRejectedValue(new RunApiError('Not found', 404));

    renderDetails();

    await screen.findByRole('heading', { name: 'Pokémon Y' });
    (await openedSource()).emit('access-revoked');

    expect(
      await screen.findByRole('heading', { name: 'No encontramos esta partida' }),
    ).toBeDefined();
    expect(screen.queryByText(/Reconectando|Sin sincronización/)).toBeNull();
  });
});

describe('RunDetailsPage by role', () => {
  const collaboratorRun: Run = { ...run, role: 'COLLABORATOR' };

  it('gives the owner every panel', async () => {
    renderDetails();

    await screen.findByRole('heading', { name: 'Pokémon Y' });

    expect(screen.getByRole('heading', { name: 'Configuración' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Colaboradores' })).toBeDefined();
    expect(screen.getByRole('link', { name: /Administrar overlays/ })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Capturas' })).toBeDefined();
    expect(screen.queryByText('Colaborás en esta partida')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Salir de esta partida' })).toBeNull();
  });

  it('shows a collaborator only what they can use', async () => {
    vi.mocked(getRun).mockResolvedValue(collaboratorRun);

    renderDetails();

    await screen.findByRole('heading', { name: 'Pokémon Y' });

    expect(screen.getByText('Colaborás en esta partida')).toBeDefined();
    expect(screen.getByText(/Acá podés registrar Pokémon y marcar medallas/)).toBeDefined();

    expect(screen.queryByRole('heading', { name: 'Configuración' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Colaboradores' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Administrar overlays/ })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Capturas' })).toBeNull();

    expect(screen.getByRole('region', { name: 'Panel Pokémon' })).toBeDefined();
  });

  it('lets a collaborator leave, and goes back to their runs', async () => {
    vi.mocked(getRun).mockResolvedValue(collaboratorRun);
    vi.mocked(leaveRun).mockResolvedValue(undefined);
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    renderDetails();

    fireEvent.click(await screen.findByRole('button', { name: 'Salir de esta partida' }));

    expect(await screen.findByText('Dashboard de prueba')).toBeDefined();
    expect(leaveRun).toHaveBeenCalledWith(run.id);
  });

  it('does not leave unless the collaborator confirms', async () => {
    vi.mocked(getRun).mockResolvedValue(collaboratorRun);
    vi.spyOn(window, 'confirm').mockReturnValue(false);

    renderDetails();

    fireEvent.click(await screen.findByRole('button', { name: 'Salir de esta partida' }));

    expect(leaveRun).not.toHaveBeenCalled();
    expect(screen.queryByText('Dashboard de prueba')).toBeNull();
  });

  it('tells the collaborator when leaving fails and stays on the run', async () => {
    vi.mocked(getRun).mockResolvedValue(collaboratorRun);
    vi.mocked(leaveRun).mockRejectedValue(new Error('network'));
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    renderDetails();

    fireEvent.click(await screen.findByRole('button', { name: 'Salir de esta partida' }));

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'No pudimos sacarte de la partida. Intentá nuevamente.',
    );
    expect(screen.getByRole('button', { name: 'Salir de esta partida' })).toBeDefined();
  });
});
