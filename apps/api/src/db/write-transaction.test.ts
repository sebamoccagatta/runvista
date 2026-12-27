import { describe, expect, it, vi } from 'vitest';

import type { PrismaClient } from '../generated/prisma/client.js';

import {
  DatabaseBusyError,
  rejectWhenPoolIsBusy,
  runWriteTransaction,
  WRITE_TIMEOUTS,
  WriteOutcomeUnknownError,
} from './write-transaction.js';

const failure = (message: string, extra: object = {}) => Object.assign(new Error(message), extra);

const expired = () => failure('Transaction API error', { code: 'P2028' });
const noConnection = () => failure('timeout exceeded when trying to connect');
const connectionLost = () => failure('Client has encountered a connection error');
const canceled = (code: string) =>
  failure('canceling statement', {
    code,
    meta: { driverAdapterError: { cause: { originalCode: '57014' } } },
  });

/** `start` falla antes de llamar al trabajo; `commit`, después de que termina. */
function prismaFailing({ start, commit }: { start?: Error; commit?: Error }) {
  return {
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      if (start) throw start;

      const result = await work({});

      if (commit) throw commit;

      return result;
    },
  } as unknown as PrismaClient;
}

async function outcome(prisma: PrismaClient, work: () => Promise<unknown> = async () => 'saved') {
  try {
    return await runWriteTransaction(prisma, work);
  } catch (error) {
    if (error instanceof DatabaseBusyError) return error.reason;
    if (error instanceof WriteOutcomeUnknownError) return 'UNKNOWN';

    return error;
  }
}

describe('runWriteTransaction', () => {
  it('uses ReadCommitted with explicit timeouts', async () => {
    const $transaction = vi.fn();

    await runWriteTransaction({ $transaction } as unknown as PrismaClient, async () => null);

    expect($transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'ReadCommitted',
      maxWait: WRITE_TIMEOUTS.poolWaitMs,
      timeout: WRITE_TIMEOUTS.transactionMs,
    });
  });

  it('keeps the timeouts in the order that isolates a stuck run', () => {
    expect(WRITE_TIMEOUTS.lockWaitMs).toBeLessThan(WRITE_TIMEOUTS.poolWaitMs);
    expect(WRITE_TIMEOUTS.poolWaitMs).toBeLessThan(WRITE_TIMEOUTS.transactionMs);
  });

  it.each([
    ['Prisma gives up waiting', expired()],
    ['pg gives up waiting', noConnection()],
  ])('is busy when there is no connection and %s', async (_case, start) => {
    expect(await outcome(prismaFailing({ start }))).toBe('POOL');
  });

  it.each([
    ['the transaction expired', expired(), 'TRANSACTION_TIMEOUT'],
    ['a raw query took too long', canceled('P2010'), 'TRANSACTION_TIMEOUT'],
    ['a model query took too long', canceled('P2039'), 'TRANSACTION_TIMEOUT'],
    ['PostgreSQL broke a deadlock', failure('conflict', { code: 'P2034' }), 'CONFLICT'],
  ])('is busy when %s while working', async (_case, error, reason) => {
    expect(await outcome(prismaFailing({}), () => Promise.reject(error))).toBe(reason);
  });

  it('is busy when Prisma refused to commit an expired transaction', async () => {
    const commit = failure('expired', {
      code: 'P2028',
      meta: { operation: 'commit', timeout: 5000, timeTaken: 5010 },
    });

    expect(await outcome(prismaFailing({ commit }))).toBe('TRANSACTION_TIMEOUT');
  });

  it.each([
    ['the connection was lost', connectionLost()],
    ['the server canceled it', canceled('P2010')],
    ['Prisma reports any other transaction error', expired()],
    ['Prisma reports a conflict', failure('conflict', { code: 'P2034' })],
  ])('does not know the outcome when %s during the commit', async (_case, commit) => {
    expect(await outcome(prismaFailing({ commit }))).toBe('UNKNOWN');
  });

  it.each([
    ['business errors', failure('Quota exceeded')],
    ['constraint violations', failure('unique', { code: 'P2002' })],
    ['other raw query errors', failure('syntax', { code: 'P2010' })],
    ['other database errors', failure('disk full', { code: 'P2039' })],
    ['a lost connection', connectionLost()],
  ])('leaves %s as they are, without retrying', async (_case, error) => {
    const work = vi.fn().mockRejectedValue(error);

    expect(await outcome(prismaFailing({}), work)).toBe(error);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('does not call an unreachable database busy', async () => {
    const start = failure('refused', { code: 'P1001' });

    expect(await outcome(prismaFailing({ start }))).toBe(start);
  });
});

describe('rejectWhenPoolIsBusy', () => {
  it('only translates the wait for a connection', async () => {
    await expect(rejectWhenPoolIsBusy(() => Promise.reject(noConnection()))).rejects.toMatchObject({
      reason: 'POOL',
    });

    const lost = connectionLost();

    await expect(rejectWhenPoolIsBusy(() => Promise.reject(lost))).rejects.toBe(lost);
  });
});
