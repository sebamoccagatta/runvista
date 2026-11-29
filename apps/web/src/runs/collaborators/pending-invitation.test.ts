/**
 * @vitest-environment jsdom
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { savePendingInvitation, takePendingInvitation } from './pending-invitation';

const token = 'b'.repeat(64);

afterEach(() => {
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('pending invitation', () => {
  it('remembers an invitation until it is taken', () => {
    savePendingInvitation(token);

    expect(takePendingInvitation()).toBe(token);
  });

  it('is taken only once', () => {
    savePendingInvitation(token);

    takePendingInvitation();

    expect(takePendingInvitation()).toBeNull();
  });

  it('has nothing when nothing was saved', () => {
    expect(takePendingInvitation()).toBeNull();
  });

  it('does not remember something that is not an invitation token', () => {
    savePendingInvitation('not-a-token');

    expect(takePendingInvitation()).toBeNull();
  });

  it('discards a stored value that was tampered with', () => {
    window.sessionStorage.setItem('runvista.pendingInvitation', '../../admin');

    expect(takePendingInvitation()).toBeNull();
    expect(window.sessionStorage.getItem('runvista.pendingInvitation')).toBeNull();
  });

  it('keeps working when storage is not available', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(() => savePendingInvitation(token)).not.toThrow();
    expect(takePendingInvitation()).toBeNull();
  });
});
