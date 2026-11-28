import { describe, expect, it } from 'vitest';

import { buildPublicBadges } from './public-badges.js';

describe('buildPublicBadges', () => {
  it('offers no badges without a configured game', () => {
    expect(buildPublicBadges(null, new Set())).toEqual([]);
  });

  it('offers no badges for a game without badge data', () => {
    expect(buildPublicBadges('sun', new Set())).toEqual([]);
  });

  it('lists the game badges in gym order, marking the obtained ones', () => {
    const badges = buildPublicBadges('red', new Set(['kanto-boulder', 'kanto-cascade']));

    expect(badges.map((badge) => badge.key)).toEqual([
      'kanto-boulder',
      'kanto-cascade',
      'kanto-thunder',
      'kanto-rainbow',
      'kanto-soul',
      'kanto-marsh',
      'kanto-volcano',
      'kanto-earth',
    ]);

    expect(badges.slice(0, 3).map((badge) => badge.obtained)).toEqual([true, true, false]);
  });

  it('sends only what the overlay draws, without the level cap', () => {
    const [badge] = buildPublicBadges('red', new Set());

    expect(Object.keys(badge ?? {}).sort()).toEqual([
      'colors',
      'imageUrl',
      'key',
      'name',
      'obtained',
    ]);
  });
});
