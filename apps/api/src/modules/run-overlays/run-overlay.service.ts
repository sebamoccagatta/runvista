import { upgradeLayout, type OverlayLayout } from '@runvista/overlay-engine';

import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';

import { rejectWhenPoolIsBusy } from '../../db/write-transaction.js';

import { QUOTAS, QuotaExceededError } from '../../security/quotas.js';

import { writeToRun } from '../runs/run-write.js';

import {
  createRunOverlaySchema,
  updateRunOverlaySchema,
  type CreateRunOverlayInput,
  type UpdateRunOverlayInput,
} from './run-overlay.schemas.js';

import { generateOverlayToken, hashOverlayToken, isValidOverlayToken } from './overlay-token.js';

import { storedTeamSchema } from '../run-pokemon/run-pokemon-publication.schemas.js';

import { buildPublicBadges } from './public-badges.js';

export class OverlayNameConflictError extends Error {
  constructor() {
    super('An overlay with this name already exists in the run');
    this.name = 'OverlayNameConflictError';
  }
}

function isPrismaError(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}

function toJsonValue(value: CreateRunOverlayInput['layout']): Prisma.InputJsonValue {
  return value as unknown as Prisma.InputJsonValue;
}

/**
 * Los overlays guardados antes de los estilos tienen layout v1. Se convierten a
 * v2 al leerlos, sin migrar la base: se persisten como v2 en el próximo guardado.
 * Un layout corrupto se devuelve sin cambios, como antes.
 */
function withUpgradedLayout<T extends { layout: Prisma.JsonValue }>(
  overlay: T,
): Omit<T, 'layout'> & { layout: Prisma.JsonValue | OverlayLayout } {
  const layout = upgradeLayout(overlay.layout);

  return layout === null ? overlay : { ...overlay, layout };
}

const overlaySelect = {
  id: true,
  runId: true,
  name: true,
  layout: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.RunOverlaySelect;

export class RunOverlayService {
  constructor(private readonly prisma: PrismaClient) {}

  async list(actorId: string, runId: string) {
    const run = await this.prisma.run.findFirst({
      where: { id: runId, ownerId: actorId },
      select: { id: true },
    });

    if (!run) {
      return { found: false as const };
    }

    const overlays = await this.prisma.runOverlay.findMany({
      where: { runId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: overlaySelect,
    });

    return {
      found: true as const,
      overlays: overlays.map(withUpgradedLayout),
    };
  }

  async getById(actorId: string, runId: string, overlayId: string) {
    const overlay = await this.prisma.runOverlay.findFirst({
      where: {
        id: overlayId,
        runId,
        run: { ownerId: actorId },
      },
      select: overlaySelect,
    });

    return overlay ? withUpgradedLayout(overlay) : null;
  }

  async create(actorId: string, runId: string, input: CreateRunOverlayInput) {
    const data = createRunOverlaySchema.parse(input);
    const write = { actorId, runId, action: 'manageOverlays' as const };

    try {
      const result = await writeToRun(this.prisma, write, async (tx) => {
        const existing = await tx.runOverlay.count({ where: { runId } });

        if (existing >= QUOTAS.overlaysPerRun) {
          throw new QuotaExceededError('OVERLAYS', QUOTAS.overlaysPerRun);
        }

        const overlay = await tx.runOverlay.create({
          data: {
            runId,
            name: data.name,
            layout: toJsonValue(data.layout),
          },
          select: overlaySelect,
        });

        return {
          found: true as const,
          overlay: withUpgradedLayout(overlay),
        };
      });

      return result ?? { found: false as const };
    } catch (error) {
      if (isPrismaError(error, 'P2002')) {
        throw new OverlayNameConflictError();
      }

      throw error;
    }
  }

  async update(actorId: string, runId: string, overlayId: string, input: UpdateRunOverlayInput) {
    const data = updateRunOverlaySchema.parse(input);
    const write = { actorId, runId, action: 'manageOverlays' as const };

    try {
      return await writeToRun(this.prisma, write, async (tx) => {
        const result = await tx.runOverlay.updateMany({
          where: { id: overlayId, runId },
          data: {
            ...(data.name !== undefined && { name: data.name }),
            ...(data.layout !== undefined && {
              layout: toJsonValue(data.layout),
            }),
          },
        });

        if (result.count === 0) {
          return null;
        }

        const overlay = await tx.runOverlay.findUniqueOrThrow({
          where: { id: overlayId },
          select: overlaySelect,
        });

        return withUpgradedLayout(overlay);
      });
    } catch (error) {
      if (isPrismaError(error, 'P2002')) {
        throw new OverlayNameConflictError();
      }

      throw error;
    }
  }

  async remove(actorId: string, runId: string, overlayId: string) {
    const write = { actorId, runId, action: 'manageOverlays' as const };

    const result = await writeToRun(this.prisma, write, (tx) =>
      tx.runOverlay.deleteMany({ where: { id: overlayId, runId } }),
    );

    return result !== null && result.count > 0;
  }

  // Generar o renovar el acceso de solo lectura. Este método y el siguiente no toman el candado de
  // la partida: son una sola actualización con su filtro de dueño.
  // El propietario puede recuperar el token mediante el endpoint de acceso OBS.

  async issueObsToken(actorId: string, runId: string, overlayId: string) {
    const token = generateOverlayToken();

    const result = await rejectWhenPoolIsBusy(() =>
      this.prisma.runOverlay.updateMany({
        where: {
          id: overlayId,
          runId,
          run: { ownerId: actorId },
        },
        data: {
          obsPublicId: token,
          obsTokenHash: null,
        },
      }),
    );

    return result.count === 1 ? token : null;
  }

  // Invalidar el token anterior sin eliminar el diseño.

  async revokeObsToken(actorId: string, runId: string, overlayId: string) {
    const result = await rejectWhenPoolIsBusy(() =>
      this.prisma.runOverlay.updateMany({
        where: {
          id: overlayId,
          runId,
          run: { ownerId: actorId },
        },
        data: {
          obsPublicId: null,
          obsTokenHash: null,
        },
      }),
    );

    return result.count === 1;
  }

  // Acceso público, limitado a los datos necesarios para renderizar.

  async getPublicOverlay(token: string) {
    if (!isValidOverlayToken(token)) {
      return null;
    }

    const overlay = await this.prisma.runOverlay.findFirst({
      where: {
        OR: [{ obsPublicId: token }, { obsTokenHash: hashOverlayToken(token) }],
      },
      select: {
        layout: true,
        run: {
          select: {
            publishedTeam: {
              select: {
                team: true,
              },
            },
            configuration: {
              select: {
                gameId: true,
              },
            },
            badges: {
              select: {
                badgeKey: true,
              },
            },
          },
        },
      },
    });

    if (!overlay) {
      return null;
    }

    const layout = upgradeLayout(overlay.layout);

    if (layout === null) {
      return null;
    }

    const rawTeam = overlay.run.publishedTeam?.team ?? [];
    const parsedTeam = storedTeamSchema.safeParse(rawTeam);

    if (!parsedTeam.success) {
      return null;
    }

    // Las medallas se leen en vivo; el equipo sigue el último snapshot publicado.
    const badges = buildPublicBadges(
      overlay.run.configuration?.gameId ?? null,
      new Set(overlay.run.badges.map((badge) => badge.badgeKey)),
    );

    return {
      layout,
      pokemon: parsedTeam.data,
      badges,
    };
  }

  async getObsAccess(actorId: string, runId: string, overlayId: string) {
    const overlay = await this.prisma.runOverlay.findFirst({
      where: {
        id: overlayId,
        runId,
        run: { ownerId: actorId },
      },
      select: {
        obsPublicId: true,
        obsTokenHash: true,
      },
    });

    if (!overlay) {
      return { found: false as const };
    }

    return {
      found: true as const,
      token: overlay.obsPublicId,
      hasLegacyAccess: overlay.obsPublicId === null && overlay.obsTokenHash !== null,
    };
  }

  async getObsStreamAccess(token: string) {
    if (!isValidOverlayToken(token)) {
      return null;
    }

    const overlay = await this.prisma.runOverlay.findFirst({
      where: {
        OR: [{ obsPublicId: token }, { obsTokenHash: hashOverlayToken(token) }],
      },
      select: {
        id: true,
        runId: true,
      },
    });

    if (!overlay) {
      return null;
    }

    return {
      overlayId: overlay.id,
      runId: overlay.runId,
    };
  }
}
