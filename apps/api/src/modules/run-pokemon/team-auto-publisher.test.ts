import { describe, expect, it, vi } from 'vitest';

import { createTeamAutoPublisher } from './team-auto-publisher.js';

const actorId = '550e8400-e29b-41d4-a716-446655440000';
const runId = '660e8400-e29b-41d4-a716-446655440000';

const published = { version: 4, publishedAt: new Date(), pokemon: [] };

function setup(publishIfChanged: ReturnType<typeof vi.fn>) {
  const notify = vi.fn();
  const publish = createTeamAutoPublisher({ service: { publishIfChanged }, notify });

  return { notify, publish };
}

describe('team auto publisher', () => {
  it('tells the overlays when the visible team changed', async () => {
    const { notify, publish } = setup(
      vi.fn().mockResolvedValue({ found: true, changed: true, publication: published }),
    );

    await publish(actorId, runId);

    expect(notify).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith(runId, 4);
  });

  it('stays silent when nothing visible changed', async () => {
    const { notify, publish } = setup(vi.fn().mockResolvedValue({ found: true, changed: false }));

    await publish(actorId, runId);

    expect(notify).not.toHaveBeenCalled();
  });

  it('stays silent when the run is not the actor’s', async () => {
    const { notify, publish } = setup(vi.fn().mockResolvedValue({ found: false }));

    await publish(actorId, runId);

    expect(notify).not.toHaveBeenCalled();
  });

  it('asks the service for the right actor and run', async () => {
    const publishIfChanged = vi.fn().mockResolvedValue({ found: true, changed: false });
    const { publish } = setup(publishIfChanged);

    await publish(actorId, runId);

    expect(publishIfChanged).toHaveBeenCalledWith(actorId, runId);
  });

  it('retries after a transaction conflict and then publishes', async () => {
    const publishIfChanged = vi
      .fn()
      .mockRejectedValueOnce({ code: 'P2034' })
      .mockRejectedValueOnce({ code: 'P2034' })
      .mockResolvedValue({ found: true, changed: true, publication: published });
    const { notify, publish } = setup(publishIfChanged);

    await publish(actorId, runId);

    expect(publishIfChanged).toHaveBeenCalledTimes(3);
    expect(notify).toHaveBeenCalledWith(runId, 4);
  });

  it('gives up after three conflicts and reports the error', async () => {
    const conflict = { code: 'P2034' };
    const publishIfChanged = vi.fn().mockRejectedValue(conflict);
    const { notify, publish } = setup(publishIfChanged);

    await expect(publish(actorId, runId)).rejects.toBe(conflict);

    expect(publishIfChanged).toHaveBeenCalledTimes(3);
    expect(notify).not.toHaveBeenCalled();
  });

  it('does not retry an error that is not a conflict', async () => {
    const failure = new Error('database down');
    const publishIfChanged = vi.fn().mockRejectedValue(failure);
    const { publish } = setup(publishIfChanged);

    await expect(publish(actorId, runId)).rejects.toBe(failure);

    expect(publishIfChanged).toHaveBeenCalledOnce();
  });
});
