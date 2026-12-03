import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildApp } from '../app.js';
import type { RateLimitRule } from './rate-limit.js';

const frontendOrigin = 'https://runvista.example.com';
const evilOrigin = 'https://evil.example.com';
const actorId = '550e8400-e29b-41d4-a716-446655440000';
const runId = '660e8400-e29b-41d4-a716-446655440000';

type App = ReturnType<typeof buildApp>;

const apps: App[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

function createApp(options: Parameters<typeof buildApp>[0] = {}): App {
  const app = buildApp({ allowedOrigins: [frontendOrigin], ...options });

  apps.push(app);

  return app;
}

describe('CORS for a frontend on another origin', () => {
  it('lets the allowed frontend read responses with credentials', async () => {
    const app = createApp();

    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: frontendOrigin },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe(frontendOrigin);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    expect(response.headers.vary).toContain('Origin');
  });

  it('gives no CORS headers to an unknown origin, so the browser blocks the read', async () => {
    const app = createApp();

    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: evilOrigin },
    });

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
    expect(response.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('never answers with a wildcard origin', async () => {
    const app = createApp();

    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'null' },
    });

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('does not accept partial matches of the allowed origin', async () => {
    const app = createApp();

    for (const origin of [
      `${frontendOrigin}.evil.com`,
      'https://evil-runvista.example.com',
      'http://runvista.example.com',
    ]) {
      const response = await app.inject({
        method: 'GET',
        url: '/api/health',
        headers: { origin },
      });

      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    }
  });

  it('answers the preflight of a JSON write from the allowed frontend', async () => {
    const app = createApp();

    const response = await app.inject({
      method: 'OPTIONS',
      url: '/api/runs',
      headers: {
        origin: frontendOrigin,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });

    expect(response.statusCode).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe(frontendOrigin);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    expect(response.headers['access-control-allow-methods']).toContain('POST');
    expect(response.headers['access-control-allow-methods']).toContain('DELETE');
    expect(response.headers['access-control-allow-headers']).toBe('Content-Type');
    expect(Number(response.headers['access-control-max-age'])).toBeGreaterThan(0);
  });

  it('rejects the preflight of an unknown origin', async () => {
    const app = createApp();

    const response = await app.inject({
      method: 'OPTIONS',
      url: '/api/runs',
      headers: {
        origin: evilOrigin,
        'access-control-request-method': 'POST',
      },
    });

    expect(response.statusCode).toBe(403);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
    expect(response.headers['access-control-allow-methods']).toBeUndefined();
  });

  it('keeps the CSRF check: CORS does not let an unknown origin write', async () => {
    const app = createApp();

    const response = await app.inject({
      method: 'POST',
      url: '/api/runs',
      headers: { origin: evilOrigin, 'content-type': 'application/json' },
      payload: {},
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ error: 'INVALID_REQUEST_ORIGIN' });
  });

  it('lets the frontend read a 429, so it can show the rate limit message', async () => {
    const rules: RateLimitRule[] = [
      { name: 'all', limit: 1, windowMs: 60_000, matches: () => true },
    ];

    const app = createApp({ rateLimit: { rules } });

    await app.inject({ method: 'GET', url: '/api/health', headers: { origin: frontendOrigin } });

    const blocked = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: frontendOrigin },
    });

    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['access-control-allow-origin']).toBe(frontendOrigin);
  });

  it('keeps the security headers on cross-origin responses', async () => {
    const app = createApp();

    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: frontendOrigin },
    });

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('adds the CORS headers to the SSE channel, which bypasses onSend hooks', async () => {
    const app = createApp({
      runEvents: {
        service: { canView: vi.fn().mockResolvedValue(true) },
        resolveActorId: () => actorId,
      },
    });

    const baseUrl = await app.listen({ host: '127.0.0.1', port: 0 });
    const controller = new AbortController();

    try {
      const response = await fetch(`${baseUrl}/api/runs/${runId}/events`, {
        signal: controller.signal,
        headers: { Accept: 'text/event-stream', Origin: frontendOrigin },
      });

      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      expect(response.headers.get('access-control-allow-origin')).toBe(frontendOrigin);
      expect(response.headers.get('access-control-allow-credentials')).toBe('true');
    } finally {
      controller.abort();
    }
  });
});
