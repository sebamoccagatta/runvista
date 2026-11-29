import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';

import { isSameTeam } from './published-team.js';
import { publishedTeamSchema, type PublishedPokemon } from './run-pokemon-publication.schemas.js';

type Transaction = Prisma.TransactionClient;

const TRANSACTION_OPTIONS = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
};

/** Pokémon del equipo tal como se publican, ordenados por espacio y ya validados. */
async function loadTeam(tx: Transaction, runId: string): Promise<PublishedPokemon[]> {
  const pokemon = await tx.runPokemon.findMany({
    where: {
      runId,
      status: 'TEAM',
    },
    select: {
      speciesId: true,
      pokemonId: true,
      nickname: true,
      level: true,
      isShiny: true,
      pokeBall: true,
      teamSlot: true,
    },
    orderBy: { teamSlot: 'asc' },
  });

  const team: PublishedPokemon[] = pokemon.map((member) => {
    if (member.teamSlot === null) {
      throw new Error('Team Pokemon must have a team slot');
    }

    return {
      speciesId: member.speciesId,
      pokemonId: member.pokemonId,
      nickname: member.nickname,
      level: member.level,
      isShiny: member.isShiny,
      pokeBall: member.pokeBall,
      teamSlot: member.teamSlot,
    };
  });

  return publishedTeamSchema.parse(team);
}

async function writeSnapshot(tx: Transaction, runId: string, team: PublishedPokemon[]) {
  const publishedAt = new Date();

  const publication = await tx.runPublishedTeam.upsert({
    where: { runId },
    create: {
      runId,
      team: team as Prisma.InputJsonValue,
      version: 1,
      publishedAt,
    },
    update: {
      team: team as Prisma.InputJsonValue,
      version: { increment: 1 },
      publishedAt,
    },
  });

  return {
    version: publication.version,
    publishedAt: publication.publishedAt,
    pokemon: team,
  };
}

export class RunPokemonPublicationService {
  constructor(private readonly prisma: PrismaClient) {}

  async getStatus(actorId: string, runId: string) {
    const run = await this.prisma.run.findFirst({
      where: {
        id: runId,
        ownerId: actorId,
      },
      select: { id: true },
    });

    if (!run) {
      return { found: false as const };
    }

    const publication = await this.prisma.runPublishedTeam.findUnique({
      where: { runId },
    });

    return {
      found: true as const,
      publication: publication
        ? {
            version: publication.version,
            publishedAt: publication.publishedAt,
          }
        : null,
    };
  }

  /** Publica el equipo actual, haya cambiado o no. */
  async publish(actorId: string, runId: string) {
    return this.prisma.$transaction(async (tx) => {
      const run = await tx.run.findFirst({
        where: {
          id: runId,
          ownerId: actorId,
        },
        select: { id: true },
      });

      if (!run) {
        return { found: false as const };
      }

      const team = await loadTeam(tx, runId);

      return {
        found: true as const,
        publication: await writeSnapshot(tx, runId, team),
      };
    }, TRANSACTION_OPTIONS);
  }

  /**
   * Publica el equipo solo si lo que se ve en OBS cambió respecto del último
   * snapshot. Sin publicación previa y con el equipo vacío tampoco hay nada que mostrar.
   */
  async publishIfChanged(actorId: string, runId: string) {
    return this.prisma.$transaction(async (tx) => {
      const run = await tx.run.findFirst({
        where: {
          id: runId,
          ownerId: actorId,
        },
        select: {
          id: true,
          publishedTeam: { select: { team: true } },
        },
      });

      if (!run) {
        return { found: false as const };
      }

      const team = await loadTeam(tx, runId);
      const stored = run.publishedTeam;

      if (!stored && team.length === 0) {
        return { found: true as const, changed: false as const };
      }

      if (stored) {
        const previous = publishedTeamSchema.safeParse(stored.team);

        // Un snapshot ilegible se vuelve a publicar en lugar de dejar OBS con datos rotos.
        if (previous.success && isSameTeam(previous.data, team)) {
          return { found: true as const, changed: false as const };
        }
      }

      return {
        found: true as const,
        changed: true as const,
        publication: await writeSnapshot(tx, runId, team),
      };
    }, TRANSACTION_OPTIONS);
  }
}
