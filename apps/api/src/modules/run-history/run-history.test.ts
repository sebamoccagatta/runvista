import { getGameBadges, getGameLeague } from '@runvista/pokemon/badges';
import { POKEMON_GAMES } from '@runvista/pokemon';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  HISTORY_ACTIONS_PER_MINUTE,
  HISTORY_EVENTS_PER_ACTION,
  HistoryLimits,
  HistoryRateLimitedError,
  MAX_TRACKED_KEYS,
} from './history-limits.js';
import { runEventDataSchemas, type NewRunEvent } from './run-event.schemas.js';
import { parseSequence, toRunEventView } from './run-event.view.js';
import { InvalidRunEventError, RunHistory, TooManyRunEventsError } from './run-history.js';

const runId = '660e8400-e29b-41d4-a716-446655440000';
const actorId = '550e8400-e29b-41d4-a716-446655440000';
const badge: NewRunEvent = { type: 'BADGE_OBTAINED', data: { key: 'kanto-boulder' } };

function createHistory(limits = new HistoryLimits()) {
  const create = vi.fn().mockResolvedValue({ id: 'event', sequence: 7n });

  return {
    create,
    history: new RunHistory({ runEvent: { create } } as never, runId, actorId, limits),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('run event data', () => {
  it('rejects unknown fields, so nobody stores a full copy by accident', async () => {
    const { create, history } = createHistory();
    const event = {
      type: 'BADGE_OBTAINED',
      data: { key: 'a', team: [] },
    } as unknown as NewRunEvent;

    await expect(history.record(event)).rejects.toBeInstanceOf(InvalidRunEventError);
    expect(create).not.toHaveBeenCalled();
  });

  it('cleans text that PostgreSQL would reject inside JSONB', () => {
    const { nickname } = runEventDataSchemas.POKEMON_REGISTERED.parse({
      speciesId: 25,
      nickname: 'a\0b\ud83d 😀',
    });

    expect(nickname).toBe('ab\ufffd 😀');
  });

  it.each([
    ['joined emoji', '👩‍👩‍👧‍👦🏳️‍🌈'],
    ['skin tone and flag', '👍🏽🇦🇷'],
    ['combining accents', 'n\u0303 e\u0301'],
    ['other scripts', 'ピカチュウ 피카츄 بيكاتشو'],
    ['control and private characters', '\u0001\t\n\ue000\uffff'],
    ['a literal escape', '\\u0000 \\ud83d'],
    ['fifty characters of emoji', '😀'.repeat(25)],
  ])('keeps valid text untouched: %s', (_name, nickname) => {
    const input = Object.freeze({ speciesId: 25, nickname });

    expect(runEventDataSchemas.POKEMON_REGISTERED.parse(input)).toEqual(input);
  });

  it('cleans a copy, never what it receives', async () => {
    const { create, history } = createHistory();
    const data = Object.freeze({ speciesId: 25, nickname: 'a\0\ud83d' });

    await history.record({ type: 'POKEMON_REGISTERED', pokemonId: runId, data });

    expect(data.nickname).toBe('a\0\ud83d');
    expect(create.mock.calls[0]![0].data.data.nickname).toBe('a\ufffd');
  });

  it('accepts replacing the twenty custom rules at their full length', () => {
    const text = 'ñ'.repeat(200);
    const custom = [
      ...Array.from({ length: 20 }, () => ({ from: text, to: null })),
      ...Array.from({ length: 20 }, () => ({ from: null, to: text })),
    ];

    const change = {
      preset: { from: 'hardcore-randomlocke', to: 'custom' },
      // Las ocho reglas automáticas y las informativas, todas a la vez.
      rules: Array.from({ length: 12 }, (_, i) => ({
        key: `rule-${i}`,
        from: 'warning',
        to: null,
      })),
      custom,
    };

    // Nada se recorta.
    expect(runEventDataSchemas.RULES_CHANGED.parse(change)).toEqual(change);
    expect(
      runEventDataSchemas.RULES_CHANGED.safeParse({ custom: [...custom, custom[0]] }).success,
    ).toBe(false);
  });
});

describe('history limits', () => {
  // El límite solo sirve si no hay otro camino para agregar historial.
  it('leaves RunHistory as the only code that writes events, always behind writeToRun', () => {
    const root = fileURLToPath(new URL('../..', import.meta.url));
    const sources = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .map((path) => path.replaceAll('\\', '/'))
      .filter((path) => path.endsWith('.ts') && !path.endsWith('.test.ts'))
      .filter((path) => !path.startsWith('generated/'))
      .map((path) => ({ path, source: readFileSync(`${root}/${path}`, 'utf8') }));
    const using = (pattern: RegExp) =>
      sources.filter(({ source }) => pattern.test(source)).map(({ path }) => path);

    expect(
      using(/runEvent\s*\.\s*(create|update|upsert|delete)|(INTO|UPDATE|FROM)\s+"RunEvent"/),
    ).toEqual(['modules/run-history/run-history.ts']);
    expect(using(/new RunHistory\(/)).toEqual(['modules/runs/run-write.ts']);
  });

  it('also counts corrections', async () => {
    const limits = new HistoryLimits();

    for (let i = 0; i < HISTORY_ACTIONS_PER_MINUTE; i += 1) limits.countAction(actorId, runId);

    const { create, history } = createHistory(limits);
    const correction: NewRunEvent = {
      type: 'CORRECTION',
      data: { kind: 'SPECIES_CHANGED', speciesId: 25, nickname: null, previousSpeciesId: 26 },
    };

    await expect(history.record(correction)).rejects.toBeInstanceOf(HistoryRateLimitedError);
    expect(create).not.toHaveBeenCalled();
  });

  it('does not let one action leave any number of events', async () => {
    const { create, history } = createHistory();

    for (let i = 0; i < HISTORY_EVENTS_PER_ACTION; i += 1) await history.record(badge);

    await expect(history.record(badge)).rejects.toBeInstanceOf(TooManyRunEventsError);
    expect(create).toHaveBeenCalledTimes(HISTORY_EVENTS_PER_ACTION);
  });

  it('keeps a bounded number of keys and drops the expired ones', () => {
    let now = 0;
    const limits = new HistoryLimits(() => now);

    for (let i = 0; i < MAX_TRACKED_KEYS + 500; i += 1) limits.countAction(`person-${i}`, runId);
    expect(limits.trackedKeys).toBe(MAX_TRACKED_KEYS);

    now = 60_000;
    limits.countAction(actorId, runId);
    expect(limits.trackedKeys).toBe(1);
  });

  it('leaves room for marking a whole game and every objective in one minute', () => {
    const longest = Math.max(
      ...POKEMON_GAMES.map(({ id }) => getGameBadges(id).length + (getGameLeague(id)?.length ?? 0)),
    );

    expect(longest).toBeGreaterThan(8);
    expect(longest + 30).toBeLessThanOrEqual(HISTORY_ACTIONS_PER_MINUTE);
  });

  it('limits each person and run on their own, and recovers with time', () => {
    let now = 0;
    const limits = new HistoryLimits(() => now);

    for (let i = 0; i < HISTORY_ACTIONS_PER_MINUTE; i += 1) limits.countAction('a', 'run-1');

    expect(() => limits.countAction('a', 'run-1')).toThrow(HistoryRateLimitedError);
    expect(() => limits.countAction('a', 'run-2')).not.toThrow();
    expect(() => limits.countAction('b', 'run-1')).not.toThrow();

    now = 60_000;
    expect(() => limits.countAction('a', 'run-1')).not.toThrow();
  });

  it('counts an action once, however many events it leaves', async () => {
    const limits = new HistoryLimits();
    const count = vi.spyOn(limits, 'countAction');
    const { history } = createHistory(limits);

    await history.record(badge);
    await history.record(badge);

    expect(count).toHaveBeenCalledOnce();
    expect(history.lastSequence).toBe(7n);
  });

  it('checks the volume on one of every 97 rows and warns once a day', async () => {
    let now = 0;
    const limits = new HistoryLimits(() => now);
    const findFirst = vi.fn().mockResolvedValue({ sequence: 1n });
    const prisma = { runEvent: { findFirst } } as never;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await limits.checkVolume(prisma, runId, 98n);
    expect(findFirst).not.toHaveBeenCalled();

    await limits.checkVolume(prisma, runId, 97n);
    await limits.checkVolume(prisma, runId, 194n);
    expect(warn).toHaveBeenCalledOnce();

    now = 24 * 60 * 60_000;
    await limits.checkVolume(prisma, runId, 97n);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('never fails because of the volume check', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const findFirst = vi.fn().mockRejectedValue(new Error('secret SQL'));

    await new HistoryLimits().checkVolume({ runEvent: { findFirst } } as never, runId, 97n);

    expect(warn).toHaveBeenCalledExactlyOnceWith('[Runvista History] VOLUME_CHECK_FAILED');
  });
});

describe('run event view', () => {
  const row = {
    id: 'event',
    sequence: 9_007_199_254_740_993n,
    type: 'BADGE_OBTAINED',
    occurredAt: new Date(0),
    pokemonId: null,
    parentId: null,
    data: { key: 'kanto-boulder' },
    voidedAt: null,
    actor: { displayName: 'Ash' },
  };

  it('keeps every digit of the sequence through JSON', () => {
    const view = JSON.parse(JSON.stringify(toRunEventView(row)));

    expect(view.sequence).toBe('9007199254740993');
    expect(parseSequence(view.sequence)).toBe(row.sequence);
    expect(view.actorName).toBe('Ash');
  });

  it.each([
    ['an unknown type', { type: 'FROM_THE_FUTURE' }],
    ['a name inherited from Object', { type: 'constructor' }],
    ['unreadable data', { data: { key: 5 } }],
  ])('shows the line without details for %s', (_name, change) => {
    expect(toRunEventView({ ...row, ...change }).data).toBeNull();
  });

  it('has no author once the account is gone', () => {
    expect(toRunEventView({ ...row, actor: null }).actorName).toBeNull();
  });

  it.each(['', '0', '-1', '1.5', '1e3', ' 1', '01', '9223372036854775808', '1'.repeat(400)])(
    'rejects %j as a cursor',
    (value) => {
      expect(parseSequence(value)).toBeNull();
    },
  );
});
