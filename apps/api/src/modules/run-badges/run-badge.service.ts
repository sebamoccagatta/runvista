import {
  calculateLevelCap,
  getGameBadges,
  getGameLeague,
  isGameBadgeKey,
  type GameBadge,
  type LeagueMember,
} from '@runvista/pokemon/badges';

import type { PrismaClient } from '../../generated/prisma/client.js';

import { requireRunAction } from '../runs/run-access.js';
import { writeToRun } from '../runs/run-write.js';

export interface RunBadgeView {
  key: string;
  region: GameBadge['region'];
  name: string;
  leader: string;
  colors: GameBadge['colors'];
  imageUrl: string;
  /** Tope de nivel del juego con el aumento del run ya aplicado. */
  levelCap: number;
  obtained: boolean;
  obtainedAt: Date | null;
}

export type GetRunBadgesResult =
  | { found: false }
  | { found: true; configured: false }
  | {
      found: true;
      configured: true;
      gameId: string;
      levelCapIncrease: number;
      badges: RunBadgeView[];
      /** Tope de la Liga con el aumento del run; `null` si el juego no tiene datos. */
      league: LeagueMember[] | null;
    };

export type SetRunBadgeResult =
  | { status: 'RUN_NOT_FOUND' }
  | { status: 'CONFIGURATION_REQUIRED' }
  | { status: 'BADGE_NOT_AVAILABLE' }
  | { status: 'OK'; obtained: boolean; obtainedAt: Date | null };

export class RunBadgeService {
  constructor(private readonly prisma: PrismaClient) {}

  async getBadges(actorId: string, runId: string): Promise<GetRunBadgesResult> {
    const role = await requireRunAction(this.prisma, actorId, runId, 'view');

    if (!role) {
      return { found: false };
    }

    const configuration = await this.prisma.runConfiguration.findUnique({
      where: { runId },
      select: { gameId: true, levelCapIncrease: true },
    });

    if (!configuration) {
      return { found: true, configured: false };
    }

    const { gameId, levelCapIncrease } = configuration;

    const obtainedRows = await this.prisma.runBadge.findMany({
      where: { runId },
      select: { badgeKey: true, obtainedAt: true },
    });

    const obtainedAt = new Map(obtainedRows.map((row) => [row.badgeKey, row.obtainedAt]));

    const badges = getGameBadges(gameId).map((badge) => ({
      key: badge.key,
      region: badge.region,
      name: badge.name,
      leader: badge.leader,
      colors: badge.colors,
      imageUrl: badge.imageUrl,
      levelCap: calculateLevelCap(badge.levelCap, levelCapIncrease),
      obtained: obtainedAt.has(badge.key),
      obtainedAt: obtainedAt.get(badge.key) ?? null,
    }));

    const league = getGameLeague(gameId);
    const leagueView =
      league?.map((member) => ({
        ...member,
        levelCap: calculateLevelCap(member.levelCap, levelCapIncrease),
      })) ?? null;

    return { found: true, configured: true, gameId, levelCapIncrease, badges, league: leagueView };
  }

  async setBadge(
    actorId: string,
    runId: string,
    key: string,
    obtained: boolean,
  ): Promise<SetRunBadgeResult> {
    const write = { actorId, runId, action: 'manageBadges' as const };

    const result = await writeToRun(this.prisma, write, async (tx, { history }) => {
      const configuration = await tx.runConfiguration.findUnique({
        where: { runId },
        select: { gameId: true },
      });

      if (!configuration) {
        return { status: 'CONFIGURATION_REQUIRED' as const };
      }

      if (!isGameBadgeKey(configuration.gameId, key)) {
        return { status: 'BADGE_NOT_AVAILABLE' as const };
      }

      if (!obtained) {
        await tx.runBadge.deleteMany({ where: { runId, badgeKey: key } });

        // Una medalla anterior al historial no tiene acontecimiento, y no se inventa uno.
        const event = await history.findCurrent({ types: ['BADGE_OBTAINED'], key });

        if (event) {
          await history.void(event.id);
        }

        return { status: 'OK' as const, obtained: false, obtainedAt: null };
      }

      const added = await tx.runBadge.createMany({
        data: [{ runId, badgeKey: key }],
        skipDuplicates: true,
      });

      // Repetir la marca no es un hecho nuevo.
      if (added.count > 0) {
        await history.record({ type: 'BADGE_OBTAINED', data: { key } });
      }

      const row = await tx.runBadge.findUniqueOrThrow({
        where: { runId_badgeKey: { runId, badgeKey: key } },
        select: { obtainedAt: true },
      });

      return { status: 'OK' as const, obtained: true, obtainedAt: row.obtainedAt };
    });

    return result ?? { status: 'RUN_NOT_FOUND' };
  }
}
