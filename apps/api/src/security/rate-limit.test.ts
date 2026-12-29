import { describe, expect, it } from 'vitest';

import { buildApp } from '../app.js';
import {
  createDefaultRateLimitRules,
  FixedWindowRateLimiter,
  type RateLimitRule,
} from './rate-limit.js';

describe('FixedWindowRateLimiter', () => {
  it('allows requests up to the limit and rejects the next one', () => {
    const limiter = new FixedWindowRateLimiter(() => 1_000);

    expect(limiter.hit('a', 2, 60_000).allowed).toBe(true);
    expect(limiter.hit('a', 2, 60_000).allowed).toBe(true);
    expect(limiter.hit('a', 2, 60_000).allowed).toBe(false);
  });

  it('keeps a separate count per key', () => {
    const limiter = new FixedWindowRateLimiter(() => 1_000);

    limiter.hit('a', 1, 60_000);

    expect(limiter.hit('a', 1, 60_000).allowed).toBe(false);
    expect(limiter.hit('b', 1, 60_000).allowed).toBe(true);
  });

  it('starts a new window once the previous one ends', () => {
    let currentTime = 1_000;

    const limiter = new FixedWindowRateLimiter(() => currentTime);

    limiter.hit('a', 1, 60_000);

    expect(limiter.hit('a', 1, 60_000).allowed).toBe(false);

    currentTime += 60_000;

    expect(limiter.hit('a', 1, 60_000).allowed).toBe(true);
  });

  it('tells how long to wait, at least one second', () => {
    let currentTime = 0;

    const limiter = new FixedWindowRateLimiter(() => currentTime);

    limiter.hit('a', 1, 60_000);

    currentTime = 59_900;

    expect(limiter.hit('a', 1, 60_000).retryAfterSeconds).toBe(1);

    currentTime = 10_000;

    expect(limiter.hit('a', 1, 60_000).retryAfterSeconds).toBe(50);
  });

  it('when full of live keys, drops the one about to expire, not one just renewed', () => {
    let now = 0;
    const limiter = new FixedWindowRateLimiter(() => now, 3);

    limiter.hit('renewed', 1, 60_000);
    now = 30_000;
    limiter.hit('older', 1, 60_000);
    now = 60_000;
    limiter.hit('renewed', 1, 60_000);
    now = 61_000;
    limiter.hit('c', 1, 60_000);

    // No hay lugar, pero quien llega no se rechaza.
    expect(limiter.hit('d', 1, 60_000).allowed).toBe(true);
    expect(limiter.size).toBe(3);
    expect(limiter.hit('renewed', 1, 60_000).allowed).toBe(false);
    // Costo aceptado: la descartada empieza de nuevo.
    expect(limiter.hit('older', 1, 60_000).allowed).toBe(true);
  });

  it('does not grow without bound when addresses keep changing', () => {
    const limiter = new FixedWindowRateLimiter(() => 1_000);

    for (let index = 0; index < 60_000; index += 1) {
      limiter.hit(`ip-${index}`, 10, 60_000);
    }

    expect(limiter.size).toBeLessThanOrEqual(50_000);
  });
});

const tinyRules: RateLimitRule[] = [
  {
    name: 'login',
    limit: 3,
    windowMs: 60_000,
    matches: (request) => request.routeOptions.url === '/api/auth/twitch/login',
  },
  {
    name: 'default',
    limit: 1_000,
    windowMs: 60_000,
    matches: () => true,
  },
];

function createLimitedApp(trustProxy?: number) {
  const app = buildApp({
    rateLimit: { rules: tinyRules },
    ...(trustProxy !== undefined && { trustProxy }),
    auth: {
      twitchConfig: {
        clientId: 'test-client',
        clientSecret: 'test-secret-not-real',
        redirectUri: 'http://localhost:3211/api/auth/twitch/callback',
      } as never,
      loginService: {
        completeTwitchLogin: async () => {
          throw new Error('unused');
        },
      },
      sessions: { resolveUser: async () => null, revoke: async () => false },
      allowedOrigins: ['http://localhost:5173'],
    },
  });

  return app;
}

function login(app: ReturnType<typeof buildApp>, remoteAddress: string, headers = {}) {
  return app.inject({
    method: 'GET',
    url: '/api/auth/twitch/login',
    remoteAddress,
    headers,
  });
}

describe('rate limit hook', () => {
  it('answers 429 with Retry-After once the limit is exceeded', async () => {
    const app = createLimitedApp();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect((await login(app, '10.0.0.1')).statusCode).toBe(302);
    }

    const blocked = await login(app, '10.0.0.1');

    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toEqual({ error: 'RATE_LIMITED', message: 'Too many requests' });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(blocked.headers['cache-control']).toBe('no-store');

    await app.close();
  });

  it('does not let one address use up the limit of another', async () => {
    const app = createLimitedApp();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await login(app, '10.0.0.1');
    }

    expect((await login(app, '10.0.0.2')).statusCode).toBe(302);

    await app.close();
  });

  it('ignores X-Forwarded-For when no proxy is trusted, so it cannot be used to dodge the limit', async () => {
    const app = createLimitedApp();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await login(app, '10.0.0.1', { 'x-forwarded-for': `203.0.113.${attempt}` });
    }

    const spoofed = await login(app, '10.0.0.1', { 'x-forwarded-for': '198.51.100.99' });

    expect(spoofed.statusCode).toBe(429);

    await app.close();
  });

  it('uses the client address reported by the trusted proxy', async () => {
    const app = createLimitedApp(1);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await login(app, '10.0.0.1', { 'x-forwarded-for': '203.0.113.7' });
    }

    expect((await login(app, '10.0.0.1', { 'x-forwarded-for': '203.0.113.7' })).statusCode).toBe(
      429,
    );

    // Otro cliente detrás del mismo proxy no se ve afectado.
    expect((await login(app, '10.0.0.1', { 'x-forwarded-for': '203.0.113.8' })).statusCode).toBe(
      302,
    );

    await app.close();
  });

  it('cannot be dodged by forging X-Forwarded-For behind a trusted proxy', async () => {
    const app = createLimitedApp(1);

    // El proxy agrega al final la dirección real que vio; lo que el cliente puso antes
    // es falsificable y se ignora.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await login(app, '10.0.0.1', { 'x-forwarded-for': `6.6.6.${attempt}, 203.0.113.7` });
    }

    const forged = await login(app, '10.0.0.1', { 'x-forwarded-for': '9.9.9.9, 203.0.113.7' });

    expect(forged.statusCode).toBe(429);

    await app.close();
  });

  it('behind one ingress (TRUST_PROXY=1, Northflank) ignores every other client-supplied address header', async () => {
    const app = createLimitedApp(1);

    // El ingress agrega al final la IP que vio (203.0.113.7). Todo lo demás lo controla
    // el cliente: entradas previas de X-Forwarded-For, X-Real-IP y Forwarded.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await login(app, '10.0.0.1', {
        'x-forwarded-for': `1.1.1.${attempt}, 2.2.2.${attempt}, 203.0.113.7`,
        'x-real-ip': `3.3.3.${attempt}`,
        forwarded: `for=4.4.4.${attempt}`,
      });
    }

    const forged = await login(app, '10.0.0.1', {
      'x-forwarded-for': '203.0.113.99, 203.0.113.7',
      'x-real-ip': '203.0.113.99',
      forwarded: 'for=203.0.113.99',
    });

    expect(forged.statusCode).toBe(429);

    await app.close();
  });

  it('is off unless the option is given', async () => {
    const app = buildApp();

    for (let attempt = 0; attempt < 50; attempt += 1) {
      expect((await app.inject({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
    }

    await app.close();
  });
});

describe('default rate limit rules', () => {
  function pickRule(method: string, url: string) {
    const rules = createDefaultRateLimitRules();

    return rules.find((rule) =>
      rule.matches({ method, routeOptions: { url } } as Parameters<typeof rule.matches>[0]),
    )?.name;
  }

  it('classifies each kind of route', () => {
    expect(pickRule('GET', '/api/auth/twitch/login')).toBe('auth');
    expect(pickRule('GET', '/api/auth/twitch/callback')).toBe('auth');
    expect(pickRule('POST', '/api/invitations/:token/accept')).toBe('invitations');
    expect(pickRule('GET', '/api/obs/overlays/:token/events')).toBe('stream-connect');
    expect(pickRule('GET', '/api/runs/:runId/events')).toBe('stream-connect');
    expect(pickRule('GET', '/api/obs/overlays/:token')).toBe('obs-public');
    expect(pickRule('POST', '/api/runs')).toBe('writes');
    expect(pickRule('DELETE', '/api/runs/:id')).toBe('writes');
    expect(pickRule('GET', '/api/runs')).toBe('default');
  });

  it('does not let an encoded path change the rule, because the resolved route is used', async () => {
    const app = buildApp({
      rateLimit: {
        rules: [
          {
            name: 'writes',
            limit: 1,
            windowMs: 60_000,
            matches: (request) => request.routeOptions.url === '/api/runs',
          },
          { name: 'default', limit: 1_000, windowMs: 60_000, matches: () => true },
        ],
      },
      allowedOrigins: ['http://localhost:5173'],
      runs: {
        service: {
          create: async () => ({ created: true, run: { id: 'run-1' } }),
          list: async () => [],
          getById: async () => null,
          update: async () => null,
          remove: async () => false,
        } as never,
        resolveActorId: () => '550e8400-e29b-41d4-a716-446655440000',
      },
    });

    const request = (url: string) =>
      app.inject({
        method: 'POST',
        url,
        headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
        payload: { title: 'x' },
      });

    expect((await request('/api/runs')).statusCode).toBe(201);
    expect((await request('/api/%72uns')).statusCode).toBe(429);

    await app.close();
  });
});
