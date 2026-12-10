import { describe, expect, it } from 'vitest';

import { getTeamMemberFingerprint } from './team-changes';

const base = { speciesId: 25, isShiny: false, nickname: 'Pika', teamSlot: 1 };

describe('team fingerprint with held items', () => {
  it('changes when only the held item changes', () => {
    expect(getTeamMemberFingerprint({ ...base, heldItem: 'leftovers' })).not.toBe(
      getTeamMemberFingerprint({ ...base, heldItem: null }),
    );
  });

  it('treats a missing held item as none', () => {
    expect(getTeamMemberFingerprint({ ...base })).toBe(
      getTeamMemberFingerprint({ ...base, heldItem: null }),
    );
  });
});
