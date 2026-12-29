/**
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RunApiError } from '../api/transport';
import {
  closeSession,
  confirmSessionUser,
  findPendingCreate,
  forgetPendingCreate,
  loseSessionUser,
  rememberPendingCreate,
  RUN_SCOPE,
} from './pending-creates';
import { sendCreate } from './send-create';

const KEY = 'runvista.pendingCreates.v1';
const ana = '11111111-1111-4111-8111-111111111111';
const beto = '22222222-2222-4222-8222-222222222222';
const runId = '33333333-3333-4333-8333-333333333333';
const id = '44444444-4444-4444-8444-444444444444';
const otherId = '55555555-5555-4555-8555-555555555555';

const stored = () => window.sessionStorage.getItem(KEY);
const record = { kind: 'run', id, runId: null, userId: ana };

beforeEach(() => {
  window.sessionStorage.clear();
  closeSession();
});

afterEach(() => vi.restoreAllMocks());

describe('pending creates', () => {
  it('stores only the kind and the ids, separately for each run', () => {
    confirmSessionUser(ana);
    rememberPendingCreate(RUN_SCOPE, id);
    rememberPendingCreate({ kind: 'pokemon', runId }, otherId);

    expect(JSON.parse(stored()!)).toEqual([
      record,
      { kind: 'pokemon', id: otherId, runId, userId: ana },
    ]);
    expect(findPendingCreate(RUN_SCOPE)).toBe(id);
    expect(findPendingCreate({ kind: 'pokemon', runId })).toBe(otherId);
    expect(findPendingCreate({ kind: 'pokemon', runId: ana })).toBeNull();
  });

  it('shows nothing until the session is confirmed, and keeps it when the session expires', () => {
    window.sessionStorage.setItem(KEY, JSON.stringify([record]));
    expect(findPendingCreate(RUN_SCOPE)).toBeNull();

    confirmSessionUser(ana);
    expect(findPendingCreate(RUN_SCOPE)).toBe(id);

    loseSessionUser();
    expect(findPendingCreate(RUN_SCOPE)).toBeNull();

    confirmSessionUser(ana);
    expect(findPendingCreate(RUN_SCOPE)).toBe(id);
  });

  it('deletes what belongs to someone else without showing it', () => {
    window.sessionStorage.setItem(KEY, JSON.stringify([record]));
    confirmSessionUser(beto);

    expect(findPendingCreate(RUN_SCOPE)).toBeNull();
    expect(stored()).toBeNull();
  });

  it('deletes everything when the session is closed', () => {
    confirmSessionUser(ana);
    rememberPendingCreate(RUN_SCOPE, id);
    closeSession();

    expect(stored()).toBeNull();
    confirmSessionUser(ana);
    expect(findPendingCreate(RUN_SCOPE)).toBeNull();
  });

  it.each([
    ['text that is not JSON', '{'],
    ['another shape', '{"id":1}'],
    ['an id that is not a UUID', JSON.stringify([{ ...record, id: 'x' }])],
    ['an unknown kind', JSON.stringify([{ ...record, kind: 'overlay' }])],
    ['a Pokémon without its run', JSON.stringify([{ ...record, kind: 'pokemon' }])],
    ['a record without a user', JSON.stringify([{ ...record, userId: null }])],
    ['extra data', JSON.stringify([{ ...record, title: 'Esmeralda' }])],
    ['null', 'null'],
  ])('ignores and removes %s', (_name, value) => {
    window.sessionStorage.setItem(KEY, value);
    confirmSessionUser(ana);

    expect(findPendingCreate(RUN_SCOPE)).toBeNull();
    expect(stored()).toBeNull();
  });

  it('works in memory when there is no storage', () => {
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    confirmSessionUser(ana);
    rememberPendingCreate(RUN_SCOPE, id);

    expect(findPendingCreate(RUN_SCOPE)).toBe(id);
    forgetPendingCreate(id);
    expect(findPendingCreate(RUN_SCOPE)).toBeNull();
  });

  it('works in memory when the storage is full', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    confirmSessionUser(ana);
    rememberPendingCreate(RUN_SCOPE, id);

    expect(findPendingCreate(RUN_SCOPE)).toBe(id);
    expect(stored()).toBeNull();
  });

  it('sends nothing without knowing who it is, so nobody inherits it', async () => {
    const send = vi.fn();

    await expect(sendCreate(RUN_SCOPE, null, send)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();

    confirmSessionUser(ana);
    expect(findPendingCreate(RUN_SCOPE)).toBeNull();
  });

  it('without storage, does not offer it to another person either', () => {
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    confirmSessionUser(ana);
    rememberPendingCreate(RUN_SCOPE, id);

    loseSessionUser();
    expect(findPendingCreate(RUN_SCOPE)).toBeNull();
    confirmSessionUser(beto);
    expect(findPendingCreate(RUN_SCOPE)).toBeNull();
    confirmSessionUser(ana);
    expect(findPendingCreate(RUN_SCOPE)).toBeNull();
  });
});

describe('sendCreate', () => {
  const unknown = () => new RunApiError('', 500, 'WRITE_OUTCOME_UNKNOWN');
  const busy = () => new RunApiError('', 503, 'DATABASE_BUSY');
  const sent: string[] = [];

  const attempt = (result: Error | null) =>
    sendCreate(RUN_SCOPE, findPendingCreate(RUN_SCOPE), async (sentId) => {
      // Ya tiene que estar anotado cuando sale la solicitud.
      expect(JSON.parse(stored()!)).toMatchObject([{ id: sentId }]);
      sent.push(sentId);
      if (result) throw result;
    }).catch(() => undefined);

  beforeEach(() => {
    sent.length = 0;
    confirmSessionUser(ana);
  });

  it('keeps the id of an uncertain attempt until it is confirmed, and then uses another', async () => {
    await attempt(unknown());
    await attempt(null);
    expect(stored()).toBeNull();
    await attempt(null);

    expect(sent[1]).toBe(sent[0]);
    expect(sent[2]).not.toBe(sent[0]);
  });

  it('forgets a first attempt that was rejected', async () => {
    await attempt(busy());
    expect(stored()).toBeNull();
  });

  it('does not forget the uncertain attempt because a retry was rejected', async () => {
    await attempt(unknown());
    await attempt(busy());
    await attempt(new RunApiError('', 401, 'UNAUTHORIZED'));
    await attempt(null);

    expect(new Set(sent).size).toBe(1);
  });

  it('uses another id after a conflict', async () => {
    await attempt(unknown());
    await attempt(new RunApiError('', 409, 'ID_CONFLICT'));
    expect(stored()).toBeNull();
    await attempt(null);

    expect(sent[2]).not.toBe(sent[0]);
  });

  it('a late answer only settles its own id, whatever came after it', async () => {
    const pokemon = { kind: 'pokemon', runId } as const;
    let answer!: (error?: Error) => void;
    const late = () =>
      sendCreate(
        pokemon,
        null,
        () =>
          new Promise<void>((done, fail) => (answer = (error) => (error ? fail(error) : done()))),
      ).catch(() => undefined);

    for (const error of [undefined, busy(), unknown()]) {
      const first = late();

      // Se descarta, y empiezan otra intención en la misma partida y otra en una distinta.
      forgetPendingCreate(findPendingCreate(pokemon)!);
      rememberPendingCreate(pokemon, id);
      rememberPendingCreate({ ...pokemon, runId: beto }, otherId);
      const before = stored();
      answer(error);
      await first;
      expect(stored()).toBe(before);

      closeSession();
      confirmSessionUser(ana);
    }

    // Lo mismo si en el medio cambió la persona.
    const first = late();
    confirmSessionUser(beto);
    rememberPendingCreate(pokemon, id);
    answer(unknown());
    await first;
    expect(JSON.parse(stored()!)).toMatchObject([{ id, userId: beto }]);
  });
});
