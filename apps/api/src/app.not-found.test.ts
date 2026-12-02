import { Writable } from 'node:stream';

import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from './app.js';

const SECRET_TOKEN = 'SECRETTOKEN4f1c9d';
const SECRET_CODE = 'SECRETCODE7a2b';
const SECRET_STATE = 'SECRETSTATE9e3d';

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

let app: ReturnType<typeof buildApp> | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('404 de rutas desconocidas', () => {
  const url =
    `/api/invitations/${SECRET_TOKEN}/accept` + `?code=${SECRET_CODE}&state=${SECRET_STATE}`;

  it('no repite la URL cruda en la respuesta', async () => {
    app = buildApp();

    const response = await app.inject({ method: 'GET', url });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      message: 'Route not found',
      error: 'Not Found',
      statusCode: 404,
    });
    expect(response.body).not.toContain(SECRET_TOKEN);
    expect(response.body).not.toContain(SECRET_CODE);
    expect(response.body).not.toContain(SECRET_STATE);
  });

  it('no registra el token, el query ni el mensaje "Route ... not found"', async () => {
    const logs = createLogCapture();
    app = buildApp({ logStream: logs.stream });

    await app.inject({ method: 'GET', url });
    await app.close();

    const logged = logs.text();
    expect(logged).not.toContain(SECRET_TOKEN);
    expect(logged).not.toContain(SECRET_CODE);
    expect(logged).not.toContain(SECRET_STATE);
    expect(logged).not.toContain('not found');
  });

  it('mantiene los headers de seguridad en el 404', async () => {
    app = buildApp();

    const response = await app.inject({ method: 'GET', url: '/api/no-existe' });

    expect(response.statusCode).toBe(404);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
    expect(response.headers['cache-control']).toBe('no-store');
  });
});
