/**
 * @vitest-environment jsdom
 */

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MAX_RECONNECT_ATTEMPTS,
  RECONNECT_MAX_DELAY_MS,
  reconnectDelay,
  useRunLiveUpdates,
} from './use-run-live-updates';

const runId = '660e8400-e29b-41d4-a716-446655440000';

class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];

  readonly url: string;
  readonly withCredentials: boolean;
  readyState = FakeEventSource.OPEN;
  closed = false;

  private readonly listeners = new Map<string, Array<() => void>>();

  constructor(url: string, init?: { withCredentials?: boolean }) {
    this.url = url;
    this.withCredentials = init?.withCredentials ?? false;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close() {
    this.closed = true;
    this.readyState = FakeEventSource.CLOSED;
  }

  emit(type: string) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener();
    }
  }
}

function lastSource(): FakeEventSource {
  const source = FakeEventSource.instances.at(-1);

  if (!source) {
    throw new Error('No EventSource was opened');
  }

  return source;
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('reconnectDelay', () => {
  it('grows exponentially up to one minute', () => {
    const noJitter = () => 0.5;

    expect([1, 2, 3, 4, 5, 6, 10].map((attempt) => reconnectDelay(attempt, noJitter))).toEqual([
      5_000, 10_000, 20_000, 40_000, 60_000, 60_000, 60_000,
    ]);
  });

  it('spreads reconnections by at most 20 %', () => {
    expect(reconnectDelay(1, () => 0)).toBe(4_000);
    expect(reconnectDelay(1, () => 1)).toBe(6_000);
    expect(reconnectDelay(10, () => 1)).toBe(72_000);
  });
});

describe('useRunLiveUpdates', () => {
  it('opens the live channel of the run', () => {
    renderHook(() => useRunLiveUpdates(runId, vi.fn()));

    expect(FakeEventSource.instances).toHaveLength(1);
    expect(lastSource().url).toBe(`/api/runs/${runId}/events`);
  });

  it('sends the session cookie, also when the API is on another origin', () => {
    renderHook(() => useRunLiveUpdates(runId, vi.fn()));

    expect(lastSource().withCredentials).toBe(true);
  });

  it('does not open anything until there is a run', () => {
    renderHook(() => useRunLiveUpdates(undefined, vi.fn()));

    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it('keeps working in environments without EventSource', () => {
    vi.unstubAllGlobals();
    vi.stubGlobal('EventSource', undefined);

    const { result } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

    expect(result.current).toMatchObject({ pokemon: 0, badges: 0 });
  });

  it('counts each change so the panels know when to refresh', () => {
    const { result } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

    act(() => lastSource().emit('connected'));

    expect(result.current).toMatchObject({ pokemon: 0, badges: 0 });

    act(() => lastSource().emit('pokemon-changed'));
    act(() => lastSource().emit('pokemon-changed'));
    act(() => lastSource().emit('badges-changed'));

    expect(result.current).toMatchObject({ pokemon: 2, badges: 1 });
  });

  it('refreshes everything when the connection comes back, in case it missed something', () => {
    const { result } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

    act(() => lastSource().emit('connected'));
    act(() => lastSource().emit('connected'));

    expect(result.current).toMatchObject({ pokemon: 1, badges: 1 });
  });

  it('closes the channel and reports it when access is lost', () => {
    const onAccessLost = vi.fn();

    renderHook(() => useRunLiveUpdates(runId, onAccessLost));

    const source = lastSource();

    act(() => source.emit('access-revoked'));

    expect(onAccessLost).toHaveBeenCalledTimes(1);
    expect(source.closed).toBe(true);
  });

  it('lets the browser handle a dropped connection by itself', () => {
    vi.useFakeTimers();

    const { result } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

    const source = lastSource();

    source.readyState = FakeEventSource.CONNECTING;
    act(() => source.emit('error'));
    act(() => vi.advanceTimersByTime(60_000));

    expect(source.closed).toBe(false);
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(result.current.status).toBe('reconnecting');
  });

  describe('when the server closes the channel', () => {
    function mockProbe(response: { status: number } | Error) {
      const fetchMock = vi.fn(async () => {
        if (response instanceof Error) {
          throw response;
        }

        return new Response(null, { status: response.status });
      });

      vi.stubGlobal('fetch', fetchMock);

      return fetchMock;
    }

    async function closeWithError(source: FakeEventSource) {
      source.readyState = FakeEventSource.CLOSED;

      await act(async () => {
        source.emit('error');
        await vi.advanceTimersByTimeAsync(0);
      });
    }

    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(Math, 'random').mockReturnValue(0.5); // sin jitter
    });

    it('checks the run with the session before deciding to reconnect', async () => {
      const fetchMock = mockProbe({ status: 200 });

      renderHook(() => useRunLiveUpdates(runId, vi.fn()));

      await closeWithError(lastSource());

      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`/api/runs/${runId}`, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      });
    });

    it('reconnects with exponential backoff while the backend is temporarily down', async () => {
      mockProbe({ status: 502 });

      renderHook(() => useRunLiveUpdates(runId, vi.fn()));

      const expectedDelays = [5_000, 10_000, 20_000, 40_000, 60_000, 60_000];

      for (const [index, delay] of expectedDelays.entries()) {
        await closeWithError(lastSource());

        await act(async () => vi.advanceTimersByTimeAsync(delay - 1));
        expect(FakeEventSource.instances).toHaveLength(index + 1);

        await act(async () => vi.advanceTimersByTimeAsync(1));
        expect(FakeEventSource.instances).toHaveLength(index + 2);
      }
    });

    it('treats a network error during the check as temporary', async () => {
      mockProbe(new TypeError('Failed to fetch'));

      renderHook(() => useRunLiveUpdates(runId, vi.fn()));

      await closeWithError(lastSource());
      await act(async () => vi.advanceTimersByTimeAsync(5_000));

      expect(FakeEventSource.instances).toHaveLength(2);
    });

    it('gives up after a bounded number of attempts', async () => {
      mockProbe({ status: 503 });

      renderHook(() => useRunLiveUpdates(runId, vi.fn()));

      for (let attempt = 0; attempt < MAX_RECONNECT_ATTEMPTS + 3; attempt += 1) {
        await closeWithError(lastSource());
        await act(async () => vi.advanceTimersByTimeAsync(RECONNECT_MAX_DELAY_MS * 2));
      }

      // La conexión inicial más el máximo de reintentos.
      expect(FakeEventSource.instances).toHaveLength(MAX_RECONNECT_ATTEMPTS + 1);
    });

    async function exhaustAttempts() {
      for (let attempt = 0; attempt < MAX_RECONNECT_ATTEMPTS; attempt += 1) {
        await closeWithError(lastSource());
        await act(async () => vi.advanceTimersByTimeAsync(RECONNECT_MAX_DELAY_MS));
      }

      await closeWithError(lastSource());
    }

    it('says it is reconnecting until the connection is back, and then refreshes', async () => {
      mockProbe({ status: 502 });

      const { result } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

      act(() => lastSource().emit('connected'));
      expect(result.current.status).toBe('connected');

      await closeWithError(lastSource());
      expect(result.current.status).toBe('reconnecting');

      await act(async () => vi.advanceTimersByTimeAsync(5_000));
      expect(result.current.status).toBe('reconnecting');

      act(() => lastSource().emit('connected'));
      expect(result.current).toMatchObject({ status: 'connected', pokemon: 1, badges: 1 });
    });

    it('refreshes also when the very first connection had failed', async () => {
      mockProbe({ status: 503 });

      const { result } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

      await closeWithError(lastSource());
      await act(async () => vi.advanceTimersByTimeAsync(5_000));
      act(() => lastSource().emit('connected'));

      expect(result.current).toMatchObject({ status: 'connected', pokemon: 1, badges: 1 });
    });

    it('goes offline when the attempts run out, and recovers with a manual retry', async () => {
      mockProbe({ status: 503 });

      const { result } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

      act(() => lastSource().emit('connected'));
      await exhaustAttempts();

      expect(result.current.status).toBe('offline');

      const opened = FakeEventSource.instances.length;

      // Un doble clic no debe abrir dos conexiones.
      act(() => {
        result.current.retry();
        result.current.retry();
      });

      expect(FakeEventSource.instances).toHaveLength(opened + 1);
      expect(result.current.status).toBe('reconnecting');

      act(() => lastSource().emit('connected'));
      expect(result.current).toMatchObject({ status: 'connected', pokemon: 1, badges: 1 });
    });

    it('gets a full round of automatic attempts after a manual retry', async () => {
      mockProbe({ status: 503 });

      const { result } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

      await exhaustAttempts();
      act(() => result.current.retry());
      await closeWithError(lastSource());

      expect(result.current.status).toBe('reconnecting');

      await act(async () => vi.advanceTimersByTimeAsync(5_000));
      await exhaustAttempts();

      expect(result.current.status).toBe('offline');
    });

    it('ignores a manual retry while it is still reconnecting on its own', async () => {
      mockProbe({ status: 503 });

      const { result } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

      await closeWithError(lastSource());
      act(() => result.current.retry());

      expect(FakeEventSource.instances).toHaveLength(1);
    });

    it('reports lost access, not a connection problem, when the last attempt finds it', async () => {
      mockProbe({ status: 503 });
      const onAccessLost = vi.fn();

      const { result } = renderHook(() => useRunLiveUpdates(runId, onAccessLost));

      for (let attempt = 0; attempt < MAX_RECONNECT_ATTEMPTS; attempt += 1) {
        await closeWithError(lastSource());
        await act(async () => vi.advanceTimersByTimeAsync(RECONNECT_MAX_DELAY_MS));
      }

      mockProbe({ status: 404 });
      await closeWithError(lastSource());

      expect(onAccessLost).toHaveBeenCalledTimes(1);
      expect(result.current.status).toBe('idle');
    });

    it('tells an expired session apart from a connection problem', async () => {
      mockProbe({ status: 401 });

      const { result } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

      await closeWithError(lastSource());

      expect(result.current.status).toBe('signed-out');
    });

    it('starts the backoff over after a successful reconnection', async () => {
      mockProbe({ status: 502 });

      renderHook(() => useRunLiveUpdates(runId, vi.fn()));

      await closeWithError(lastSource());
      await act(async () => vi.advanceTimersByTimeAsync(5_000));
      await closeWithError(lastSource());
      await act(async () => vi.advanceTimersByTimeAsync(10_000));

      act(() => lastSource().emit('connected'));

      await closeWithError(lastSource());
      await act(async () => vi.advanceTimersByTimeAsync(5_000));

      expect(FakeEventSource.instances).toHaveLength(4);
    });

    it('stops without retrying when the session expired (401)', async () => {
      mockProbe({ status: 401 });
      const onAccessLost = vi.fn();

      renderHook(() => useRunLiveUpdates(runId, onAccessLost));

      await closeWithError(lastSource());
      await act(async () => vi.advanceTimersByTimeAsync(10 * 60_000));

      expect(FakeEventSource.instances).toHaveLength(1);
      expect(onAccessLost).not.toHaveBeenCalled();
    });

    it.each([403, 404])(
      'stops and reports lost access when the run is no longer visible (%i)',
      async (status) => {
        mockProbe({ status });
        const onAccessLost = vi.fn();

        renderHook(() => useRunLiveUpdates(runId, onAccessLost));

        await closeWithError(lastSource());
        await act(async () => vi.advanceTimersByTimeAsync(10 * 60_000));

        expect(FakeEventSource.instances).toHaveLength(1);
        expect(onAccessLost).toHaveBeenCalledTimes(1);
      },
    );

    it('does not reconnect if the page was left during the check', async () => {
      let resolveProbe: (response: Response) => void = () => undefined;

      vi.stubGlobal(
        'fetch',
        vi.fn(
          () =>
            new Promise<Response>((resolve) => {
              resolveProbe = resolve;
            }),
        ),
      );

      const { unmount } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

      await closeWithError(lastSource());
      unmount();

      await act(async () => {
        resolveProbe(new Response(null, { status: 502 }));
        await vi.advanceTimersByTimeAsync(10 * 60_000);
      });

      expect(FakeEventSource.instances).toHaveLength(1);
    });
  });

  it('closes the channel when the page is left', () => {
    const { unmount } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

    const source = lastSource();

    unmount();

    expect(source.closed).toBe(true);
  });
});
