import { describe, expect, it } from 'vitest';

import { ConnectionLimiter } from './connection-limit.js';

describe('ConnectionLimiter', () => {
  it('reserves slots until a key is full', () => {
    const limiter = new ConnectionLimiter();

    expect(limiter.tryAcquire([['ip:a', 2]])).not.toBeNull();
    expect(limiter.tryAcquire([['ip:a', 2]])).not.toBeNull();
    expect(limiter.tryAcquire([['ip:a', 2]])).toBeNull();
  });

  it('frees a slot when its connection ends', () => {
    const limiter = new ConnectionLimiter();

    const release = limiter.tryAcquire([['ip:a', 1]]);

    expect(limiter.tryAcquire([['ip:a', 1]])).toBeNull();

    release?.();

    expect(limiter.tryAcquire([['ip:a', 1]])).not.toBeNull();
  });

  it('ignores a second release of the same connection', () => {
    const limiter = new ConnectionLimiter();

    const first = limiter.tryAcquire([['ip:a', 2]]);

    limiter.tryAcquire([['ip:a', 2]]);

    first?.();
    first?.();

    // Una liberación doble no puede liberar el lugar de otra conexión.
    expect(limiter.count('ip:a')).toBe(1);
    expect(limiter.tryAcquire([['ip:a', 2]])).not.toBeNull();
    expect(limiter.tryAcquire([['ip:a', 2]])).toBeNull();
  });

  it('keeps keys independent', () => {
    const limiter = new ConnectionLimiter();

    limiter.tryAcquire([['ip:a', 1]]);

    expect(limiter.tryAcquire([['ip:b', 1]])).not.toBeNull();
  });

  it('reserves nothing when any of the keys is full', () => {
    const limiter = new ConnectionLimiter();

    limiter.tryAcquire([['overlay:x', 1]]);

    expect(
      limiter.tryAcquire([
        ['ip:a', 5],
        ['overlay:x', 1],
      ]),
    ).toBeNull();

    // La IP no quedó ocupada por el intento fallido.
    expect(limiter.count('ip:a')).toBe(0);
  });

  it('does not keep keys that have no connections', () => {
    const limiter = new ConnectionLimiter();

    const release = limiter.tryAcquire([['ip:a', 1]]);

    release?.();

    expect(limiter.count('ip:a')).toBe(0);
  });
});
