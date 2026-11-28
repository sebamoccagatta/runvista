import { afterEach, describe, expect, it, vi } from 'vitest';

import { overlayEventBus, type OverlayEvent } from './overlay-events.js';

const runId = '660e8400-e29b-41d4-a716-446655440000';
const otherRunId = '770e8400-e29b-41d4-a716-446655440000';

const subscriptions: Array<() => void> = [];

function listen(run: string) {
  const listener = vi.fn<(event: OverlayEvent) => void>();

  subscriptions.push(overlayEventBus.subscribe(run, listener));

  return listener;
}

afterEach(() => {
  subscriptions.splice(0).forEach((unsubscribe) => unsubscribe());
});

describe('overlayEventBus.notifyBadges', () => {
  it('tells the overlays of the run that their badges changed', () => {
    const listener = listen(runId);

    overlayEventBus.notifyBadges(runId);

    expect(listener).toHaveBeenCalledWith({ type: 'badges-changed', runId });
  });

  it('does not reach the overlays of another run', () => {
    const listener = listen(otherRunId);

    overlayEventBus.notifyBadges(runId);

    expect(listener).not.toHaveBeenCalled();
  });
});
