import { describe, expect, it } from 'vitest';

import { resolveDatabasePoolSettings } from './pool-settings.js';

describe('resolveDatabasePoolSettings', () => {
  it('uses small defaults suited to Neon Free and a single 512 MB instance', () => {
    expect(resolveDatabasePoolSettings({})).toEqual({
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 15_000,
    });
  });

  it('closes idle connections quickly, so the pool does not hold the database awake', () => {
    expect(resolveDatabasePoolSettings({}).idleTimeoutMillis).toBeLessThanOrEqual(60_000);
  });

  it('waits long enough for a compute that is waking up from scale-to-zero', () => {
    expect(resolveDatabasePoolSettings({}).connectionTimeoutMillis).toBeGreaterThanOrEqual(5_000);
  });

  it('accepts overrides from the environment', () => {
    expect(
      resolveDatabasePoolSettings({
        DATABASE_POOL_MAX: '3',
        DATABASE_POOL_IDLE_TIMEOUT_MS: ' 5000 ',
        DATABASE_POOL_CONNECTION_TIMEOUT_MS: '20000',
      }),
    ).toEqual({ max: 3, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 20_000 });
  });

  it('treats empty values as unset', () => {
    expect(resolveDatabasePoolSettings({ DATABASE_POOL_MAX: '' }).max).toBe(5);
  });

  it.each(['0', '51', '-1', '2.5', 'abc'])('rejects an invalid pool size: %s', (value) => {
    expect(() => resolveDatabasePoolSettings({ DATABASE_POOL_MAX: value })).toThrow(
      'DATABASE_POOL_MAX must be an integer between 1 and 50',
    );
  });

  it('rejects timeouts out of range', () => {
    expect(() => resolveDatabasePoolSettings({ DATABASE_POOL_IDLE_TIMEOUT_MS: '10' })).toThrow(
      'DATABASE_POOL_IDLE_TIMEOUT_MS',
    );
    expect(() =>
      resolveDatabasePoolSettings({ DATABASE_POOL_CONNECTION_TIMEOUT_MS: '999999999' }),
    ).toThrow('DATABASE_POOL_CONNECTION_TIMEOUT_MS');
  });
});
