/**
 * @vitest-environment jsdom
 */

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { listRuns, RunApiError } from '../runs/api/runs.api';
import { savePendingInvitation } from '../runs/collaborators/pending-invitation';
import { DashboardPage } from './DashboardPage';

vi.mock('../runs/api/runs.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runs/api/runs.api')>();

  return {
    ...actual,
    listRuns: vi.fn(),
    createRun: vi.fn(),
    updateRun: vi.fn(),
    deleteRun: vi.fn(),
  };
});

const token = 'e'.repeat(64);

function renderDashboard() {
  return render(
    <MemoryRouter initialEntries={['/app']}>
      <Routes>
        <Route path="/app" element={<DashboardPage />} />
        <Route path="/invite/:token" element={<p>Invitación abierta</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(listRuns).mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.sessionStorage.clear();
});

describe('DashboardPage resuming an invitation', () => {
  it('picks up the invitation the person came from once the session is active', async () => {
    savePendingInvitation(token);

    renderDashboard();

    expect(await screen.findByText('Invitación abierta')).toBeDefined();
  });

  it('stays on the dashboard when there is no pending invitation', async () => {
    renderDashboard();

    await waitFor(() => {
      expect(listRuns).toHaveBeenCalled();
    });

    expect(await screen.findByText('Sin partidas todavía')).toBeDefined();
    expect(screen.queryByText('Invitación abierta')).toBeNull();
  });

  it('keeps the invitation for later if there is still no session', async () => {
    savePendingInvitation(token);
    vi.mocked(listRuns).mockRejectedValue(new RunApiError('Unauthorized', 401));

    renderDashboard();

    await waitFor(() => {
      expect(listRuns).toHaveBeenCalled();
    });

    expect(screen.queryByText('Invitación abierta')).toBeNull();
    expect(window.sessionStorage.getItem('runvista.pendingInvitation')).toBe(token);
  });
});
