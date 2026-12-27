import { describe, expect, it, vi } from 'vitest';

import type { PrismaClient } from '../../generated/prisma/client.js';
import { RunService } from './run.service.js';

const actorId = '550e8400-e29b-41d4-a716-446655440000';
const runId = '660e8400-e29b-41d4-a716-446655440000';

function createMockDatabase() {
  const createRun = vi.fn().mockResolvedValue({
    id: runId,
    title: 'Pokémon Y',
    ownerId: actorId,
    status: 'DRAFT',
  });

  const createParticipant = vi.fn().mockResolvedValue({
    runId,
    userId: actorId,
    role: 'OWNER',
  });

  const findMany = vi.fn().mockResolvedValue([]);
  const findUnique = vi.fn().mockResolvedValue({ ownerId: actorId });
  const findParticipant = vi.fn().mockResolvedValue(null);
  const updateRun = vi.fn().mockResolvedValue({ id: runId, title: 'Nuevo nombre' });
  const lockRun = vi.fn().mockResolvedValue([{ id: runId, ownerId: actorId, finishedAt: null }]);
  const deleteMany = vi.fn().mockResolvedValue({ count: 0 });

  const transaction = vi.fn(async (callback: (tx: unknown) => Promise<unknown>) =>
    callback({
      $queryRaw: lockRun,
      run: { create: createRun, count: vi.fn().mockResolvedValue(0), update: updateRun },
      runParticipant: { create: createParticipant, findUnique: findParticipant },
    }),
  );

  const prisma = {
    run: {
      findMany,
      findUnique,
      deleteMany,
    },
    runParticipant: {
      findUnique: findParticipant,
    },
    $transaction: transaction,
  } as unknown as PrismaClient;

  return {
    service: new RunService(prisma),
    createRun,
    createParticipant,
    findMany,
    findUnique,
    findParticipant,
    updateRun,
    lockRun,
    deleteMany,
    transaction,
  };
}

describe('RunService', () => {
  describe('create', () => {
    it('creates a draft run and registers the owner', async () => {
      const db = createMockDatabase();

      const result = await db.service.create(actorId, {
        title: 'Pokémon Y',
      });

      expect(db.createRun).toHaveBeenCalledWith({
        data: {
          title: 'Pokémon Y',
          status: 'DRAFT',
          ownerId: actorId,
        },
        select: expect.any(Object),
      });

      expect(db.createParticipant).toHaveBeenCalledWith({
        data: {
          runId,
          userId: actorId,
          role: 'OWNER',
        },
      });

      expect(db.transaction).toHaveBeenCalledOnce();
      expect(result).toMatchObject({ id: runId });
    });

    it('saves an optional description when provided', async () => {
      const db = createMockDatabase();

      await db.service.create(actorId, {
        title: 'Pokémon Y',
        description: 'Randomlocke de sexta generación',
      });

      expect(db.createRun).toHaveBeenCalledWith({
        data: {
          title: 'Pokémon Y',
          description: 'Randomlocke de sexta generación',
          status: 'DRAFT',
          ownerId: actorId,
        },
        select: expect.any(Object),
      });
    });

    it('rejects attempts to provide another owner', async () => {
      const db = createMockDatabase();

      await expect(
        db.service.create(actorId, {
          title: 'Pokémon Y',
          ownerId: 'another-user',
        } as never),
      ).rejects.toThrow();

      expect(db.transaction).not.toHaveBeenCalled();
    });
  });

  describe('list', () => {
    it('lists the runs the actor owns or collaborates on', async () => {
      const db = createMockDatabase();

      await db.service.list(actorId);

      expect(db.findMany).toHaveBeenCalledWith({
        where: {
          OR: [
            { ownerId: actorId },
            { participants: { some: { userId: actorId, role: 'PLAYER' } } },
          ],
        },
        orderBy: { updatedAt: 'desc' },
        take: 50,
        select: expect.any(Object),
      });
    });
  });

  describe('response fields', () => {
    it('asks only for the public columns in every general response', async () => {
      const db = createMockDatabase();
      const publicColumns = [
        'createdAt',
        'description',
        'id',
        'ownerId',
        'status',
        'title',
        'updatedAt',
      ];

      await db.service.create(actorId, { title: 'Pokémon Y' });
      await db.service.list(actorId);
      await db.service.getById(actorId, runId);

      const selects = [db.createRun, db.findMany, db.findUnique].map(
        (query) => query.mock.lastCall?.[0].select,
      );

      for (const select of selects) {
        expect(Object.keys(select).sort()).toEqual(publicColumns);
      }
    });
  });

  describe('list roles', () => {
    it('marks each run with the role of the actor in it', async () => {
      const db = createMockDatabase();

      db.findMany.mockResolvedValue([
        { id: 'own-run', ownerId: actorId },
        { id: 'shared-run', ownerId: 'another-user' },
      ]);

      const result = await db.service.list(actorId);

      expect(result).toMatchObject([
        { id: 'own-run', role: 'OWNER' },
        { id: 'shared-run', role: 'COLLABORATOR' },
      ]);
    });
  });

  describe('getById', () => {
    it('loads the run after checking the actor can view it', async () => {
      const db = createMockDatabase();

      await db.service.getById(actorId, runId);

      expect(db.findUnique).toHaveBeenCalledWith({
        where: { id: runId },
        select: { ownerId: true },
      });
      expect(db.findUnique).toHaveBeenCalledWith({
        where: { id: runId },
        select: expect.any(Object),
      });
    });

    it('tells the owner they are the owner', async () => {
      const db = createMockDatabase();

      db.findUnique
        .mockResolvedValueOnce({ ownerId: actorId })
        .mockResolvedValueOnce({ id: runId, ownerId: actorId });

      const result = await db.service.getById(actorId, runId);

      expect(result).toMatchObject({ id: runId, role: 'OWNER' });
    });

    it('tells a collaborator they are a collaborator', async () => {
      const db = createMockDatabase();

      db.findUnique
        .mockResolvedValueOnce({ ownerId: 'another-user' })
        .mockResolvedValueOnce({ id: runId, ownerId: 'another-user' });
      db.findParticipant.mockResolvedValue({ role: 'PLAYER' });

      const result = await db.service.getById(actorId, runId);

      expect(result).toMatchObject({ id: runId, role: 'COLLABORATOR' });
    });

    it('returns null when a run is not accessible', async () => {
      const db = createMockDatabase();

      db.findUnique.mockResolvedValue(null);

      const result = await db.service.getById(actorId, runId);

      expect(result).toBeNull();
    });
  });

  describe('update', () => {
    it('updates an owned run and tells the owner they are the owner', async () => {
      const db = createMockDatabase();

      const result = await db.service.update(actorId, runId, {
        title: 'Nuevo nombre',
      });

      expect(db.updateRun).toHaveBeenCalledWith({
        where: { id: runId },
        data: { title: 'Nuevo nombre' },
        select: expect.any(Object),
      });

      expect(result).toMatchObject({ title: 'Nuevo nombre', role: 'OWNER' });
    });

    it('allows clearing the description', async () => {
      const db = createMockDatabase();

      await db.service.update(actorId, runId, {
        description: null,
      });

      expect(db.updateRun).toHaveBeenCalledWith({
        where: { id: runId },
        data: { description: null },
        select: expect.any(Object),
      });
    });

    it.each([
      ['does not exist', [], null],
      ['belongs to someone else', [{ id: runId, ownerId: 'another-user' }], null],
      [
        'is only shared with the actor',
        [{ id: runId, ownerId: 'another-user' }],
        { role: 'PLAYER' },
      ],
    ])('returns null without writing when the run %s', async (_case, locked, participant) => {
      const db = createMockDatabase();

      db.lockRun.mockResolvedValue(locked);
      db.findParticipant.mockResolvedValue(participant);

      expect(await db.service.update(actorId, runId, { status: 'ACTIVE' })).toBeNull();
      expect(db.updateRun).not.toHaveBeenCalled();
    });

    it('rejects changes to ownerId', async () => {
      const db = createMockDatabase();

      await expect(
        db.service.update(actorId, runId, {
          ownerId: 'another-user',
        } as never),
      ).rejects.toThrow();

      expect(db.updateRun).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('deletes only a run owned by the actor', async () => {
      const db = createMockDatabase();

      db.deleteMany.mockResolvedValue({ count: 1 });

      const result = await db.service.remove(actorId, runId);

      expect(db.deleteMany).toHaveBeenCalledWith({
        where: {
          id: runId,
          ownerId: actorId,
        },
      });

      expect(result).toBe(true);
    });

    it('returns false when no run was deleted', async () => {
      const db = createMockDatabase();

      const result = await db.service.remove(actorId, runId);

      expect(result).toBe(false);
    });
  });
});
