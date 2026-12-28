import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PrismaClient } from '../generated/prisma/client.js';
import { setWritesPaused, WritesPausedError } from './write-pause.js';
import { runWriteTransaction } from './write-transaction.js';

afterEach(() => setWritesPaused(false));

function fakePrisma() {
  const $transaction = vi.fn((work: (tx: object) => unknown) => work({}));

  return { $transaction, prisma: { $transaction } as unknown as PrismaClient };
}

describe('write pause', () => {
  it('rejects a write before opening a transaction', async () => {
    const { prisma, $transaction } = fakePrisma();
    const work = vi.fn();

    setWritesPaused(true);

    await expect(runWriteTransaction(prisma, work)).rejects.toBeInstanceOf(WritesPausedError);
    expect($transaction).not.toHaveBeenCalled();
    expect(work).not.toHaveBeenCalled();
  });

  it('lets through only what declares that it removes access', async () => {
    const { prisma } = fakePrisma();

    setWritesPaused(true);

    await expect(
      runWriteTransaction(prisma, async () => 'saved', { allowPaused: true }),
    ).resolves.toBe('saved');
  });

  it('does not affect writes when it is off', async () => {
    const { prisma } = fakePrisma();

    await expect(runWriteTransaction(prisma, async () => 'saved')).resolves.toBe('saved');
  });

  // Una excepción nueva tiene que pasar por la matriz del ADR 0011 y por los permisos de la base.
  it('has exceptions only for removing collaborators and invitations', () => {
    const src = fileURLToPath(new URL('..', import.meta.url));
    const users = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .map((path) => path.replaceAll('\\', '/'))
      .filter((path) => path.endsWith('.ts') && !path.endsWith('.test.ts'))
      .filter((path) => /allowPaused: true/.test(readFileSync(join(src, path), 'utf8')));

    expect(users).toEqual(['modules/run-collaborators/run-collaborator.service.ts']);
  });
});
