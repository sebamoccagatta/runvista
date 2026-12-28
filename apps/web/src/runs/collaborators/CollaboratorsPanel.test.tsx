/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RunApiError } from '../api/runs.api';
import {
  CollaboratorApiError,
  createInvitation,
  listCollaborators,
  removeCollaborator,
  revokeInvitation,
  type CollaboratorsState,
} from './collaborators.api';
import { CollaboratorsPanel } from './CollaboratorsPanel';

vi.mock('./collaborators.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./collaborators.api')>();

  return {
    ...actual,
    listCollaborators: vi.fn(),
    createInvitation: vi.fn(),
    revokeInvitation: vi.fn(),
    removeCollaborator: vi.fn(),
  };
});

const runId = '660e8400-e29b-41d4-a716-446655440000';
const userId = '770e8400-e29b-41d4-a716-446655440000';
const invitationId = '880e8400-e29b-41d4-a716-446655440000';
const token = 'd'.repeat(64);

const empty: CollaboratorsState = { collaborators: [], invitations: [] };

const withPeople: CollaboratorsState = {
  collaborators: [{ userId, displayName: 'Ana', joinedAt: '2026-11-29T12:00:00.000Z' }],
  invitations: [
    {
      id: invitationId,
      createdAt: '2026-11-29T12:00:00.000Z',
      expiresAt: '2026-12-06T12:00:00.000Z',
    },
  ],
};

beforeEach(() => {
  vi.mocked(listCollaborators).mockResolvedValue(empty);
  vi.mocked(createInvitation).mockResolvedValue({
    invitationId,
    token,
    expiresAt: '2026-12-06T12:00:00.000Z',
  });
  vi.mocked(revokeInvitation).mockResolvedValue(undefined);
  vi.mocked(removeCollaborator).mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('CollaboratorsPanel', () => {
  it('reads the lists again when the result of an invitation is unknown', async () => {
    vi.mocked(createInvitation).mockRejectedValue(
      new CollaboratorApiError('Unknown', 500, 'WRITE_OUTCOME_UNKNOWN'),
    );
    vi.mocked(listCollaborators).mockResolvedValueOnce(empty).mockResolvedValueOnce(withPeople);

    render(<CollaboratorsPanel runId={runId} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Crear enlace de invitación' }));

    expect(await screen.findByText(/su enlace no se puede recuperar/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancelar invitación' })).toBeTruthy();
    expect(createInvitation).toHaveBeenCalledTimes(1);
  });

  it('lists collaborators and pending invitations', async () => {
    vi.mocked(listCollaborators).mockResolvedValue(withPeople);

    render(<CollaboratorsPanel runId={runId} />);

    expect(await screen.findByText('Ana')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Quitar a Ana' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancelar invitación' })).toBeTruthy();
  });

  it('shows empty states when there is nobody yet', async () => {
    render(<CollaboratorsPanel runId={runId} />);

    expect(await screen.findByText('No hay invitaciones pendientes.')).toBeTruthy();
    expect(screen.getByText('Todavía no hay colaboradores.')).toBeTruthy();
  });

  it('creates an invitation and shows the link once, ready to copy', async () => {
    render(<CollaboratorsPanel runId={runId} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Crear enlace de invitación' }));

    const input = (await screen.findByLabelText('Enlace de invitación')) as HTMLInputElement;

    expect(input.value).toBe(`${window.location.origin}/invite/${token}`);
    expect(input.readOnly).toBe(true);
    expect(screen.getByText(/Se muestra una sola vez/)).toBeTruthy();
    expect(createInvitation).toHaveBeenCalledWith(runId);
  });

  it('copies the link to the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    render(<CollaboratorsPanel runId={runId} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Crear enlace de invitación' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar' }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/invite/${token}`);
    });

    expect(await screen.findByRole('button', { name: 'Copiado' })).toBeTruthy();
  });

  it('keeps the link visible if the clipboard is not available', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      configurable: true,
    });

    render(<CollaboratorsPanel runId={runId} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Crear enlace de invitación' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar' }));

    expect(await screen.findByLabelText('Enlace de invitación')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copiar' })).toBeTruthy();
  });

  it('refreshes the list after creating an invitation', async () => {
    render(<CollaboratorsPanel runId={runId} />);

    await screen.findByRole('button', { name: 'Crear enlace de invitación' });

    vi.mocked(listCollaborators).mockResolvedValue(withPeople);

    fireEvent.click(screen.getByRole('button', { name: 'Crear enlace de invitación' }));

    expect(await screen.findByRole('button', { name: 'Cancelar invitación' })).toBeTruthy();
  });

  it('cancels an invitation and stops showing its link', async () => {
    vi.mocked(listCollaborators).mockResolvedValue(empty);

    render(<CollaboratorsPanel runId={runId} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Crear enlace de invitación' }));
    await screen.findByLabelText('Enlace de invitación');

    vi.mocked(listCollaborators).mockResolvedValue(withPeople);

    fireEvent.click(screen.getByRole('button', { name: 'Crear enlace de invitación' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar invitación' }));

    await waitFor(() => {
      expect(revokeInvitation).toHaveBeenCalledWith(runId, invitationId);
    });

    await waitFor(() => {
      expect(screen.queryByLabelText('Enlace de invitación')).toBeNull();
    });
  });

  it('asks for confirmation before removing a collaborator', async () => {
    vi.mocked(listCollaborators).mockResolvedValue(withPeople);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(<CollaboratorsPanel runId={runId} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Quitar a Ana' }));

    expect(confirm).toHaveBeenCalledOnce();
    expect(removeCollaborator).not.toHaveBeenCalled();
  });

  it('removes a collaborator once confirmed', async () => {
    vi.mocked(listCollaborators).mockResolvedValue(withPeople);
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<CollaboratorsPanel runId={runId} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Quitar a Ana' }));

    await waitFor(() => {
      expect(removeCollaborator).toHaveBeenCalledWith(runId, userId);
    });
  });

  it.each([
    ['RUN_FULL', 'Esta partida ya tiene el máximo de colaboradores.'],
    ['TOO_MANY_INVITATIONS', 'Ya hay demasiadas invitaciones pendientes'],
  ])('explains the %s limit', async (code, message) => {
    vi.mocked(createInvitation).mockRejectedValue(new CollaboratorApiError('Conflict', 409, code));

    render(<CollaboratorsPanel runId={runId} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Crear enlace de invitación' }));

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining(message),
    );
  });

  it('asks to sign in again when the session expired', async () => {
    vi.mocked(createInvitation).mockRejectedValue(new RunApiError('Unauthorized', 401));

    render(<CollaboratorsPanel runId={runId} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Crear enlace de invitación' }));

    expect(await screen.findByText('Tu sesión venció. Iniciá sesión nuevamente.')).toBeTruthy();
  });

  it('offers to retry when the list cannot be loaded', async () => {
    vi.mocked(listCollaborators).mockRejectedValueOnce(new Error('network'));

    render(<CollaboratorsPanel runId={runId} />);

    expect(await screen.findByText('No pudimos cargar los colaboradores.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('button', { name: 'Crear enlace de invitación' })).toBeTruthy();
  });
});
