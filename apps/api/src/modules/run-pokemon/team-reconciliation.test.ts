import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PrismaClient } from '../../generated/prisma/client.js';
import { reconcilePublishedTeams } from './team-reconciliation.js';
import { TeamSynchronizer } from './team-synchronizer.js';

// El sincronizador arrastra el cliente generado de Prisma, que las pruebas unitarias no tienen en CI.
vi.mock('../../generated/prisma/client.js', () => ({
  Prisma: { TransactionIsolationLevel: { Serializable: 'Serializable' } },
}));

afterEach(() => vi.restoreAllMocks());

const upToDate = { found: true as const, changed: false as const, version: 1 };
const republished = {
  found: true as const,
  changed: true as const,
  publication: { version: 2, publishedAt: new Date(), pokemon: [] },
};

function prismaWith(...pages: string[][]) {
  const findMany = vi.fn();

  for (const page of pages) {
    findMany.mockResolvedValueOnce(page.map((id) => ({ id })));
  }

  return { findMany, prisma: { run: { findMany } } as unknown as PrismaClient };
}

describe('reconcilePublishedTeams', () => {
  it('goes through every page and reports only what was behind', async () => {
    const first = Array.from({ length: 100 }, (_, index) => `run-${index}`);
    const { prisma, findMany } = prismaWith(first, ['last']);

    vi.spyOn(TeamSynchronizer.prototype, 'synchronize').mockImplementation(async (runId) =>
      runId === 'last' ? republished : upToDate,
    );

    await expect(reconcilePublishedTeams(prisma)).resolves.toEqual({
      checked: 101,
      republished: ['last'],
      failed: [],
    });
    expect(findMany.mock.calls[1]?.[0].where.id).toEqual({ gt: 'run-99' });
  });

  it('continues after a broken team and retries a conflict', async () => {
    const { prisma } = prismaWith(['broken', 'busy']);
    const error = new Error('invalid team');
    const synchronize = vi
      .spyOn(TeamSynchronizer.prototype, 'synchronize')
      .mockRejectedValueOnce(error)
      .mockRejectedValueOnce(Object.assign(new Error('conflict'), { code: 'P2034' }))
      .mockResolvedValueOnce(republished);

    await expect(reconcilePublishedTeams(prisma)).resolves.toEqual({
      checked: 2,
      republished: ['busy'],
      failed: [{ runId: 'broken', error }],
    });
    expect(synchronize).toHaveBeenCalledTimes(3);
  });
});
