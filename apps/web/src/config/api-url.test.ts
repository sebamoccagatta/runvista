import { describe, expect, it } from 'vitest';

import { apiUrl, resolveApiBaseUrl } from './api-url';

describe('resolveApiBaseUrl', () => {
  it('keeps API paths relative when no API URL is configured (Vite proxy, Docker)', () => {
    expect(resolveApiBaseUrl(undefined)).toBe('');
    expect(resolveApiBaseUrl('')).toBe('');
    expect(resolveApiBaseUrl('   ')).toBe('');
  });

  it('uses the origin of the configured API', () => {
    expect(resolveApiBaseUrl('https://api.runvista.example.com')).toBe(
      'https://api.runvista.example.com',
    );
  });

  it('drops a trailing slash', () => {
    expect(resolveApiBaseUrl('https://api.runvista.example.com/')).toBe(
      'https://api.runvista.example.com',
    );
  });

  it('allows plain HTTP only for localhost', () => {
    expect(resolveApiBaseUrl('http://localhost:3211')).toBe('http://localhost:3211');
    expect(() => resolveApiBaseUrl('http://api.runvista.example.com')).toThrow('HTTPS');
  });

  it.each([
    'https://api.runvista.example.com/api',
    'https://api.runvista.example.com/?x=1',
    'https://api.runvista.example.com/#x',
    'https://user:pass@api.runvista.example.com',
  ])('rejects something that is not an origin: %s', (value) => {
    expect(() => resolveApiBaseUrl(value)).toThrow('origin');
  });

  it('rejects values that are not URLs', () => {
    expect(() => resolveApiBaseUrl('api.runvista.example.com')).toThrow('valid URL');
    expect(() => resolveApiBaseUrl('javascript:alert(1)')).toThrow('HTTPS');
  });
});

describe('apiUrl', () => {
  it('returns the same relative path when the tests run without VITE_API_URL', () => {
    expect(apiUrl('/api/auth/me')).toBe('/api/auth/me');
  });

  it('only builds API paths', () => {
    expect(() => apiUrl('/app')).toThrow('/api/');
    expect(() => apiUrl('https://evil.example.com/api/x')).toThrow('/api/');
  });
});
