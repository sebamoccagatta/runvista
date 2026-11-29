import { describe, expect, it } from 'vitest';

import {
  generateInvitationToken,
  hashInvitationToken,
  isValidInvitationToken,
} from './invitation-token.js';

describe('invitation token', () => {
  it('generates a 64-character hexadecimal token', () => {
    expect(generateInvitationToken()).toMatch(/^[a-f0-9]{64}$/);
  });

  it('never repeats a token', () => {
    const tokens = new Set(Array.from({ length: 200 }, () => generateInvitationToken()));

    expect(tokens.size).toBe(200);
  });

  it('hashes to the same value every time and never stores the token itself', () => {
    const token = generateInvitationToken();
    const hash = hashInvitationToken(token);

    expect(hashInvitationToken(token)).toBe(hash);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toBe(token);
  });

  it('gives different tokens different hashes', () => {
    expect(hashInvitationToken(generateInvitationToken())).not.toBe(
      hashInvitationToken(generateInvitationToken()),
    );
  });

  it('accepts only the exact token format', () => {
    expect(isValidInvitationToken(generateInvitationToken())).toBe(true);
    expect(isValidInvitationToken('abc')).toBe(false);
    expect(isValidInvitationToken('g'.repeat(64))).toBe(false);
    expect(isValidInvitationToken('A'.repeat(64))).toBe(false);
    expect(isValidInvitationToken(`${'a'.repeat(64)}\n`)).toBe(false);
    expect(isValidInvitationToken('')).toBe(false);
  });
});
