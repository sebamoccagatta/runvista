/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TeamPublicationStatus } from './TeamPublicationStatus';

const runId = '550e8400-e29b-41d4-a716-446655440000';
const publication = { version: 3, publishedAt: '2026-12-20T15:00:00.000Z' };
const fetchMock = vi.fn();

function respond(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

function calls(method: string) {
  return fetchMock.mock.calls.filter(([, options]) => options.method === method);
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(() => respond({ publication }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('TeamPublicationStatus', () => {
  it('shows the last publication and asks again only when the team changes', async () => {
    const { rerender } = render(<TeamPublicationStatus runId={runId} teamVersion="a" />);

    expect(await screen.findByText(/Última publicación: .*2026/)).toBeDefined();

    rerender(<TeamPublicationStatus runId={runId} teamVersion="a" />);
    expect(calls('GET')).toHaveLength(1);

    rerender(<TeamPublicationStatus runId={runId} teamVersion="b" />);
    await waitFor(() => expect(calls('GET')).toHaveLength(2));
  });

  it('says when the team was never published', async () => {
    fetchMock.mockImplementation(() => respond({ publication: null }));

    render(<TeamPublicationStatus runId={runId} teamVersion="" />);

    expect(await screen.findByText(/Todavía no se publicó/)).toBeDefined();
  });

  it('publishes on demand', async () => {
    render(<TeamPublicationStatus runId={runId} teamVersion="a" />);

    fireEvent.click(screen.getByRole('button', { name: 'Publicar ahora' }));

    expect(await screen.findByText('Equipo publicado en OBS.')).toBeDefined();
    expect(calls('POST')[0]![0]).toContain(`/api/runs/${runId}/pokemon/publish`);
  });

  it('reads the status again instead of resending when the result is unknown', async () => {
    fetchMock.mockImplementation((_path, options) =>
      options.method === 'POST'
        ? respond({ error: 'WRITE_OUTCOME_UNKNOWN' }, 500)
        : respond({ publication }),
    );

    render(<TeamPublicationStatus runId={runId} teamVersion="a" />);

    fireEvent.click(screen.getByRole('button', { name: 'Publicar ahora' }));

    expect(await screen.findByText(/Comparala antes de volver a publicar/)).toBeDefined();
    expect(calls('POST')).toHaveLength(1);
    expect(calls('GET')).toHaveLength(2);
    expect(screen.queryByText('Equipo publicado en OBS.')).toBeNull();
  });

  it('explains that nothing was published while writes are paused', async () => {
    fetchMock.mockImplementation((_path, options) =>
      options.method === 'POST'
        ? respond({ error: 'WRITES_PAUSED' }, 503)
        : respond({ publication }),
    );

    render(<TeamPublicationStatus runId={runId} teamVersion="a" />);

    fireEvent.click(screen.getByRole('button', { name: 'Publicar ahora' }));

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('pausados temporalmente'),
    );
  });
});
