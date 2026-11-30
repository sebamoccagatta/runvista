import { describe, expect, it } from 'vitest';

import { TwitchOAuthStateStore } from './twitch.state-store.js';

const TTL_MS = 600_000;

describe('TwitchOAuthStateStore', () => {
  it('generates a cryptographic state', () => {
    const { state } = new TwitchOAuthStateStore().issue();

    expect(state).toMatch(/^[a-f0-9]{64}$/);
  });

  it('generates different states', () => {
    const store = new TwitchOAuthStateStore();

    expect(store.issue().state).not.toBe(store.issue().state);
  });

  it('keeps nothing in memory for a state that is issued but never used', () => {
    const store = new TwitchOAuthStateStore();

    for (let index = 0; index < 5_000; index += 1) {
      store.issue();
    }

    // Una emisión no ocupa lugar: un anónimo no puede agotar nada llamando al login.
    expect(store.issue().cookieValue).toMatch(/^[a-f0-9]{64}\.\d+$/);
  });

  it('consumes a valid state only once', () => {
    const store = new TwitchOAuthStateStore();

    const { state, cookieValue } = store.issue();

    expect(store.consume(cookieValue, state)).toBe(true);
    expect(store.consume(cookieValue, state)).toBe(false);
  });

  it('rejects a state that does not match the cookie', () => {
    const store = new TwitchOAuthStateStore();

    const { cookieValue } = store.issue();

    expect(store.consume(cookieValue, 'a'.repeat(64))).toBe(false);
  });

  it('rejects a missing or malformed cookie value', () => {
    const store = new TwitchOAuthStateStore();

    const { state } = store.issue();

    expect(store.consume(undefined, state)).toBe(false);
    expect(store.consume('', state)).toBe(false);
    expect(store.consume(state, state)).toBe(false);
    expect(store.consume(`${state}.not-a-number`, state)).toBe(false);
  });

  it('rejects a malformed received state', () => {
    const store = new TwitchOAuthStateStore();

    const { cookieValue } = store.issue();

    expect(store.consume(cookieValue, 'zz')).toBe(false);
  });

  it('rejects expired states', () => {
    let currentTime = 1_000;

    const store = new TwitchOAuthStateStore(TTL_MS, () => currentTime);

    const { state, cookieValue } = store.issue();

    currentTime += TTL_MS + 1;

    expect(store.consume(cookieValue, state)).toBe(false);
  });

  it('allows a valid state before expiration', () => {
    let currentTime = 1_000;

    const store = new TwitchOAuthStateStore(TTL_MS, () => currentTime);

    const { state, cookieValue } = store.issue();

    currentTime += 300_000;

    expect(store.consume(cookieValue, state)).toBe(true);
  });

  it('forgets used states once they would have expired anyway', () => {
    let currentTime = 1_000;

    const store = new TwitchOAuthStateStore(TTL_MS, () => currentTime);

    const first = store.issue();

    expect(store.consume(first.cookieValue, first.state)).toBe(true);

    currentTime += TTL_MS + 1;

    const second = store.issue();

    // Consumir otro state limpia el registro; el primero ya vencía por sí solo.
    expect(store.consume(second.cookieValue, second.state)).toBe(true);
    expect(store.consume(first.cookieValue, first.state)).toBe(false);
  });
});
