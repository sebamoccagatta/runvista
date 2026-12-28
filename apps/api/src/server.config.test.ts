import { describe, expect, it } from 'vitest';

import {
  resolveServerSecurityConfig,
  resolveTrustProxy,
  resolveWritesPaused,
} from './server.config.js';

describe('Trusted proxy configuration', () => {
  it('trusts no proxy by default in development', () => {
    expect(resolveTrustProxy({ NODE_ENV: 'development' })).toBe(0);
    expect(resolveTrustProxy({})).toBe(0);
  });

  it('requires an explicit value in production', () => {
    expect(() => resolveTrustProxy({ NODE_ENV: 'production' })).toThrow(
      'TRUST_PROXY is required in production',
    );
    expect(() => resolveTrustProxy({ NODE_ENV: 'production', TRUST_PROXY: ' ' })).toThrow(
      'TRUST_PROXY is required in production',
    );
  });

  it('accepts zero in production when the API receives traffic directly', () => {
    expect(resolveTrustProxy({ NODE_ENV: 'production', TRUST_PROXY: '0' })).toBe(0);
  });

  it('accepts the number of proxies in front of the API', () => {
    expect(resolveTrustProxy({ NODE_ENV: 'production', TRUST_PROXY: '1' })).toBe(1);
  });

  it('rejects values that could trust every forwarded address', () => {
    for (const value of ['true', '-1', '1.5', 'a', '6', '999']) {
      expect(() => resolveTrustProxy({ TRUST_PROXY: value })).toThrow('TRUST_PROXY must be');
    }
  });
});

describe('Write pause configuration', () => {
  it('is off unless it is explicitly turned on', () => {
    expect(resolveWritesPaused({})).toBe(false);
    expect(resolveWritesPaused({ RUN_WRITES_PAUSED: 'false' })).toBe(false);
    expect(resolveWritesPaused({ RUN_WRITES_PAUSED: 'true' })).toBe(true);
  });

  it('rejects anything ambiguous instead of guessing', () => {
    for (const value of ['', ' ', '1', '0', 'TRUE', 'yes', 'true ', 'on']) {
      expect(() => resolveWritesPaused({ RUN_WRITES_PAUSED: value })).toThrow(
        'RUN_WRITES_PAUSED must be exactly',
      );
    }
  });
});

describe('Server security configuration', () => {
  it('uses localhost defaults in development', () => {
    const config = resolveServerSecurityConfig({ NODE_ENV: 'development' }, 3211);

    expect(config.frontendOrigin).toBe('http://localhost:5173');

    expect(config.allowedOrigins).toEqual(['http://localhost:5173', 'http://localhost:3211']);
  });

  it('accepts a custom development origin', () => {
    const config = resolveServerSecurityConfig(
      {
        NODE_ENV: 'development',
        FRONTEND_ORIGIN: 'http://localhost:4173',
      },
      3211,
    );

    expect(config.allowedOrigins).toContain('http://localhost:4173');
  });

  it('requires FRONTEND_ORIGIN in production', () => {
    expect(() => resolveServerSecurityConfig({ NODE_ENV: 'production' }, 3211)).toThrow(
      'FRONTEND_ORIGIN is required in production',
    );
  });

  it('rejects HTTP in production', () => {
    expect(() =>
      resolveServerSecurityConfig(
        {
          NODE_ENV: 'production',
          FRONTEND_ORIGIN: 'http://runvista.example',
        },
        3211,
      ),
    ).toThrow('FRONTEND_ORIGIN must use HTTPS in production');
  });

  it('rejects localhost in production', () => {
    expect(() =>
      resolveServerSecurityConfig(
        {
          NODE_ENV: 'production',
          FRONTEND_ORIGIN: 'https://localhost',
        },
        3211,
      ),
    ).toThrow('FRONTEND_ORIGIN cannot use localhost in production');
  });

  it('does not allow localhost automatically in production', () => {
    const config = resolveServerSecurityConfig(
      {
        NODE_ENV: 'production',
        FRONTEND_ORIGIN: 'https://runvista.example',
      },
      3211,
    );

    expect(config.allowedOrigins).toEqual(['https://runvista.example']);
  });

  it('rejects URLs containing paths', () => {
    expect(() =>
      resolveServerSecurityConfig(
        {
          FRONTEND_ORIGIN: 'https://runvista.example/app',
        },
        3211,
      ),
    ).toThrow('FRONTEND_ORIGIN must be a URL origin');
  });

  it('rejects URLs containing credentials', () => {
    expect(() =>
      resolveServerSecurityConfig(
        {
          FRONTEND_ORIGIN: 'https://user:pass@runvista.example',
        },
        3211,
      ),
    ).toThrow('FRONTEND_ORIGIN must be a URL origin');
  });
});
