/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RunApiError } from '../runs/api/runs.api';
import { acceptInvitation, previewInvitation } from '../runs/collaborators/collaborators.api';
import { takePendingInvitation } from '../runs/collaborators/pending-invitation';
import { AcceptInvitationPage } from './AcceptInvitationPage';

vi.mock('../runs/collaborators/collaborators.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runs/collaborators/collaborators.api')>();

  return { ...actual, previewInvitation: vi.fn(), acceptInvitation: vi.fn() };
});

const token = 'c'.repeat(64);
const runId = '660e8400-e29b-41d4-a716-446655440000';

function renderPage(path = `/invite/${token}`) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/invite/:token" element={<AcceptInvitationPage />} />
        <Route path="/app/runs/:id" element={<p>Run abierto</p>} />
        <Route path="/app" element={<p>Mis partidas</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(previewInvitation).mockResolvedValue({ runTitle: 'Mi Nuzlocke', ownerName: 'Dueño' });
  vi.mocked(acceptInvitation).mockResolvedValue({ runId });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.sessionStorage.clear();
});

describe('AcceptInvitationPage', () => {
  it('says what the invitation opens and what the collaborator will be able to do', async () => {
    renderPage();

    expect(await screen.findByText('Te invitaron a colaborar')).toBeTruthy();
    expect(screen.getByText('Dueño')).toBeTruthy();
    expect(screen.getByText('Mi Nuzlocke')).toBeTruthy();
    expect(screen.getByText(/No vas a poder cambiar la configuración/)).toBeTruthy();
  });

  it('does not spend the invitation just by opening it', async () => {
    renderPage();

    await screen.findByText('Te invitaron a colaborar');

    expect(acceptInvitation).not.toHaveBeenCalled();
  });

  it('accepts and opens the run', async () => {
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Aceptar invitación' }));

    expect(await screen.findByText('Run abierto')).toBeTruthy();
    expect(acceptInvitation).toHaveBeenCalledWith(token);
  });

  it('does not ask the API about a link that is badly formed', async () => {
    renderPage('/invite/no-es-un-token');

    expect(await screen.findByText('Esta invitación no sirve')).toBeTruthy();
    expect(previewInvitation).not.toHaveBeenCalled();
  });

  it('explains that an unknown, expired, used or cancelled link does not work', async () => {
    vi.mocked(previewInvitation).mockRejectedValue(
      new RunApiError('Not found', 404, 'INVITATION_INVALID'),
    );

    renderPage();

    expect(await screen.findByText('Esta invitación no sirve')).toBeTruthy();
    expect(screen.getByText(/vencido, haberse usado o haber sido cancelada/)).toBeTruthy();
  });

  it('asks to sign in and remembers the invitation before going to Twitch', async () => {
    vi.mocked(previewInvitation).mockRejectedValue(new RunApiError('Unauthorized', 401));

    renderPage();

    const login = await screen.findByRole('link', { name: 'Iniciar con Twitch' });

    expect(login.getAttribute('href')).toBe('/api/auth/twitch/login');

    // jsdom intenta navegar al hacer clic en el enlace: lo cancelamos, solo importa lo guardado.
    login.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(login);

    expect(takePendingInvitation()).toBe(token);
  });

  it('asks to sign in if the session expires while accepting', async () => {
    vi.mocked(acceptInvitation).mockRejectedValue(new RunApiError('Unauthorized', 401));

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Aceptar invitación' }));

    expect(await screen.findByRole('link', { name: 'Iniciar con Twitch' })).toBeTruthy();
  });

  it('tells someone who already takes part that they do not need the invitation', async () => {
    vi.mocked(acceptInvitation).mockRejectedValue(
      new RunApiError('Conflict', 409, 'ALREADY_MEMBER'),
    );

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Aceptar invitación' }));

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Ya participás en esta partida, así que esta invitación no hace falta.',
    );
    expect(screen.getByRole('button', { name: 'Aceptar invitación' })).toBeTruthy();
  });

  it('tells the person when the run is full', async () => {
    vi.mocked(acceptInvitation).mockRejectedValue(new RunApiError('Conflict', 409, 'RUN_FULL'));

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Aceptar invitación' }));

    expect(await screen.findByText(/máximo de colaboradores/)).toBeTruthy();
  });

  it('shows the invitation as invalid if it was spent between opening and accepting', async () => {
    vi.mocked(acceptInvitation).mockRejectedValue(
      new RunApiError('Not found', 404, 'INVITATION_INVALID'),
    );

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Aceptar invitación' }));

    expect(await screen.findByText('Esta invitación no sirve')).toBeTruthy();
  });

  it('offers to retry when the invitation cannot be checked', async () => {
    vi.mocked(previewInvitation).mockRejectedValueOnce(new Error('network'));

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Te invitaron a colaborar')).toBeTruthy();
    expect(previewInvitation).toHaveBeenCalledTimes(2);
  });

  it('cannot be accepted twice while the request is in flight', async () => {
    let resolve: (value: { runId: string }) => void = () => {};

    vi.mocked(acceptInvitation).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );

    renderPage();

    const button = await screen.findByRole('button', { name: 'Aceptar invitación' });

    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(acceptInvitation).toHaveBeenCalledTimes(1));

    resolve({ runId });
  });

  const lostAnswer = () =>
    vi
      .mocked(acceptInvitation)
      .mockRejectedValue(new RunApiError('Unknown', 0, 'WRITE_OUTCOME_UNKNOWN'));

  it('does not claim a failure when the answer is lost and the invitation was spent', async () => {
    lostAnswer();
    renderPage();
    await screen.findByText('Te invitaron a colaborar');
    vi.mocked(previewInvitation).mockRejectedValue(new RunApiError('Not found', 404));
    fireEvent.click(screen.getByRole('button', { name: 'Aceptar invitación' }));

    expect(await screen.findByText('No pudimos confirmar si te uniste')).toBeTruthy();
    expect(screen.queryByText(/No pudimos aceptar/)).toBeNull();
    expect(acceptInvitation).toHaveBeenCalledTimes(1);

    // Repetirla es seguro: la API reconoce a quien ya la usó. Un rechazo no saca de la duda.
    vi.mocked(acceptInvitation).mockRejectedValueOnce(
      new RunApiError('Busy', 503, 'DATABASE_BUSY'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Volver a aceptar' }));
    expect(await screen.findByText(/La base de datos está ocupada/)).toBeTruthy();

    vi.mocked(acceptInvitation).mockResolvedValue({ runId });
    fireEvent.click(screen.getByRole('button', { name: 'Volver a aceptar' }));
    await waitFor(() => expect(screen.queryByText('No pudimos confirmar si te uniste')).toBeNull());
    expect(acceptInvitation).toHaveBeenCalledTimes(3);
  });

  it('cannot be accepted again until the invitation is checked', async () => {
    lostAnswer();
    renderPage();
    await screen.findByText('Te invitaron a colaborar');
    vi.mocked(previewInvitation).mockRejectedValueOnce(new Error('network'));

    const accept = screen.getByRole('button', { name: 'Aceptar invitación' });

    fireEvent.click(accept);
    fireEvent.click(await screen.findByRole('button', { name: 'Volver a consultar' }));
    expect(accept).toHaveProperty('disabled', true);

    expect(await screen.findByText(/La invitación sigue disponible/)).toBeTruthy();
    expect(accept).toHaveProperty('disabled', false);
    expect(acceptInvitation).toHaveBeenCalledTimes(1);
  });
});
