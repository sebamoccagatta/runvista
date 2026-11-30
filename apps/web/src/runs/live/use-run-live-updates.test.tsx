/**
 * @vitest-environment jsdom
 */

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useRunLiveUpdates } from './use-run-live-updates';

const runId = '660e8400-e29b-41d4-a716-446655440000';

class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];

  readonly url: string;
  readyState = FakeEventSource.OPEN;
  closed = false;

  private readonly listeners = new Map<string, Array<() => void>>();

  constructor(url: string) {
    this.url = url;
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

describe('useRunLiveUpdates', () => {
  it('opens the live channel of the run', () => {
    renderHook(() => useRunLiveUpdates(runId, vi.fn()));

    expect(FakeEventSource.instances).toHaveLength(1);
    expect(lastSource().url).toBe(`/api/runs/${runId}/events`);
  });

  it('does not open anything until there is a run', () => {
    renderHook(() => useRunLiveUpdates(undefined, vi.fn()));

    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it('keeps working in environments without EventSource', () => {
    vi.unstubAllGlobals();
    vi.stubGlobal('EventSource', undefined);

    const { result } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

    expect(result.current).toEqual({ pokemon: 0, badges: 0 });
  });

  it('counts each change so the panels know when to refresh', () => {
    const { result } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

    act(() => lastSource().emit('connected'));

    expect(result.current).toEqual({ pokemon: 0, badges: 0 });

    act(() => lastSource().emit('pokemon-changed'));
    act(() => lastSource().emit('pokemon-changed'));
    act(() => lastSource().emit('badges-changed'));

    expect(result.current).toEqual({ pokemon: 2, badges: 1 });
  });

  it('refreshes everything when the connection comes back, in case it missed something', () => {
    const { result } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

    act(() => lastSource().emit('connected'));
    act(() => lastSource().emit('connected'));

    expect(result.current).toEqual({ pokemon: 1, badges: 1 });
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

    renderHook(() => useRunLiveUpdates(runId, vi.fn()));

    const source = lastSource();

    source.readyState = FakeEventSource.CONNECTING;
    act(() => source.emit('error'));
    act(() => vi.advanceTimersByTime(60_000));

    expect(source.closed).toBe(false);
    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it('retries a few times when the server closes the connection, then gives up', () => {
    vi.useFakeTimers();

    renderHook(() => useRunLiveUpdates(runId, vi.fn()));

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const source = lastSource();

      source.readyState = FakeEventSource.CLOSED;
      act(() => source.emit('error'));
      act(() => vi.advanceTimersByTime(10_000));
    }

    // La conexión inicial más tres reintentos.
    expect(FakeEventSource.instances).toHaveLength(4);
  });

  it('closes the channel when the page is left', () => {
    const { unmount } = renderHook(() => useRunLiveUpdates(runId, vi.fn()));

    const source = lastSource();

    unmount();

    expect(source.closed).toBe(true);
  });
});
