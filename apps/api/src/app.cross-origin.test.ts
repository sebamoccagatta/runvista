import { Writable } from 'node:stream';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildApp } from './app.js';
import { SESSION_COOKIE_NAME } from './modules/auth/auth.session.js';
import { TWITCH_STATE_COOKIE } from './modules/auth/twitch.routes.js';

/**
 * Escenario de producción distribuido: SPA en Netlify y API en Northflank, en subdominios
 * del mismo sitio. Recorre OAuth, sesión, CSRF y logs como lo haría el navegador.
 */
const FRONTEND = 'https://runvista.example.com';
const API = 'https://api.runvista.example.com';
const EVIL = 'https://evil.example.net';

const SESSION_TOKEN = 'b'.repeat(64);
const OAUTH_CODE = 'SECRETOAUTHCODE51c2';
const OBS_TOKEN = 'SECRETOBSTOKEN8d7e';
const INVITATION_TOKEN = 'SECRETINVITE3a9f';
const DATABASE_PASSWORD = 'SECRETDBPASSWORD77';

const user = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  twitchId: '123456789',
  displayName: 'TestStreamer',
};

function createLogCapture() {
  const chunks: string[] = [];

  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });

  return { stream, text: () => chunks.join('') };
}

type App = ReturnType<typeof buildApp>;

const apps: App[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

function createProductionLikeApp(logStream?: NodeJS.WritableStream) {
  const sessions = {
    resolveUser: vi.fn(async (token: string | undefined) =>
      token === SESSION_TOKEN ? user : null,
    ),
    revoke: vi.fn().mockResolvedValue(true),
  };

  const app = buildApp({
    allowedOrigins: [FRONTEND],
    trustProxy: 1,
    securityHeaders: { hsts: true },
    ...(logStream && { logStream }),
    auth: {
      twitchConfig: {
        clientId: 'runvista-test-client',
        clientSecret: 'private-test-secret',
        redirectUri: `${API}/api/auth/twitch/callback`,
      } as never,
      loginService: {
        completeTwitchLogin: vi.fn().mockResolvedValue({ user, sessionToken: SESSION_TOKEN }),
      },
      sessions,
      allowedOrigins: [FRONTEND],
      successRedirectUrl: `${FRONTEND}/app`,
    },
  });

  apps.push(app);

  return { app, sessions };
}

function setCookies(response: { headers: Record<string, unknown> }): string[] {
  const value = response.headers['set-cookie'];

  if (!value) {
    return [];
  }

  return Array.isArray(value) ? value.map(String) : [String(value)];
}

async function completeLogin(app: App) {
  const login = await app.inject({ method: 'GET', url: '/api/auth/twitch/login' });

  const state = new URL(String(login.headers.location)).searchParams.get('state');
  const stateCookie = setCookies(login).find((value) =>
    value.startsWith(`${TWITCH_STATE_COOKIE}=`),
  );

  if (!state || !stateCookie) {
    throw new Error('OAuth state was not issued');
  }

  const callback = await app.inject({
    method: 'GET',
    url: `/api/auth/twitch/callback?code=${OAUTH_CODE}&state=${state}`,
    headers: { cookie: stateCookie.split(';')[0]! },
  });

  return { login, state, stateCookie, callback };
}

describe('cross-origin production scenario', () => {
  it('runs OAuth on the API host and returns to the frontend with a session cookie', async () => {
    const { app } = createProductionLikeApp();

    const { login, stateCookie, callback } = await completeLogin(app);

    // El login es una navegación top-level a la API: la cookie de state queda en la API.
    expect(login.statusCode).toBe(302);
    expect(String(login.headers.location)).toContain('id.twitch.tv');
    expect(stateCookie).toContain('HttpOnly');
    expect(stateCookie).toContain('Secure');
    expect(stateCookie).toContain('SameSite=Lax');
    expect(stateCookie).toContain('Path=/api/auth/twitch');

    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toBe(`${FRONTEND}/app`);

    const session = setCookies(callback).find((value) =>
      value.startsWith(`${SESSION_COOKIE_NAME}=`),
    );

    expect(session).toBeDefined();
    expect(session).toContain('HttpOnly');
    expect(session).toContain('Secure');
    expect(session).toContain('SameSite=Lax');
    expect(session).toContain('Path=/');
    // Host-only en la API: no se comparte con otros subdominios.
    expect(session).not.toMatch(/domain=/i);
    // El token nunca viaja en la URL de vuelta al frontend.
    expect(String(callback.headers.location)).not.toContain(SESSION_TOKEN);
  });

  it('lets the frontend read the session with credentials from another origin', async () => {
    const { app } = createProductionLikeApp();

    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { origin: FRONTEND, cookie: `${SESSION_COOKIE_NAME}=${SESSION_TOKEN}` },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ user });
    expect(response.headers['access-control-allow-origin']).toBe(FRONTEND);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    expect(response.headers['strict-transport-security']).toBeDefined();
  });

  it('does not let another site read the session even if the browser sent the cookie', async () => {
    const { app } = createProductionLikeApp();

    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { origin: EVIL, cookie: `${SESSION_COOKIE_NAME}=${SESSION_TOKEN}` },
    });

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
    expect(response.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('accepts logout only from the frontend origin (CSRF)', async () => {
    const { app, sessions } = createProductionLikeApp();
    const cookie = `${SESSION_COOKIE_NAME}=${SESSION_TOKEN}`;

    const fromEvil = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { origin: EVIL, cookie },
    });

    const withoutOrigin = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie },
    });

    expect(fromEvil.statusCode).toBe(403);
    expect(withoutOrigin.statusCode).toBe(403);
    expect(sessions.revoke).not.toHaveBeenCalled();

    const fromFrontend = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { origin: FRONTEND, cookie },
    });

    expect(fromFrontend.statusCode).toBe(204);
    expect(fromFrontend.headers['access-control-allow-origin']).toBe(FRONTEND);
    expect(sessions.revoke).toHaveBeenCalledExactlyOnceWith(SESSION_TOKEN);
  });

  it('logs no OAuth code or state, cookies, session, OBS or invitation tokens', async () => {
    const logs = createLogCapture();
    const { app } = createProductionLikeApp(logs.stream);

    const { state, stateCookie } = await completeLogin(app);
    const stateCookieValue = stateCookie.split(';')[0]!.split('=')[1]!;

    await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { origin: FRONTEND, cookie: `${SESSION_COOKIE_NAME}=${SESSION_TOKEN}` },
    });

    await app.inject({
      method: 'GET',
      url: `/api/obs/overlays/${OBS_TOKEN}/events?password=${DATABASE_PASSWORD}`,
      headers: { 'x-forwarded-for': '203.0.113.7' },
    });

    await app.inject({
      method: 'POST',
      url: `/api/invitations/${INVITATION_TOKEN}/accept`,
      headers: { origin: EVIL, authorization: `Bearer ${DATABASE_PASSWORD}` },
    });

    await app.close();

    const logged = logs.text();

    expect(logged.length).toBeGreaterThan(0);

    for (const secret of [
      OAUTH_CODE,
      state,
      stateCookieValue,
      SESSION_TOKEN,
      OBS_TOKEN,
      INVITATION_TOKEN,
      DATABASE_PASSWORD,
    ]) {
      expect(logged).not.toContain(secret);
    }

    expect(logged).toContain('/api/auth/twitch/callback');
    expect(logged).toContain('/api/obs/overlays/[REDACTED]');
    expect(logged).toContain('/api/invitations/[REDACTED]');
  });
});
