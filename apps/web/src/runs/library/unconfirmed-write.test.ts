import { describe, expect, it } from 'vitest';

import type { Run } from '../types';
import { reviewCreate, reviewUnconfirmedWrite, type RunDraft } from './unconfirmed-write';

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

describe('reviewCreate', () => {
  it('reports the run as it is now, and whether it matches what was written', () => {
    expect(reviewCreate(values, created)).toEqual({
      result: 'exists',
      run: created,
      differs: false,
    });
    expect(reviewCreate({ ...values, title: 'Otra' }, created)).toMatchObject({ differs: true });
    // El estado no se elige al crear, y al recargar no queda nada con qué comparar.
    expect(reviewCreate(values, { ...created, status: 'ACTIVE' })).toMatchObject({
      differs: false,
    });
    expect(reviewCreate(null, created)).toMatchObject({ result: 'exists', differs: false });
  });

  it('does not claim that a missing run was not saved', () => {
    expect(reviewCreate(values, null)).toEqual({ result: 'not-visible', run: null });
  });
});

describe('reviewUnconfirmedWrite', () => {
  it('claims nothing about a run that a full list leaves out', () => {
    const full = Array.from({ length: 50 }, (_, index) => ({ ...existing, id: `other-${index}` }));

    expect(reviewUnconfirmedWrite({ type: 'delete', run: existing }, full).result).toBe('unlisted');
    expect(reviewUnconfirmedWrite({ type: 'edit', values, run: existing }, full).result).toBe(
      'unlisted',
    );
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
