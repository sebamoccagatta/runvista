import { isPokemonVarietyForSpecies } from '@runvista/pokemon/varieties';

import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';

import { QUOTAS, QuotaExceededError } from '../../security/quotas.js';

import { IdConflictError } from '../runs/id-conflict.js';
import { requireRunAction } from '../runs/run-access.js';
import { writeToRun } from '../runs/run-write.js';

import {
  createRunPokemonSchema,
  moveRunPokemonSchema,
  updateRunPokemonSchema,
  type CreateRunPokemonInput,
  type MoveRunPokemonInput,
  type UpdateRunPokemonInput,
} from './run-pokemon.schemas.js';

// Lista cerrada: las columnas nuevas se suman a la respuesta en el bloque que las usa.
const pokemonSelect = {
  id: true,
  runId: true,
  speciesId: true,
  pokemonId: true,
  nickname: true,
  level: true,
  isShiny: true,
  pokeBall: true,
  heldItem: true,
  status: true,
  teamSlot: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.RunPokemonSelect;

export class TeamSlotOccupiedError extends Error {
  constructor() {
    super('The selected team slot is occupied');
    this.name = 'TeamSlotOccupiedError';
  }
}

export class InvalidPokemonVarietyError extends Error {
  constructor() {
    super('Pokemon variety does not belong to the selected species');
    this.name = 'InvalidPokemonVarietyError';
  }
}

function isPrismaError(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}

/** Si lo que se repitió fue el id, y no la posición del equipo. */
function isIdTaken(error: unknown): boolean {
  const { meta } = error as {
    meta?: { driverAdapterError?: { cause?: { constraint?: { index?: string } } } };
  };

  return (
    isPrismaError(error, 'P2002') &&
    meta?.driverAdapterError?.cause?.constraint?.index === 'RunPokemon_pkey'
  );
}

export class RunPokemonService {
  constructor(private readonly prisma: PrismaClient) {}

  async list(actorId: string, runId: string) {
    const role = await requireRunAction(this.prisma, actorId, runId, 'view');

    if (!role) {
      return { found: false as const };
    }

    const pokemon = await this.prisma.runPokemon.findMany({
      where: { runId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: pokemonSelect,
    });

    return {
      found: true as const,
      pokemon,
    };
  }

  /**
   * Con `id`, repetir el alta devuelve el Pokémon que ya existe, como esté ahora y sin escribir nada
   * (`created: false`). El candado ordena las repeticiones: la segunda ya ve lo que guardó la primera.
   */
  async create(actorId: string, runId: string, input: CreateRunPokemonInput) {
    const data = createRunPokemonSchema.parse(input);
    const write = { actorId, runId, action: 'managePokemon' as const };

    try {
      const result = await writeToRun(this.prisma, write, async (tx) => {
        if (data.id !== undefined) {
          const pokemon = await tx.runPokemon.findFirst({
            where: { id: data.id, runId },
            select: pokemonSelect,
          });

          // Antes que la cuota: un Pokémon que ya existe no ocupa otro lugar.
          if (pokemon) {
            return { found: true as const, created: false, pokemon };
          }
        }

        const existing = await tx.runPokemon.count({ where: { runId } });

        if (existing >= QUOTAS.pokemonPerRun) {
          throw new QuotaExceededError('POKEMON', QUOTAS.pokemonPerRun);
        }

        const pokemon = await tx.runPokemon.create({
          data: {
            ...(data.id !== undefined && { id: data.id }),
            runId,
            speciesId: data.speciesId,
            ...(data.pokemonId != null && {
              pokemonId: data.pokemonId,
            }),
            nickname: data.nickname ?? null,
            level: data.level ?? null,
            isShiny: data.isShiny,
            pokeBall: data.pokeBall ?? null,
            heldItem: data.heldItem ?? null,
            status: data.status,
            teamSlot: data.status === 'TEAM' ? data.teamSlot! : null,
          },
          select: pokemonSelect,
        });

        return {
          found: true as const,
          created: true,
          pokemon,
        };
      });

      return result ?? { found: false as const };
    } catch (error) {
      // En esta partida no estaba: lo ocupa otra.
      if (isIdTaken(error)) {
        throw new IdConflictError();
      }

      if (data.status === 'TEAM' && isPrismaError(error, 'P2002')) {
        throw new TeamSlotOccupiedError();
      }

      throw error;
    }
  }

  async update(actorId: string, runId: string, pokemonId: string, input: UpdateRunPokemonInput) {
    const data = updateRunPokemonSchema.parse(input);
    const write = { actorId, runId, action: 'managePokemon' as const };

    try {
      const result = await writeToRun(this.prisma, write, async (tx) => {
        const existing = await tx.runPokemon.findFirst({
          where: {
            id: pokemonId,
            runId,
          },
          // La especie solo se lee si hay algo que validar contra ella.
          select:
            data.speciesId !== undefined || data.pokemonId != null
              ? {
                  id: true,
                  speciesId: true,
                }
              : {
                  id: true,
                },
        });

        if (!existing) {
          return { found: false as const };
        }

        const currentSpeciesId =
          'speciesId' in existing && typeof existing.speciesId === 'number'
            ? existing.speciesId
            : undefined;

        const evolves = data.speciesId !== undefined && data.speciesId !== currentSpeciesId;
        const targetSpeciesId = data.speciesId ?? currentSpeciesId;

        if (
          data.pokemonId != null &&
          typeof targetSpeciesId === 'number' &&
          !isPokemonVarietyForSpecies(targetSpeciesId, data.pokemonId)
        ) {
          throw new InvalidPokemonVarietyError();
        }

        const pokemon = await tx.runPokemon.update({
          where: {
            id: pokemonId,
          },
          data: {
            ...(evolves &&
              data.speciesId !== undefined && {
                speciesId: data.speciesId,
              }),
            // La forma anterior no pertenece a la nueva especie: se limpia salvo que se
            // elija otra en el mismo cambio.
            ...(evolves &&
              data.pokemonId === undefined && {
                pokemonId: null,
              }),
            ...(data.pokemonId !== undefined && {
              pokemonId: data.pokemonId,
            }),
            ...(data.nickname !== undefined && {
              nickname: data.nickname,
            }),
            ...(data.level !== undefined && {
              level: data.level,
            }),
            ...(data.isShiny !== undefined && {
              isShiny: data.isShiny,
            }),
            ...(data.pokeBall !== undefined && {
              pokeBall: data.pokeBall,
            }),
            ...(data.heldItem !== undefined && {
              heldItem: data.heldItem,
            }),
          },
          select: pokemonSelect,
        });

        return {
          found: true as const,
          pokemon,
        };
      });

      return result ?? { found: false as const };
    } catch (error) {
      if (isPrismaError(error, 'P2025')) {
        return { found: false as const };
      }

      throw error;
    }
  }

  async move(actorId: string, runId: string, pokemonId: string, input: MoveRunPokemonInput) {
    const data = moveRunPokemonSchema.parse(input);
    const write = { actorId, runId, action: 'managePokemon' as const };

    try {
      const result = await writeToRun(this.prisma, write, async (tx) => {
        const existing = await tx.runPokemon.findFirst({
          where: {
            id: pokemonId,
            runId,
          },
          select: { id: true },
        });

        if (!existing) {
          return { found: false as const };
        }

        const pokemon = await tx.runPokemon.update({
          where: {
            id: pokemonId,
          },
          data: {
            status: data.status,
            teamSlot: data.status === 'TEAM' ? data.teamSlot! : null,
          },
          select: pokemonSelect,
        });

        return {
          found: true as const,
          pokemon,
        };
      });

      return result ?? { found: false as const };
    } catch (error) {
      if (data.status === 'TEAM' && isPrismaError(error, 'P2002')) {
        throw new TeamSlotOccupiedError();
      }

      if (isPrismaError(error, 'P2025')) {
        return { found: false as const };
      }

      throw error;
    }
  }
}
