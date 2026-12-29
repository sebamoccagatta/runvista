import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildApp } from './app.js';
import type { RunRoutesDependencies } from './modules/runs/run.routes.js';

const ORIGIN = 'http://localhost:5173';
const ACTOR_ID = 'user-1';

const createdRun = {
  id: 'run-1',
  title: 'Run',
  description: null,
  status: 'ACTIVE',
  createdAt: new Date('2026-11-30T00:00:00.000Z'),
  updatedAt: new Date('2026-11-30T00:00:00.000Z'),
  ownerId: ACTOR_ID,
};

function createRunsDependencies(
  create: () => Promise<unknown> = async () => ({ created: true, run: createdRun }),
): RunRoutesDependencies {
  return {
    resolveActorId: vi.fn().mockResolvedValue(ACTOR_ID),
    service: {
      list: vi.fn().mockResolvedValue([]),
      getById: vi.fn().mockResolvedValue(null),
      create: vi.fn(create),
      update: vi.fn().mockResolvedValue(null),
      remove: vi.fn().mockResolvedValue(false),
    },
  } as unknown as RunRoutesDependencies;
}

let app: ReturnType<typeof buildApp> | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('Origin check on writes (RV-SEC-04)', () => {
  it.each(['/api/runs', '/api/%72uns', '/%61pi/runs', '/API/runs'])(
    'rejects %s without an allowed Origin',
    async (url) => {
      const runs = createRunsDependencies();
      app = buildApp({ runs, allowedOrigins: [ORIGIN] });

      const response = await app.inject({
        method: 'POST',
        url,
        payload: { title: 'Run' },
      });

      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({ error: 'INVALID_REQUEST_ORIGIN' });
      expect(runs.service.create).not.toHaveBeenCalled();
    },
  );

  it('rejects a foreign Origin on an encoded path', async () => {
    const runs = createRunsDependencies();
    app = buildApp({ runs, allowedOrigins: [ORIGIN] });

    const response = await app.inject({
      method: 'POST',
      url: '/api/%72uns',
      headers: { origin: 'https://evil.example' },
      payload: { title: 'Run' },
    });

    expect(response.statusCode).toBe(403);
    expect(runs.service.create).not.toHaveBeenCalled();
  });

  it('accepts a write from the allowed Origin', async () => {
    const runs = createRunsDependencies();
    app = buildApp({ runs, allowedOrigins: [ORIGIN] });

    const response = await app.inject({
      method: 'POST',
      url: '/api/runs',
      headers: { origin: ORIGIN },
      payload: { title: 'Run' },
    });

    expect(response.statusCode).toBe(201);
  });

  it('does not require Origin for reads', async () => {
    app = buildApp({ runs: createRunsDependencies(), allowedOrigins: [ORIGIN] });

    const response = await app.inject({ method: 'GET', url: '/api/runs' });

    expect(response.statusCode).toBe(200);
  });
});

describe('Error handler (RV-SEC-05)', () => {
  it('hides the internal message of an unhandled error and logs it', async () => {
    const runs = createRunsDependencies(async () => {
      throw new Error('INTERNAL-DETAIL: relation "Run" column "secret"');
    });
    app = buildApp({ runs, allowedOrigins: [ORIGIN] });
    const logError = vi.fn();
    app.addHook('onRequest', async (request) => {
      vi.spyOn(request.log, 'error').mockImplementation(logError);
    });

    const response = await app.inject({
      method: 'POST',
      url: '/api/runs',
      headers: { origin: ORIGIN },
      payload: { title: 'Run' },
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ statusCode: 500, error: 'INTERNAL_SERVER_ERROR' });
    expect(response.body).not.toContain('INTERNAL-DETAIL');
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      'Unhandled error',
    );
  });

  it('keeps client errors readable', async () => {
    app = buildApp({ runs: createRunsDependencies(), allowedOrigins: [ORIGIN] });

    const response = await app.inject({
      method: 'POST',
      url: '/api/runs',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      payload: '{not json',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ statusCode: 400, error: 'Bad Request' });
  });
});

describe('Security headers (RV-SEC-06)', () => {
  it('adds the security headers to every response', async () => {
    app = buildApp();

    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.headers).toMatchObject({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
      'cache-control': 'no-store',
    });
    expect(response.headers['strict-transport-security']).toBeUndefined();
  });

  it('also adds them to rejected requests', async () => {
    app = buildApp({ runs: createRunsDependencies(), allowedOrigins: [ORIGIN] });

    const response = await app.inject({ method: 'DELETE', url: '/api/runs/run-1' });

    expect(response.statusCode).toBe(403);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('adds HSTS when enabled', async () => {
    app = buildApp({ securityHeaders: { hsts: true } });

    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.headers['strict-transport-security']).toBe('max-age=31536000');
  });
});
