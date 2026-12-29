import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';

import {
  DatabaseBusyError,
  rejectWhenPoolIsBusy,
  runWriteTransaction,
  WRITE_TIMEOUTS,
} from '../../db/write-transaction.js';

import { QUOTAS, QuotaExceededError } from '../../security/quotas.js';

import { IdConflictError } from './id-conflict.js';
import { requireRunAction } from './run-access.js';
import { limitStatements, writeToRun } from './run-write.js';

import {
  createRunSchema,
  updateRunSchema,
  type CreateRunInput,
  type UpdateRunInput,
} from './run.schemas.js';

/**
 * Campos de las respuestas generales. Es una lista cerrada a propósito: las columnas internas y los
 * JSONB (objetivos, encuentros fallidos) tienen que pedirse aparte, no viajar en cada listado.
 */
const runSelect = {
  id: true,
  title: true,
  description: true,
  status: true,
  ownerId: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.RunSelect;

export class RunService {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Con `id`, repetir el alta devuelve la partida que ya existe, como esté ahora y sin escribir nada
   * (`created: false`). Encontrarla prueba que existe, no que tenga los datos de esta solicitud.
   */
  async create(actorId: string, input: CreateRunInput) {
    const { id, ...data } = createRunSchema.parse(input);

    return runWriteTransaction(this.prisma, async (tx) => {
      const findExisting = async () => {
        const run = await tx.run.findUnique({ where: { id: id! }, select: runSelect });

        if (run && run.ownerId !== actorId) {
          throw new IdConflictError();
        }

        return run && { created: false, run: { ...run, role: 'OWNER' as const } };
      };

      if (id !== undefined) {
        // Todavía no hay una fila que bloquear: insertar un id que otra transacción está creando
        // espera a que termine, así que esa espera también necesita un límite.
        await limitStatements(tx, WRITE_TIMEOUTS.lockWaitMs);

        // Antes que la cuota: una partida que ya existe no ocupa otro lugar.
        const existing = await findExisting();

        if (existing) return existing;
      }

      const owned = await tx.run.count({ where: { ownerId: actorId } });

      if (owned >= QUOTAS.runsPerUser) {
        // El último lugar pudo ocuparlo este mismo id, confirmado después de buscarlo.
        const existing = id !== undefined && (await findExisting());

        if (existing) return existing;

        throw new QuotaExceededError('RUNS', QUOTAS.runsPerUser);
      }

      // Sin error si el id ya está: un error de PostgreSQL inutilizaría la transacción.
      const [run] = await tx.run.createManyAndReturn({
        data: {
          ...(id !== undefined && { id }),
          title: data.title,
          ...(data.description !== undefined && {
            description: data.description,
          }),
          status: 'DRAFT',
          ownerId: actorId,
          // `historyComplete` queda en false: hoy una muerte no deja acontecimiento. Se activa acá
          // recién cuando esté comprobado que todas las operaciones registran sus hechos (ADR 0010).
        },
        select: runSelect,
        skipDuplicates: true,
      });

      if (!run) {
        // Otra solicitud lo confirmó mientras esta esperaba, y `ReadCommitted` ya lo ve.
        const existing = id !== undefined && (await findExisting());

        // Solo falta si además lo eliminaron en el medio: no se guardó nada y se puede repetir.
        if (!existing) throw new DatabaseBusyError('CONFLICT', undefined);

        return existing;
      }

      await tx.runParticipant.create({
        data: {
          runId: run.id,
          userId: actorId,
          role: 'OWNER',
        },
      });

      return { created: true, run: { ...run, role: 'OWNER' as const } };
    });
  }

  /** Runs propios y los que el actor colabora, cada uno solo en su run. */
  async list(actorId: string) {
    const runs = await this.prisma.run.findMany({
      where: {
        OR: [{ ownerId: actorId }, { participants: { some: { userId: actorId, role: 'PLAYER' } } }],
      },
      orderBy: {
        updatedAt: 'desc',
      },
      take: 50,
      select: runSelect,
    });

    return runs.map((run) => ({
      ...run,
      role: run.ownerId === actorId ? ('OWNER' as const) : ('COLLABORATOR' as const),
    }));
  }

  /** Si la persona puede ver el run: lo necesita el canal en vivo de la página. */
  async canView(actorId: string, runId: string): Promise<boolean> {
    return (await requireRunAction(this.prisma, actorId, runId, 'view')) !== null;
  }

  async getById(actorId: string, runId: string) {
    const role = await requireRunAction(this.prisma, actorId, runId, 'view');

    if (!role) {
      return null;
    }

    const run = await this.prisma.run.findUnique({
      where: { id: runId },
      select: runSelect,
    });

    // El rol viaja con el run para que la pantalla muestre solo lo que corresponde.
    return run ? { ...run, role } : null;
  }

  async update(actorId: string, runId: string, input: UpdateRunInput) {
    const data = updateRunSchema.parse(input);

    return writeToRun(this.prisma, { actorId, runId, action: 'editRun' }, async (tx, { role }) => {
      const run = await tx.run.update({
        where: { id: runId },
        data: {
          ...(data.title !== undefined && {
            title: data.title,
          }),
          ...(data.description !== undefined && {
            description: data.description,
          }),
          ...(data.status !== undefined && {
            status: data.status,
          }),
        },
        select: runSelect,
      });

      return { ...run, role };
    });
  }

  /** Sin candado explícito: el borrado ya bloquea la fila y espera a quien la tenga. */
  async remove(actorId: string, runId: string) {
    const result = await rejectWhenPoolIsBusy(() =>
      this.prisma.run.deleteMany({
        where: {
          id: runId,
          ownerId: actorId,
        },
      }),
    );

    return result.count > 0;
  }
}
