import { describe, expect, it } from 'vitest';

import type { Run } from '../types';
import { reviewUnconfirmedWrite, type RunDraft } from './unconfirmed-write';

const existing: Run = {
  id: 'run-1',
  ownerId: 'owner-1',
  title: 'Pokémon Y',
  description: null,
  status: 'DRAFT',
  role: 'OWNER',
  createdAt: '2026-11-21T20:00:00.000Z',
  updatedAt: '2026-11-21T20:00:00.000Z',
};

const values: RunDraft = { title: 'Esmeralda', description: 'Nuzlocke', status: 'DRAFT' };
const created: Run = { ...existing, ...values, id: 'run-2' };

describe('reviewUnconfirmedWrite', () => {
  const create = { type: 'create', values, knownRunIds: ['run-1'] } as const;

  it('reports a new run with the same data only as a possible match', () => {
    expect(reviewUnconfirmedWrite(create, [created, existing])).toEqual({
      result: 'possible-match',
      run: created,
    });
  });

  it('ignores identical runs that existed before the attempt', () => {
    const write = { ...create, knownRunIds: ['run-2', 'run-4'] };

    expect(reviewUnconfirmedWrite(write, [created, { ...created, id: 'run-4' }]).result).toBe(
      'not-visible',
    );
  });

  it('never confirms a creation, even with concurrent twins', () => {
    const twins = [created, { ...created, id: 'run-5' }];

    expect(reviewUnconfirmedWrite(create, twins).result).toBe('possible-match');
  });

  it('claims nothing about a run that a full list leaves out', () => {
    const full = Array.from({ length: 50 }, (_, index) => ({ ...existing, id: `other-${index}` }));

    expect(reviewUnconfirmedWrite({ type: 'delete', run: existing }, full).result).toBe('unlisted');
    expect(reviewUnconfirmedWrite({ type: 'edit', values, run: existing }, full).result).toBe(
      'unlisted',
    );
  });

  it('does not take a run that already existed for the new one', () => {
    expect(reviewUnconfirmedWrite({ ...create, knownRunIds: ['run-2'] }, [created]).result).toBe(
      'not-visible',
    );
  });

  it('does not take a shared run or one with other data for the new one', () => {
    const shared: Run = { ...created, role: 'COLLABORATOR' };
    const other: Run = { ...created, id: 'run-3', description: 'Otra' };

    expect(reviewUnconfirmedWrite(create, [shared, other]).result).toBe('not-visible');
  });

  it('compares every edited field', () => {
    const edit = { type: 'edit', values, run: existing } as const;
    const updated: Run = { ...existing, ...values };

    expect(reviewUnconfirmedWrite(edit, [updated]).result).toBe('applied');
    expect(reviewUnconfirmedWrite(edit, [{ ...updated, status: 'ACTIVE' }]).result).toBe(
      'not-visible',
    );
    expect(reviewUnconfirmedWrite(edit, []).result).toBe('run-missing');
  });

  it('checks whether the deleted run is still there', () => {
    const remove = { type: 'delete', run: existing } as const;

    expect(reviewUnconfirmedWrite(remove, []).result).toBe('applied');
    expect(reviewUnconfirmedWrite(remove, [existing]).result).toBe('not-visible');
  });
});
