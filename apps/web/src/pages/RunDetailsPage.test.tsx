/**
 * @vitest-environment jsdom
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import App from '../App';
import { deleteRun, getRun, RunApiError, updateRun } from '../runs/api/runs.api';
import { getRunBadges } from '../runs/badges/badges.api';
import { leaveRun, listCollaborators } from '../runs/collaborators/collaborators.api';
import { getRunConfiguration } from '../runs/configuration/configuration.api';
import { listRunOverlays } from '../runs/overlays/overlay.api';
import { listRunPokemon, type RunPokemon } from '../runs/pokemon/pokemon.api';
import type { Run } from '../runs/types';

vi.mock('./DashboardPage', () => ({ DashboardPage: () => <div>Dashboard de prueba</div> }));

vi.mock('../components/AuthControls', () => ({ AuthControls: () => null }));

vi.mock('../runs/api/runs.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../runs/api/runs.api')>()),
  getRun: vi.fn(),
  updateRun: vi.fn(),
  deleteRun: vi.fn(),
}));

vi.mock('../runs/configuration/configuration.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../runs/configuration/configuration.api')>()),
  getRunConfiguration: vi.fn(),
}));

vi.mock('../runs/badges/badges.api', () => ({ getRunBadges: vi.fn(), setRunBadge: vi.fn() }));

vi.mock('../runs/collaborators/collaborators.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../runs/collaborators/collaborators.api')>()),
  leaveRun: vi.fn(),
  listCollaborators: vi.fn(),
}));

vi.mock('../runs/pokemon/pokemon.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../runs/pokemon/pokemon.api')>()),
  listRunPokemon: vi.fn(),
}));

vi.mock('../runs/pokemon/publication.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../runs/pokemon/publication.api')>()),
  getTeamPublication: () => Promise.resolve(null),
}));

vi.mock('../runs/overlays/overlay.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../runs/overlays/overlay.api')>()),
  listRunOverlays: vi.fn(),
}));

class FakeEventSource {
  static readonly CLOSED = 2;
  static opened: FakeEventSource[] = [];

  readyState = 1;
  private readonly listeners = new Map<string, () => void>();

  constructor() {
    FakeEventSource.opened.push(this);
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

const run: Run = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  ownerId: '650e8400-e29b-41d4-a716-446655440000',
  title: 'Pokémon Y',
  description: 'Randomlocke de sexta generación',
  status: 'ACTIVE',
  role: 'OWNER',
  createdAt: '2026-11-21T20:00:00.000Z',
  updatedAt: '2026-11-22T01:00:00.000Z',
};

const collaboratorRun: Run = { ...run, role: 'COLLABORATOR' };

const base = `/app/runs/${run.id}`;

const boulder = {
  key: 'kanto-boulder',
  region: 'kanto',
  name: 'Medalla Roca',
  leader: 'Brock',
  colors: { primary: '#9e8f7a', secondary: '#5d4b3a' },
  imageUrl: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/badges/1.png',
  levelCap: 14,
  obtained: false,
  obtainedAt: null,
};

function Probe() {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <>
      <output data-testid="url">{location.pathname + location.search + location.hash}</output>
      <button type="button" onClick={() => navigate(-1)}>
        Atrás del navegador
      </button>
      <button
        type="button"
        onClick={() => navigate('/app/runs/750e8400-e29b-41d4-a716-446655440000')}
      >
        Ir a otra partida
      </button>
    </>
  );
}

function open(path = '') {
  return render(
    <MemoryRouter initialEntries={[`${base}${path}`]}>
      <App />
      <Probe />
    </MemoryRouter>,
  );
}

const url = () => screen.getByTestId('url').textContent;

/** La navegación lateral; la inferior repite los mismos destinos. */
const sidebar = () => screen.getByRole('navigation', { name: 'Tu aventura' });
const tools = () => screen.queryByRole('navigation', { name: 'Herramientas' });
const heading = (name: string) => screen.findByRole('heading', { level: 1, name });

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal('scrollTo', vi.fn());
  FakeEventSource.opened = [];
  window.localStorage.clear();

  vi.mocked(getRun).mockReset().mockResolvedValue(run);
  vi.mocked(updateRun).mockReset();
  vi.mocked(deleteRun).mockReset();
  vi.mocked(leaveRun).mockReset();
  vi.mocked(getRunBadges).mockReset().mockResolvedValue({ configured: false, badges: [] });
  vi.mocked(getRunConfiguration).mockReset().mockResolvedValue(null);
  vi.mocked(listCollaborators)
    .mockReset()
    .mockResolvedValue({ collaborators: [], invitations: [] });
  vi.mocked(listRunPokemon).mockReset().mockResolvedValue([]);
  vi.mocked(listRunOverlays).mockReset().mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('estudio: carga de la partida', () => {
  it('shows a loading state, without navigation or sections', () => {
    vi.mocked(getRun).mockReturnValue(new Promise(() => {}));

    open('/pokemon');

    expect(screen.getByRole('status', { name: 'Cargando detalle de partida' })).toBeDefined();
    expect(screen.queryByRole('navigation', { name: 'Tu aventura' })).toBeNull();
    expect(listRunPokemon).not.toHaveBeenCalled();
  });

  it('shows authentication instructions on HTTP 401', async () => {
    vi.mocked(getRun).mockRejectedValue(new RunApiError('Unauthorized', 401));

    open('/pokemon');

    await heading('Iniciá sesión para continuar');
    expect(screen.getByRole('link', { name: 'Iniciar con Twitch' }).getAttribute('href')).toBe(
      '/api/auth/twitch/login',
    );
    expect(listRunPokemon).not.toHaveBeenCalled();
  });

  it.each([400, 404])('shows not found for HTTP %i', async (status) => {
    vi.mocked(getRun).mockRejectedValue(new RunApiError('Not found', status));

    open();

    await heading('No encontramos esta partida');
  });

  it('retries when loading fails', async () => {
    vi.mocked(getRun)
      .mockRejectedValueOnce(new RunApiError('Server error', 500))
      .mockResolvedValueOnce(run);

    open();

    await heading('No pudimos cargar la partida');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    await heading('Pokémon Y');
  });

  it('goes back to the library', async () => {
    open();

    await heading('Pokémon Y');
    fireEvent.click(screen.getByRole('link', { name: 'Mis partidas' }));

    expect(await screen.findByText('Dashboard de prueba')).toBeDefined();
  });
});

describe('estudio: rutas', () => {
  it.each([
    ['', 'Pokémon Y'],
    ['/pokemon', 'Pokémon'],
    ['/progress', 'Progreso'],
    ['/overlays', 'Editor de overlays'],
    ['/settings', 'Configuración'],
    ['/collaborators', 'Colaboradores'],
  ])('opens %s directly', async (path, title) => {
    open(path);

    await heading(title);
    expect(url()).toBe(`${base}${path}`);
  });

  it('marks the open section and goes back through the history', async () => {
    open();

    await heading('Pokémon Y');
    fireEvent.click(within(sidebar()).getByRole('link', { name: 'Progreso' }));

    await heading('Progreso');
    expect(
      within(sidebar()).getByRole('link', { name: 'Progreso' }).getAttribute('aria-current'),
    ).toBe('page');
    expect(
      within(sidebar()).getByRole('link', { name: 'Resumen' }).getAttribute('aria-current'),
    ).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Atrás del navegador' }));

    await heading('Pokémon Y');
  });

  it('keeps the Pokemon tab in the URL', async () => {
    open('/pokemon?tab=cemetery');

    await screen.findByRole('tab', { name: 'Cementerio 0', selected: true });

    fireEvent.click(screen.getByRole('tab', { name: 'Caja 0' }));
    expect(url()).toBe(`${base}/pokemon?tab=box`);

    fireEvent.click(screen.getByRole('button', { name: 'Atrás del navegador' }));
    expect(screen.getByRole('tab', { name: 'Cementerio 0', selected: true })).toBeDefined();
  });

  it.each([
    ['#equipo-partida', '/pokemon'],
    ['#progreso-partida', '/progress'],
    ['#administracion-partida', '#administracion-partida'],
  ])('keeps the old anchor %s working', async (hash, expected) => {
    open(hash);

    await screen.findByRole('navigation', { name: 'Tu aventura' });
    expect(url()).toBe(`${base}${expected}`);
  });

  it('remembers the collapsed navigation', async () => {
    const { unmount } = open();

    await heading('Pokémon Y');
    fireEvent.click(screen.getByRole('button', { name: 'Contraer menú' }));
    unmount();
    open();

    expect(await screen.findByRole('button', { name: 'Expandir menú' })).toBeDefined();
    // Contraída, cada destino conserva su nombre.
    expect(within(sidebar()).getByRole('link', { name: 'Pokémon' })).toBeDefined();
  });
});

describe('estudio: conexión en vivo', () => {
  it('opens a single connection and loads the run once while changing sections', async () => {
    open();

    await heading('Pokémon Y');
    await waitFor(() => expect(FakeEventSource.opened).toHaveLength(1));

    for (const [name, title] of [
      ['Pokémon', 'Pokémon'],
      ['Progreso', 'Progreso'],
      ['Resumen', 'Pokémon Y'],
    ] as const) {
      fireEvent.click(within(sidebar()).getByRole('link', { name }));
      await heading(title);
    }

    for (const [name, title] of [
      ['Overlays', 'Editor de overlays'],
      ['Configuración', 'Configuración'],
      ['Colaboradores', 'Colaboradores'],
    ] as const) {
      fireEvent.click(within(tools()!).getByRole('link', { name }));
      await heading(title);
    }

    expect(FakeEventSource.opened).toHaveLength(1);
    expect(FakeEventSource.opened[0]!.readyState).not.toBe(FakeEventSource.CLOSED);
    expect(getRun).toHaveBeenCalledTimes(1);
  });

  it('warns while disconnected and refreshes the open section when it returns', async () => {
    open('/progress');

    await screen.findByText(/Elegí el juego de la partida/);
    await waitFor(() => expect(FakeEventSource.opened).toHaveLength(1));

    const source = FakeEventSource.opened[0]!;

    source.emit('connected');

    const loads = vi.mocked(getRunBadges).mock.calls.length;

    source.readyState = 0;
    source.emit('error');
    expect(screen.getByText('Reconectando...')).toBeDefined();
    await heading('Progreso');

    source.emit('connected');
    expect(screen.queryByText('Reconectando...')).toBeNull();
    await waitFor(() => expect(getRunBadges).toHaveBeenCalledTimes(loads + 1));
  });

  it('closes the connection when leaving the studio or opening another run', async () => {
    const other = { ...run, id: '750e8400-e29b-41d4-a716-446655440000', title: 'Otra partida' };

    vi.mocked(getRun).mockImplementation((id) => Promise.resolve(id === other.id ? other : run));
    open();

    await heading('Pokémon Y');
    await waitFor(() => expect(FakeEventSource.opened).toHaveLength(1));

    fireEvent.click(screen.getByRole('button', { name: 'Ir a otra partida' }));
    await heading('Otra partida');
    await waitFor(() => expect(FakeEventSource.opened).toHaveLength(2));
    expect(FakeEventSource.opened[0]!.readyState).toBe(FakeEventSource.CLOSED);

    fireEvent.click(screen.getByRole('link', { name: /Mis partidas/ }));
    await screen.findByText('Dashboard de prueba');
    expect(FakeEventSource.opened).toHaveLength(2);
    expect(FakeEventSource.opened[1]!.readyState).toBe(FakeEventSource.CLOSED);
  });

  it('shows the run as unavailable, without a connection warning, when access is lost', async () => {
    vi.mocked(getRun)
      .mockResolvedValueOnce(run)
      .mockRejectedValue(new RunApiError('Not found', 404));

    open();

    await heading('Pokémon Y');
    await waitFor(() => expect(FakeEventSource.opened).toHaveLength(1));
    FakeEventSource.opened[0]!.emit('access-revoked');

    await heading('No encontramos esta partida');
    expect(screen.queryByText(/Reconectando|Sin sincronización/)).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Tu aventura' })).toBeNull();
  });

  it('warns when the team is over the next cap, and follows its changes', async () => {
    const member = {
      id: 'a',
      runId: run.id,
      status: 'TEAM',
      level: 12,
    } as RunPokemon;

    vi.mocked(getRunBadges).mockResolvedValue({
      configured: true,
      gameId: 'red',
      levelCapIncrease: 0,
      badges: [boulder],
    });
    vi.mocked(listRunPokemon).mockResolvedValue([member]);

    open('/progress');

    await screen.findByRole('button', { name: /Medalla Roca/ });
    expect(screen.queryByText(/por encima del tope/)).toBeNull();

    vi.mocked(listRunPokemon).mockResolvedValue([{ ...member, level: 20 }]);
    FakeEventSource.opened[0]!.emit('pokemon-changed');

    expect(await screen.findByText(/Tu equipo llega al Nv. 20/)).toBeDefined();
    expect(getRunBadges).toHaveBeenCalledTimes(1);
  });
});

describe('estudio: permisos', () => {
  it('gives the owner the tools, also in the mobile menu', async () => {
    open();

    await heading('Pokémon Y');

    expect(
      within(tools()!)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Overlays', 'Configuración', 'Colaboradores']);
    expect(screen.queryByText('Colaborás en esta partida')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Salir de esta partida' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Más herramientas' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Configuración' }));

    await heading('Configuración');
  });

  it('shows a collaborator only what they can use', async () => {
    vi.mocked(getRun).mockResolvedValue(collaboratorRun);

    open();

    await heading('Pokémon Y');

    expect(screen.getByText('Colaborás en esta partida')).toBeDefined();
    expect(
      within(sidebar())
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Resumen', 'Pokémon', 'Progreso']);
    expect(tools()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Más herramientas' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Overlays/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Editar|Eliminar/ })).toBeNull();
    expect(getRunConfiguration).not.toHaveBeenCalled();
  });

  it.each(['/overlays', '/settings', '/collaborators'])(
    'does not mount %s for a collaborator, nor ask for its data',
    async (path) => {
      vi.mocked(getRun).mockResolvedValue(collaboratorRun);

      open(path);

      await heading('Esta sección no está disponible');
      expect(getRunConfiguration).not.toHaveBeenCalled();
      expect(listCollaborators).not.toHaveBeenCalled();
      expect(listRunOverlays).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('link', { name: 'Volver al resumen' }));
      await heading('Pokémon Y');
    },
  );
});

describe('resumen', () => {
  it('shows the run with its game and challenge', async () => {
    vi.mocked(getRunConfiguration).mockResolvedValue({
      runId: run.id,
      gameId: 'y',
      challengeType: 'RANDOMLOCKE',
      levelCapIncrease: 0,
      createdAt: run.createdAt,
      updatedAt: run.updatedAt,
    });

    open();

    await heading('Pokémon Y');
    expect(screen.getByText('Randomlocke de sexta generación')).toBeDefined();
    expect(screen.getAllByText('En curso').length).toBeGreaterThan(0);
    expect(await screen.findByText('Randomlocke')).toBeDefined();
    expect(screen.queryByText(/Próximamente|Historial|Capturas/)).toBeNull();
  });

  it('shows the missing description and the way to choose a game', async () => {
    vi.mocked(getRun).mockResolvedValue({ ...run, description: null });

    open();

    expect(
      await screen.findByText('Esta aventura todavía no tiene una descripción.'),
    ).toBeDefined();
    fireEvent.click(await screen.findByRole('link', { name: 'Elegir juego' }));
    await heading('Configuración');
  });

  it('gives a collaborator the game they can read, but not a way to change it', async () => {
    vi.mocked(getRun).mockResolvedValue(collaboratorRun);

    open();

    expect(await screen.findByText('El juego todavía no está elegido.')).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Elegir juego' })).toBeNull();
  });

  it('updates the title everywhere after editing', async () => {
    vi.mocked(updateRun).mockResolvedValue({ ...run, title: 'Kalos otra vez' });

    open();

    fireEvent.click(await screen.findByRole('button', { name: 'Editar partida' }));
    fireEvent.change(screen.getByLabelText('Nombre de la partida'), {
      target: { value: 'Kalos otra vez' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await heading('Kalos otra vez');
    expect(screen.queryByText('Pokémon Y')).toBeNull();
    expect(getRun).toHaveBeenCalledTimes(1);
  });

  it('keeps what was typed and reads the run again when the result is unknown', async () => {
    vi.mocked(updateRun).mockRejectedValue(
      new RunApiError('Unknown', 500, 'WRITE_OUTCOME_UNKNOWN'),
    );
    vi.mocked(getRun)
      .mockResolvedValueOnce(run)
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(run);

    open();

    fireEvent.click(await screen.findByRole('button', { name: 'Editar partida' }));

    const title = screen.getByLabelText('Nombre de la partida');

    fireEvent.change(title, { target: { value: 'Kalos otra vez' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    const recheck = await screen.findByRole('button', { name: 'Volver a consultar' });
    const save = screen.getByRole('button', { name: 'Guardar cambios' });

    expect(save).toHaveProperty('disabled', true);

    fireEvent.click(recheck);

    expect(await screen.findByText(/todavía no muestra todos los cambios/)).toBeDefined();
    expect(title).toHaveProperty('value', 'Kalos otra vez');
    expect(save).toHaveProperty('disabled', false);
    expect(updateRun).toHaveBeenCalledTimes(1);
  });

  it('deletes only after confirming, and goes back to the library', async () => {
    vi.mocked(deleteRun).mockResolvedValue(undefined);

    open();

    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar partida' }));
    expect(deleteRun).not.toHaveBeenCalled();

    const dialog = screen.getByRole('alertdialog');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Eliminar partida' }));

    expect(await screen.findByText('Dashboard de prueba')).toBeDefined();
    expect(deleteRun).toHaveBeenCalledWith(run.id);
  });

  it('does not allow repeating an unknown deletion that could not be checked', async () => {
    vi.mocked(deleteRun).mockRejectedValue(
      new RunApiError('Unknown', 500, 'WRITE_OUTCOME_UNKNOWN'),
    );
    vi.mocked(getRun).mockResolvedValueOnce(run).mockRejectedValue(new Error('network'));

    open();

    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar partida' }));

    const dialog = screen.getByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: 'Eliminar partida' });

    fireEvent.click(confirm);
    await within(dialog).findByRole('button', { name: 'Volver a consultar' });
    expect(confirm).toHaveProperty('disabled', true);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('button', { name: 'Eliminar partida' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(deleteRun).toHaveBeenCalledTimes(1);
  });

  it('does not take an unknown deletion as done while the run still exists', async () => {
    vi.mocked(deleteRun).mockRejectedValue(
      new RunApiError('Unknown', 500, 'WRITE_OUTCOME_UNKNOWN'),
    );

    open();

    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar partida' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Eliminar partida' }),
    );

    expect(await screen.findByText(/La partida todavía figura en Runvista/)).toBeDefined();
    expect(url()).toBe(base);
    expect(deleteRun).toHaveBeenCalledTimes(1);
  });
});

describe('resumen: salir de la partida', () => {
  beforeEach(() => {
    vi.mocked(getRun).mockResolvedValue(collaboratorRun);
  });

  async function openLeave() {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Salir de esta partida' }));

    return screen.getByRole('alertdialog', { name: '¿Salir de esta partida?' });
  }

  const confirmLeave = (dialog: HTMLElement) =>
    within(dialog).getByRole('button', { name: 'Salir de la partida' });

  it('explains the loss of access, and leaves only after confirming', async () => {
    vi.mocked(leaveRun).mockResolvedValue(undefined);

    const dialog = await openLeave();

    expect(within(dialog).getByText(/Vas a perder el acceso a/)).toBeDefined();
    expect(leaveRun).not.toHaveBeenCalled();

    fireEvent.click(confirmLeave(dialog));

    expect(await screen.findByText('Dashboard de prueba')).toBeDefined();
    expect(leaveRun).toHaveBeenCalledExactlyOnceWith(run.id);
  });

  it('does not leave when cancelled', async () => {
    const dialog = await openLeave();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(leaveRun).not.toHaveBeenCalled();
    expect(url()).toBe(base);
  });

  it('tells the collaborator when leaving fails and stays on the run', async () => {
    vi.mocked(leaveRun).mockRejectedValue(new Error('network'));

    const dialog = await openLeave();

    fireEvent.click(confirmLeave(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveProperty(
      'textContent',
      'No pudimos sacarte de la partida. Intentá nuevamente.',
    );
    expect(url()).toBe(base);
  });

  it('keeps an unknown result blocked, also from another section, until the run is read', async () => {
    vi.mocked(leaveRun).mockRejectedValue(new RunApiError('Unknown', 500, 'WRITE_OUTCOME_UNKNOWN'));
    vi.mocked(getRun)
      .mockResolvedValueOnce(collaboratorRun)
      .mockRejectedValueOnce(new Error('network'))
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue(collaboratorRun);

    const dialog = await openLeave();

    fireEvent.click(confirmLeave(dialog));
    await within(dialog).findByRole('button', { name: 'Volver a consultar' });
    expect(confirmLeave(dialog)).toHaveProperty('disabled', true);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(within(sidebar()).getByRole('link', { name: 'Progreso' }));
    await heading('Progreso');
    fireEvent.click(within(sidebar()).getByRole('link', { name: 'Resumen' }));

    const leave = await screen.findByRole('button', { name: 'Salir de esta partida' });

    expect(leave).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Volver a consultar' }));
    await waitFor(() => expect(leave).toHaveProperty('disabled', false));
    expect(leaveRun).toHaveBeenCalledTimes(1);
  });

  it('shows the run as unavailable, without claiming why, when it is gone after an unknown result', async () => {
    vi.mocked(leaveRun).mockRejectedValue(new RunApiError('Unknown', 500, 'WRITE_OUTCOME_UNKNOWN'));
    vi.mocked(getRun)
      .mockResolvedValueOnce(collaboratorRun)
      .mockRejectedValue(new RunApiError('Not found', 404));

    fireEvent.click(confirmLeave(await openLeave()));

    await heading('No encontramos esta partida');
  });
});
