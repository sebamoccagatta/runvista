/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createRun,
  deleteRun,
  getRun,
  listRuns,
  RunApiError,
  updateRun,
} from '../runs/api/runs.api';
import { closeSession, confirmSessionUser } from '../runs/recovery/pending-creates';
import type { Run } from '../runs/types';
import { DashboardPage } from './DashboardPage';

vi.mock('../runs/api/runs.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../runs/api/runs.api')>()),
  listRuns: vi.fn(),
  getRun: vi.fn(),
  createRun: vi.fn(),
  updateRun: vi.fn(),
  deleteRun: vi.fn(),
}));

const run: Run = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  ownerId: '650e8400-e29b-41d4-a716-446655440000',
  title: 'Pokémon Y',
  description: 'Randomlocke',
  status: 'DRAFT',
  createdAt: '2026-11-21T20:00:00.000Z',
  updatedAt: '2026-11-21T20:00:00.000Z',
};

const created: Run = { ...run, id: 'created', title: 'Esmeralda', description: 'Nuzlocke' };

const unknownOutcome = () => new RunApiError('HTTP 500', 500, 'WRITE_OUTCOME_UNKNOWN');
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const field = (name: RegExp) => screen.getByLabelText<HTMLInputElement>(name);

function renderDashboard() {
  render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>,
  );
}

async function submitNewRun() {
  renderDashboard();
  await screen.findByText('Pokémon Y');
  fireEvent.click(button('Nueva partida'));
  fireEvent.change(field(/Nombre de la partida/), { target: { value: 'Esmeralda' } });
  fireEvent.change(field(/Descripción/), { target: { value: 'Nuzlocke' } });
  fireEvent.click(button('Crear partida'));
  await screen.findByText('No pudimos confirmar si el último cambio se guardó.');
}

function choose(action: 'Editar' | 'Eliminar') {
  fireEvent.click(screen.getByRole('button', { name: 'Acciones de Pokémon Y' }));
  fireEvent.click(screen.getByRole('menuitem', { name: action }));
}

beforeEach(() => {
  vi.resetAllMocks();
  window.localStorage.clear();
  closeSession();
  confirmSessionUser(run.ownerId);
  vi.mocked(getRun).mockRejectedValue(new RunApiError('HTTP 404', 404, 'RUN_NOT_FOUND'));
  vi.mocked(listRuns).mockResolvedValue([run]);
});

afterEach(cleanup);

describe('recovery after an unknown write outcome', () => {
  it('blocks writes, moves focus to the notice and does not resend anything', async () => {
    vi.mocked(createRun).mockRejectedValue(unknownOutcome());
    await submitNewRun();

    expect(button('Nueva partida').disabled).toBe(true);
    expect(button('Acciones de Pokémon Y').disabled).toBe(true);
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('alert'));
    });
    expect(screen.queryByRole('button', { name: 'Recuperar lo que escribí' })).toBeNull();
    expect(createRun).toHaveBeenCalledOnce();
  });

  it('keeps the data through a failed review and recovers it without resending', async () => {
    vi.mocked(createRun).mockRejectedValue(unknownOutcome());
    await submitNewRun();

    vi.mocked(listRuns).mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(button('Revisar biblioteca'));
    await screen.findByText('No pudimos revisar tu biblioteca. Intentá nuevamente.');
    expect(button('Nueva partida').disabled).toBe(true);

    fireEvent.click(button('Revisar biblioteca'));
    await screen.findByText('No encontramos «Esmeralda» en tu biblioteca.');
    expect(screen.getByText(/no podemos asegurarlo/)).toBeDefined();
    // Es la misma intención: se retoma o se descarta antes de empezar otra.
    expect(button('Nueva partida').disabled).toBe(true);
    expect(button('Acciones de Pokémon Y').disabled).toBe(false);

    fireEvent.click(button('Recuperar lo que escribí'));
    expect(field(/Nombre de la partida/).value).toBe('Esmeralda');
    expect(field(/Descripción/).value).toBe('Nuzlocke');
    expect(createRun).toHaveBeenCalledOnce();

    // Cancelar no pierde lo conservado.
    fireEvent.click(button('Cancelar'));
    expect(button('Recuperar lo que escribí')).toBeDefined();
  });

  it('does not take a twin for the run of this attempt: only its id counts', async () => {
    vi.mocked(createRun).mockRejectedValue(unknownOutcome());
    await submitNewRun();

    vi.mocked(listRuns).mockResolvedValue([created, run]);
    fireEvent.click(button('Revisar biblioteca'));

    await screen.findByText('No encontramos «Esmeralda» en tu biblioteca.');
    expect(getRun).toHaveBeenCalledWith(vi.mocked(createRun).mock.calls[0]![0].id);
  });

  it('finds the run by its id even when the list leaves it out', async () => {
    vi.mocked(createRun).mockRejectedValue(unknownOutcome());
    await submitNewRun();

    vi.mocked(getRun).mockResolvedValue(created);
    fireEvent.click(button('Revisar biblioteca'));

    await screen.findByText('La partida ya estaba guardada: «Esmeralda».');
    expect(screen.getByRole('link', { name: 'Ir a Esmeralda' }).getAttribute('href')).toBe(
      '/app/runs/created',
    );
    expect(screen.queryByRole('button', { name: 'Crear otra' })).toBeNull();
    expect(button('Nueva partida').disabled).toBe(false);
    expect(createRun).toHaveBeenCalledOnce();
  });

  it('recovers an edit, even an emptied description, and clears the notice once saved', async () => {
    vi.mocked(updateRun).mockRejectedValueOnce(unknownOutcome());
    renderDashboard();
    await screen.findByText('Pokémon Y');
    choose('Editar');
    fireEvent.change(field(/Nombre de la partida/), { target: { value: 'Pokémon X' } });
    fireEvent.change(field(/Descripción/), { target: { value: '' } });
    fireEvent.click(button('Guardar cambios'));
    await screen.findByText('No pudimos confirmar si el último cambio se guardó.');

    fireEvent.click(button('Revisar biblioteca'));
    await screen.findByText('«Pokémon X» todavía no muestra todos los cambios.');
    fireEvent.click(button('Recuperar lo que escribí'));
    expect(field(/Nombre de la partida/).value).toBe('Pokémon X');
    expect(field(/Descripción/).value).toBe('');

    vi.mocked(updateRun).mockResolvedValue({ ...run, title: 'Pokémon X', description: null });
    fireEvent.click(button('Guardar cambios'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(updateRun).toHaveBeenCalledTimes(2);
  });

  it('clears the notice when the pending run is finally deleted', async () => {
    vi.mocked(deleteRun).mockRejectedValueOnce(unknownOutcome()).mockResolvedValue(undefined);
    renderDashboard();
    await screen.findByText('Pokémon Y');
    choose('Eliminar');
    fireEvent.click(button('Eliminar partida'));
    await screen.findByText('No pudimos confirmar si el último cambio se guardó.');

    fireEvent.click(button('Revisar biblioteca'));
    await screen.findByText('«Pokémon Y» sigue en tu biblioteca.');
    choose('Eliminar');
    fireEvent.click(button('Eliminar partida'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(deleteRun).toHaveBeenCalledTimes(2);
  });
});

describe('run form dialog', () => {
  it('closes with Escape and returns the focus to the button that opened it', async () => {
    renderDashboard();
    await screen.findByText('Pokémon Y');
    button('Nueva partida').focus();
    fireEvent.click(button('Nueva partida'));
    expect(document.activeElement).toBe(field(/Nombre de la partida/));

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(button('Nueva partida'));
  });
});
