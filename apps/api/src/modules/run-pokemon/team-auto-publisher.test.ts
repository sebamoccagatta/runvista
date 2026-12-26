import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';

import { createTeamAutoPublisher } from './team-auto-publisher.js';

const runId = '660e8400-e29b-41d4-a716-446655440000';

const published = { version: 4, publishedAt: new Date(), pokemon: [] };

function setup(synchronize: ReturnType<typeof vi.fn>) {
  const notify = vi.fn();
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const publish = createTeamAutoPublisher({ synchronizer: { synchronize }, notify, logger });

  return { logger, notify, publish };
}

describe('team auto publisher', () => {
  it('tells the overlays when the visible team changed', async () => {
    const { notify, publish } = setup(
      vi.fn().mockResolvedValue({ found: true, changed: true, publication: published }),
    );

    await publish(runId);

    expect(notify).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith(runId, 4);
  });

  it('stays silent when nothing visible changed', async () => {
    const { notify, publish } = setup(vi.fn().mockResolvedValue({ found: true, changed: false }));

    await publish(runId);

    expect(notify).not.toHaveBeenCalled();
  });

  it('stays silent when the run no longer exists', async () => {
    const { notify, publish } = setup(vi.fn().mockResolvedValue({ found: false }));

    await publish(runId);

    expect(notify).not.toHaveBeenCalled();
  });

  it('synchronizes by run only, without an actor', async () => {
    const synchronize = vi.fn().mockResolvedValue({ found: true, changed: false });
    const { publish } = setup(synchronize);

    await publish(runId);

    expect(synchronize).toHaveBeenCalledExactlyOnceWith(runId);
  });

  it('retries after a transaction conflict and then publishes', async () => {
    const synchronize = vi
      .fn()
      .mockRejectedValueOnce({ code: 'P2034' })
      .mockRejectedValueOnce({ code: 'P2034' })
      .mockResolvedValue({ found: true, changed: true, publication: published });
    const { notify, publish } = setup(synchronize);

    await publish(runId);

    expect(synchronize).toHaveBeenCalledTimes(3);
    expect(notify).toHaveBeenCalledWith(runId, 4);
  });

  it('reports a team that fails validation without retrying it', async () => {
    const invalid = new ZodError([]);
    const synchronize = vi.fn().mockRejectedValue(invalid);
    const { publish } = setup(synchronize);

    await expect(publish(runId)).rejects.toBe(invalid);

    expect(synchronize).toHaveBeenCalledOnce();
  });
});

describe('recovery of a failed team publication', () => {
  const conflict = { code: 'P2034' };
  const outage = { code: 'P1017' };
  const otherRunId = '770e8400-e29b-41d4-a716-446655440000';

  const changed = (version: number) => ({
    found: true,
    changed: true,
    publication: { ...published, version },
  });

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;

    const promise = new Promise<T>((onResolve, onReject) => {
      resolve = onResolve;
      reject = onReject;
    });

    return { promise, resolve, reject };
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('publishes later when the last change exhausts its immediate attempts', async () => {
    const synchronize = vi
      .fn()
      .mockRejectedValueOnce(conflict)
      .mockRejectedValueOnce(conflict)
      .mockRejectedValueOnce(conflict)
      .mockResolvedValue(changed(5));
    const { logger, notify, publish } = setup(synchronize);

    await publish(runId);

    expect(synchronize).toHaveBeenCalledTimes(3);
    expect(notify).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(1_000);

    expect(notify).toHaveBeenCalledExactlyOnceWith(runId, 5);
    expect(logger.error).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('recovers from a lost database connection, which is not a conflict', async () => {
    const synchronize = vi.fn().mockRejectedValueOnce(outage).mockResolvedValue(changed(2));
    const { notify, publish } = setup(synchronize);

    await publish(runId);

    // Sin conexión no tiene sentido insistir en el momento: demoraría la respuesta.
    expect(synchronize).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(1_000);

    expect(notify).toHaveBeenCalledExactlyOnceWith(runId, 2);
  });

  it('waits longer each time, then abandons and logs it once', async () => {
    const startedAt = Date.now();
    const attempts: number[] = [];
    const synchronize = vi.fn(async () => {
      attempts.push(Date.now() - startedAt);
      throw outage;
    });
    const { logger, notify, publish } = setup(synchronize);

    await publish(runId);
    await vi.advanceTimersByTimeAsync(60 * 60_000);

    expect(attempts).toEqual([0, 1_000, 3_000, 7_000, 15_000, 31_000, 61_000, 91_000, 121_000]);
    expect(logger.error).toHaveBeenCalledOnce();
    expect(logger.error).toHaveBeenCalledWith(
      { err: outage, runId, retries: 8 },
      expect.stringContaining('abandoned'),
    );
    expect(notify).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts over with the next change after abandoning', async () => {
    const synchronize = vi.fn().mockRejectedValue(outage);
    const { notify, publish } = setup(synchronize);

    await publish(runId);
    await vi.advanceTimersByTimeAsync(200_000);

    synchronize.mockResolvedValue(changed(3));
    await publish(runId);

    expect(notify).toHaveBeenCalledExactlyOnceWith(runId, 3);
  });

  it('drops the pending retry when a newer change gets published', async () => {
    const synchronize = vi.fn().mockRejectedValueOnce(outage).mockResolvedValue(changed(2));
    const { notify, publish } = setup(synchronize);

    await publish(runId);
    await publish(runId);
    await vi.advanceTimersByTimeAsync(200_000);

    expect(synchronize).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledOnce();
  });

  it('keeps a retry created while an older publication was still running', async () => {
    const older = deferred<unknown>();
    const synchronize = vi
      .fn()
      .mockReturnValueOnce(older.promise)
      .mockRejectedValueOnce(outage)
      .mockResolvedValue(changed(3));
    const { notify, publish } = setup(synchronize);

    // La primera leyó el equipo antes del segundo cambio: su éxito no lo incluye.
    const first = publish(runId);
    await publish(runId);
    older.resolve(changed(2));
    await first;
    await vi.advanceTimersByTimeAsync(1_000);

    expect(notify.mock.calls).toEqual([
      [runId, 2],
      [runId, 3],
    ]);
  });

  it('keeps a single retry per run however many changes fail', async () => {
    const synchronize = vi.fn().mockRejectedValue(outage);
    const { publish } = setup(synchronize);

    await Promise.all(Array.from({ length: 20 }, () => publish(runId)));

    expect(vi.getTimerCount()).toBe(1);

    await publish(otherRunId);

    expect(vi.getTimerCount()).toBe(2);
  });

  it('ignores the failure of a retry that a newer change already replaced', async () => {
    const running = deferred<unknown>();
    const synchronize = vi
      .fn()
      .mockRejectedValueOnce(outage)
      .mockReturnValueOnce(running.promise)
      .mockResolvedValue(changed(4));
    const { logger, notify, publish } = setup(synchronize);

    await publish(runId);
    await vi.advanceTimersByTimeAsync(1_000);
    await publish(runId);
    running.reject(outage);
    await vi.advanceTimersByTimeAsync(200_000);

    expect(synchronize).toHaveBeenCalledTimes(3);
    expect(notify).toHaveBeenCalledExactlyOnceWith(runId, 4);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('limits how many runs recover at the same time', async () => {
    const gate = deferred<unknown>();
    const synchronize = vi.fn().mockRejectedValue(outage);
    const { notify, publish } = setup(synchronize);

    await Promise.all(Array.from({ length: 6 }, (_, index) => publish(`run-${index}`)));

    synchronize.mockClear();
    synchronize.mockReturnValue(gate.promise);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(synchronize).toHaveBeenCalledTimes(2);

    gate.resolve(changed(2));
    await vi.advanceTimersByTimeAsync(0);

    expect(notify).toHaveBeenCalledTimes(6);
  });

  it('refuses new recoveries over the memory limit instead of growing', async () => {
    const { publish } = setup(vi.fn().mockRejectedValue(outage));

    for (let index = 0; index < 500; index += 1) {
      await publish(`run-${index}`);
    }

    await expect(publish('one-too-many')).rejects.toBe(outage);
    expect(vi.getTimerCount()).toBe(500);
  });

  it('tells OBS when the team was saved but its confirmation was lost', async () => {
    const synchronize = vi
      .fn()
      .mockRejectedValueOnce(outage)
      .mockResolvedValue({ found: true, changed: false, version: 7 });
    const { notify, publish } = setup(synchronize);

    await publish(runId);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(notify).toHaveBeenCalledExactlyOnceWith(runId, 7);
  });

  it('stops silently when the run was deleted meanwhile', async () => {
    const synchronize = vi.fn().mockRejectedValueOnce(outage).mockResolvedValue({ found: false });
    const { logger, notify, publish } = setup(synchronize);

    await publish(runId);
    await vi.advanceTimersByTimeAsync(200_000);

    expect(synchronize).toHaveBeenCalledTimes(2);
    expect(notify).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('cancels pending retries on close and accepts no new ones', async () => {
    const synchronize = vi.fn().mockRejectedValue(outage);
    const { logger, publish } = setup(synchronize);

    await publish(runId);
    await publish.close();

    expect(vi.getTimerCount()).toBe(0);
    expect(logger.warn).toHaveBeenLastCalledWith(
      { runIds: [runId] },
      expect.stringContaining('shutdown'),
    );

    await expect(publish(runId)).rejects.toBe(outage);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits on close for the retry that is using the database', async () => {
    const running = deferred<unknown>();
    const synchronize = vi.fn().mockRejectedValueOnce(outage).mockReturnValueOnce(running.promise);
    const { publish } = setup(synchronize);

    await publish(runId);
    await vi.advanceTimersByTimeAsync(1_000);

    const closed = vi.fn();
    const closing = publish.close().then(closed);

    await vi.advanceTimersByTimeAsync(0);
    expect(closed).not.toHaveBeenCalled();

    running.reject(outage);
    await closing;

    expect(vi.getTimerCount()).toBe(0);
  });
});
