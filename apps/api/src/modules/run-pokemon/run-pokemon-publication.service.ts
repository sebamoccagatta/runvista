import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';

import { assertWritesAllowed } from '../../db/write-pause.js';

import { requireRunAction } from '../runs/run-access.js';

import {
  publishedTeamSchema,
  storedTeamSchema,
  type PublishedPokemon,
} from './run-pokemon-publication.schemas.js';

type Transaction = Prisma.TransactionClient;

export const TRANSACTION_OPTIONS = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
};

/** Pokémon del equipo tal como se publican, ordenados por espacio y ya validados. */
export async function loadTeam(tx: Transaction, runId: string): Promise<PublishedPokemon[]> {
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
      heldItem: true,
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
      heldItem: member.heldItem,
      teamSlot: member.teamSlot,
    };
  });

  // Un Pokémon puede conservar una clave que ya no está en el catálogo. No se dibuja y no
  // debe impedir publicar el resto; su fila no se modifica.
  return publishedTeamSchema.parse(storedTeamSchema.parse(team));
}

export async function writeSnapshot(tx: Transaction, runId: string, team: PublishedPokemon[]) {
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
    const role = await requireRunAction(this.prisma, actorId, runId, 'view');

    if (!role) {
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

  /**
   * Publica el equipo actual a pedido de una persona, haya cambiado o no. Se rechaza con la pausa:
   * si el motivo es un equipo mal guardado, lo llevaría a la transmisión.
   */
  async publish(actorId: string, runId: string) {
    assertWritesAllowed();

    return this.prisma.$transaction(async (tx) => {
      const role = await requireRunAction(tx, actorId, runId, 'publishTeam');

      if (!role) {
        return { found: false as const };
      }

      const team = await loadTeam(tx, runId);

      return {
        found: true as const,
        publication: await writeSnapshot(tx, runId, team),
      };
    }, TRANSACTION_OPTIONS);
  }
}
