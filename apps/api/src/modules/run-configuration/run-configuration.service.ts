import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';

import {
  saveRunConfigurationSchema,
  type SaveRunConfigurationInput,
} from './run-configuration.schemas.js';

// Lista cerrada: `rules` no forma parte de esta respuesta.
const configurationSelect = {
  runId: true,
  gameId: true,
  challengeType: true,
  levelCapIncrease: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.RunConfigurationSelect;

export class RunConfigurationService {
  constructor(private readonly prisma: PrismaClient) {}

  async getByRunId(actorId: string, runId: string) {
    const run = await this.prisma.run.findFirst({
      where: {
        id: runId,
        ownerId: actorId,
      },
      select: {
        id: true,
      },
    });

    if (!run) {
      return {
        found: false as const,
      };
    }

    const configuration = await this.prisma.runConfiguration.findUnique({
      where: {
        runId,
      },
      select: configurationSelect,
    });

    return {
      found: true as const,
      configuration,
    };
  }

  async save(actorId: string, runId: string, input: SaveRunConfigurationInput) {
    const data = saveRunConfigurationSchema.parse(input);

    return this.prisma.$transaction(async (tx) => {
      const run = await tx.run.findFirst({
        where: {
          id: runId,
          ownerId: actorId,
        },
        select: {
          id: true,
        },
      });

      if (!run) {
        return null;
      }

      const levelCapIncrease = data.levelCapIncrease;

      return tx.runConfiguration.upsert({
        where: {
          runId,
        },
        create: {
          runId,
          gameId: data.gameId,
          challengeType: data.challengeType,
          levelCapIncrease: levelCapIncrease ?? 0,
        },
        update: {
          gameId: data.gameId,
          challengeType: data.challengeType,
          ...(levelCapIncrease !== undefined ? { levelCapIncrease } : {}),
        },
        select: configurationSelect,
      });
    });
  }
}
