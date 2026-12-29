import type { PrismaClient } from '../../generated/prisma/client.js';

import { runWriteTransaction, type WriteTransaction } from '../../db/write-transaction.js';

import { requireRunAction } from '../runs/run-access.js';
import { assertRunIsOpen, lockRun, writeToRun } from '../runs/run-write.js';

import {
  generateInvitationToken,
  hashInvitationToken,
  isValidInvitationToken,
} from './invitation-token.js';

/** Cuánto vive una invitación sin usar. */
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Tope de colaboradores por run. */
export const MAX_COLLABORATORS = 10;

/** Tope de invitaciones pendientes por run, para no acumular enlaces sueltos. */
export const MAX_PENDING_INVITATIONS = 10;

export type CreateInvitationResult =
  | { status: 'RUN_NOT_FOUND' }
  | { status: 'RUN_FULL' }
  | { status: 'TOO_MANY_INVITATIONS' }
  | { status: 'CREATED'; token: string; invitation: { id: string; expiresAt: Date } };

export type AcceptInvitationResult =
  | { status: 'INVALID' }
  | { status: 'ALREADY_MEMBER' }
  | { status: 'RUN_FULL' }
  | { status: 'ACCEPTED'; runId: string };

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

export class RunCollaboratorService {
  constructor(private readonly prisma: PrismaClient) {}

  /** Solo el dueño del run puede invitar. */
  async createInvitation(actorId: string, runId: string): Promise<CreateInvitationResult> {
    const write = { actorId, runId, action: 'manageCollaborators' as const };

    const result = await writeToRun(this.prisma, write, async (tx) => {
      const now = new Date();

      const [collaborators, pending] = await Promise.all([
        tx.runParticipant.count({ where: { runId, role: 'PLAYER' } }),
        tx.runInvitation.count({
          where: { runId, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
        }),
      ]);

      if (collaborators >= MAX_COLLABORATORS) {
        return { status: 'RUN_FULL' as const };
      }

      if (pending >= MAX_PENDING_INVITATIONS) {
        return { status: 'TOO_MANY_INVITATIONS' as const };
      }

      const token = generateInvitationToken();

      const invitation = await tx.runInvitation.create({
        data: {
          runId,
          createdById: actorId,
          tokenHash: hashInvitationToken(token),
          expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
        },
        select: { id: true, expiresAt: true },
      });

      return { status: 'CREATED' as const, token, invitation };
    });

    return result ?? { status: 'RUN_NOT_FOUND' };
  }

  /** Colaboradores e invitaciones pendientes del run. Nunca devuelve los enlaces. */
  async list(actorId: string, runId: string) {
    const role = await requireRunAction(this.prisma, actorId, runId, 'manageCollaborators');

    if (!role) {
      return { found: false as const };
    }

    const [participants, invitations] = await Promise.all([
      this.prisma.runParticipant.findMany({
        where: { runId, role: 'PLAYER' },
        orderBy: { joinedAt: 'asc' },
        select: {
          userId: true,
          joinedAt: true,
          user: { select: { displayName: true } },
        },
      }),
      this.prisma.runInvitation.findMany({
        where: { runId, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, createdAt: true, expiresAt: true },
      }),
    ]);

    return {
      found: true as const,
      collaborators: participants.map((participant) => ({
        userId: participant.userId,
        displayName: participant.user.displayName,
        joinedAt: participant.joinedAt,
      })),
      invitations,
    };
  }

  async revokeInvitation(actorId: string, runId: string, invitationId: string): Promise<boolean> {
    // Quitar acceso sigue disponible con la partida finalizada (D-11) y con la pausa (DT-5).
    const write = {
      actorId,
      runId,
      action: 'manageCollaborators' as const,
      allowFinished: true as const,
      allowPaused: true as const,
    };

    const result = await writeToRun(this.prisma, write, (tx) =>
      tx.runInvitation.updateMany({
        where: { id: invitationId, runId, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    );

    return result !== null && result.count > 0;
  }

  /** El dueño quita a un colaborador de este run. Nunca puede quitarse a sí mismo. */
  async removeCollaborator(actorId: string, runId: string, userId: string): Promise<boolean> {
    // Quitar acceso sigue disponible con la partida finalizada (D-11) y con la pausa (DT-5).
    const write = {
      actorId,
      runId,
      action: 'manageCollaborators' as const,
      allowFinished: true as const,
      allowPaused: true as const,
    };

    const result = await writeToRun(this.prisma, write, (tx) =>
      tx.runParticipant.deleteMany({ where: { runId, userId, role: 'PLAYER' } }),
    );

    return result !== null && result.count > 0;
  }

  /** Un colaborador deja el run. El dueño no puede salir: su fila tiene rol OWNER. */
  async leave(actorId: string, runId: string): Promise<boolean> {
    const leaveRun = async (tx: WriteTransaction) => {
      if (!(await lockRun(tx, runId))) {
        return false;
      }

      const result = await tx.runParticipant.deleteMany({
        where: { runId, userId: actorId, role: 'PLAYER' },
      });

      return result.count > 0;
    };

    return runWriteTransaction(this.prisma, leaveRun, { allowPaused: true });
  }

  /** Qué run abre una invitación, sin gastarla. Inválida, vencida o usada: null. */
  async preview(token: string) {
    if (!isValidInvitationToken(token)) {
      return null;
    }

    const invitation = await this.prisma.runInvitation.findFirst({
      where: {
        tokenHash: hashInvitationToken(token),
        usedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        run: { select: { title: true, owner: { select: { displayName: true } } } },
      },
    });

    if (!invitation) {
      return null;
    }

    return {
      runTitle: invitation.run.title,
      ownerName: invitation.run.owner.displayName,
    };
  }

  /**
   * Usa la invitación para sumar al actor como colaborador. Solo se gasta si la
   * persona realmente puede unirse: si ya es dueña o colaboradora, el enlace queda intacto.
   *
   * Repetir la propia aceptación responde lo mismo mientras conserve el acceso. Nunca lo devuelve: si
   * se lo quitaron, la invitación ya está usada y no sirve.
   */
  async accept(actorId: string, token: string): Promise<AcceptInvitationResult> {
    if (!isValidInvitationToken(token)) {
      return { status: 'INVALID' };
    }

    const tokenHash = hashInvitationToken(token);

    try {
      return await runWriteTransaction(this.prisma, async (tx) => {
        // Primera lectura, sin bloquear: solo para saber qué partida es.
        const target = await tx.runInvitation.findUnique({
          where: { tokenHash },
          select: { runId: true },
        });

        // El orden es siempre partida y después invitación.
        const run = target && (await lockRun(tx, target.runId));

        if (!run) {
          return { status: 'INVALID' as const };
        }

        // Pudo cancelarse, usarse o vencer durante la espera: se vuelve a comprobar.
        const now = new Date();

        const invitation = await tx.runInvitation.findFirst({
          where: { tokenHash, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
          select: { id: true },
        });

        if (!invitation) {
          const alreadyJoined = await tx.runInvitation.findFirst({
            where: {
              tokenHash,
              usedById: actorId,
              run: { participants: { some: { userId: actorId } } },
            },
            select: { id: true },
          });

          return alreadyJoined
            ? { status: 'ACCEPTED' as const, runId: run.id }
            : { status: 'INVALID' as const };
        }

        if (run.ownerId === actorId) {
          return { status: 'ALREADY_MEMBER' as const };
        }

        const existing = await tx.runParticipant.findUnique({
          where: { runId_userId: { runId: run.id, userId: actorId } },
          select: { id: true },
        });

        if (existing) {
          return { status: 'ALREADY_MEMBER' as const };
        }

        // Sumarse es obtener acceso. El enlace no se gasta: sirve si la partida se reabre.
        assertRunIsOpen(run);

        const collaborators = await tx.runParticipant.count({
          where: { runId: run.id, role: 'PLAYER' },
        });

        if (collaborators >= MAX_COLLABORATORS) {
          return { status: 'RUN_FULL' as const };
        }

        // El filtro vuelve a exigir "sin usar": si dos personas abren el enlace a la
        // vez, solo una lo gasta.
        const consumed = await tx.runInvitation.updateMany({
          where: { id: invitation.id, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now, usedById: actorId },
        });

        if (consumed.count !== 1) {
          return { status: 'INVALID' as const };
        }

        await tx.runParticipant.create({
          data: { runId: run.id, userId: actorId, role: 'PLAYER' },
        });

        return { status: 'ACCEPTED' as const, runId: run.id };
      });
    } catch (error) {
      // Con el candado no debería ocurrir. Si otra versión de la API sumó a la persona sin
      // tomarlo, la transacción se deshizo y el enlace no se gastó.
      if (isUniqueViolation(error)) {
        return { status: 'ALREADY_MEMBER' };
      }

      throw error;
    }
  }
}
