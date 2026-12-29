import { isHeldItemKey } from '@runvista/pokemon/held-items';
import { isPokeBallKey } from '@runvista/pokemon/pokeballs';
import { isPokemonSpeciesId } from '@runvista/pokemon/species';
import { isPokemonVarietyForSpecies } from '@runvista/pokemon/varieties';

import {
  ID_CONFLICT_MESSAGE,
  RATE_LIMITED_MESSAGE,
  RunApiError,
  getRejectedWriteMessage,
} from '../api/runs.api';
import { requestCreate, requestRead, requestWrite } from '../api/transport';

export const POKEMON_STATUSES = ['TEAM', 'BOX', 'FAINTED'] as const;

export type PokemonStatus = (typeof POKEMON_STATUSES)[number];

export interface RunPokemon {
  id: string;
  runId: string;
  speciesId: number;
  pokemonId?: number | null;
  nickname: string | null;
  level: number | null;
  isShiny: boolean;
  // Clave de la Poké Ball. Respuestas antiguas pueden no incluirla.
  pokeBall?: string | null;
  // Clave del objeto equipado. Respuestas antiguas pueden no incluirla.
  heldItem?: string | null;
  status: PokemonStatus;
  teamSlot: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePokemonInput {
  /** Lo elige la web y se conserva en los reintentos. */
  id: string;
  speciesId: number;
  pokemonId?: number | null;
  nickname?: string | null;
  level?: number | null;
  isShiny?: boolean;
  pokeBall?: string | null;
  heldItem?: string | null;
  status?: PokemonStatus;
  teamSlot?: number | null;
}

export interface UpdatePokemonInput {
  /** Nueva especie: evolucionar el Pokémon sin registrar uno nuevo. */
  speciesId?: number;
  pokemonId?: number | null;
  nickname?: string | null;
  level?: number | null;
  isShiny?: boolean;
  pokeBall?: string | null;
  heldItem?: string | null;
}

export interface MovePokemonInput {
  status: PokemonStatus;
  teamSlot?: number | null;
}

function isPokemonStatus(value: unknown): value is PokemonStatus {
  return POKEMON_STATUSES.some((status) => status === value);
}

export function isRunPokemon(value: unknown): value is RunPokemon {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const data = value as Record<string, unknown>;

  if (typeof data.speciesId !== 'number' || !isPokemonSpeciesId(data.speciesId)) {
    return false;
  }

  const validVariety =
    data.pokemonId === undefined ||
    data.pokemonId === null ||
    (typeof data.pokemonId === 'number' &&
      isPokemonVarietyForSpecies(data.speciesId, data.pokemonId));

  const validNickname =
    data.nickname === null || (typeof data.nickname === 'string' && data.nickname.length <= 50);

  const validLevel =
    data.level === null ||
    (typeof data.level === 'number' &&
      Number.isInteger(data.level) &&
      data.level >= 1 &&
      data.level <= 100);

  const validPosition =
    data.status === 'TEAM'
      ? typeof data.teamSlot === 'number' &&
        Number.isInteger(data.teamSlot) &&
        data.teamSlot >= 1 &&
        data.teamSlot <= 6
      : data.teamSlot === null;

  return (
    typeof data.id === 'string' &&
    typeof data.runId === 'string' &&
    validVariety &&
    validNickname &&
    validLevel &&
    typeof data.isShiny === 'boolean' &&
    (data.pokeBall == null ||
      (typeof data.pokeBall === 'string' && isPokeBallKey(data.pokeBall))) &&
    (data.heldItem == null ||
      (typeof data.heldItem === 'string' && isHeldItemKey(data.heldItem))) &&
    isPokemonStatus(data.status) &&
    validPosition &&
    typeof data.createdAt === 'string' &&
    typeof data.updatedAt === 'string'
  );
}

function getPokemonPath(runId: string): string {
  return `/api/runs/${encodeURIComponent(runId)}/pokemon`;
}

function getPokemonItemPath(runId: string, pokemonId: string): string {
  return `${getPokemonPath(runId)}/${encodeURIComponent(pokemonId)}`;
}

/** Comprueba que la respuesta sea de esa partida y de ese Pokémon. */
const isAnswerFor =
  (runId: string, pokemonId: string) =>
  (data: unknown): data is { pokemon: RunPokemon } =>
    typeof data === 'object' &&
    data !== null &&
    'pokemon' in data &&
    isRunPokemon(data.pokemon) &&
    data.pokemon.runId === runId &&
    data.pokemon.id === pokemonId;

async function patchPokemon(
  runId: string,
  pokemonId: string,
  path: string,
  body: unknown,
): Promise<RunPokemon> {
  const { pokemon } = await requestWrite(
    path,
    { method: 'PATCH', body },
    isAnswerFor(runId, pokemonId),
  );

  return pokemon;
}

export async function listRunPokemon(runId: string, signal?: AbortSignal): Promise<RunPokemon[]> {
  const response = await requestRead(getPokemonPath(runId), signal);

  if (
    typeof response !== 'object' ||
    response === null ||
    Array.isArray(response) ||
    !('pokemon' in response) ||
    !Array.isArray(response.pokemon) ||
    !response.pokemon.every((pokemon) => isRunPokemon(pokemon) && pokemon.runId === runId)
  ) {
    throw new Error('Invalid Pokemon list response');
  }

  return response.pokemon;
}

export async function createRunPokemon(
  runId: string,
  input: CreatePokemonInput,
): Promise<{ created: boolean; pokemon: RunPokemon }> {
  const { created, data } = await requestCreate(
    getPokemonPath(runId),
    input,
    isAnswerFor(runId, input.id),
  );

  return { created, pokemon: data.pokemon };
}

export function updateRunPokemon(
  runId: string,
  pokemonId: string,
  input: UpdatePokemonInput,
): Promise<RunPokemon> {
  return patchPokemon(runId, pokemonId, getPokemonItemPath(runId, pokemonId), input);
}

export function moveRunPokemon(
  runId: string,
  pokemonId: string,
  input: MovePokemonInput,
): Promise<RunPokemon> {
  return patchPokemon(runId, pokemonId, `${getPokemonItemPath(runId, pokemonId)}/move`, input);
}

export function getPokemonErrorMessage(error: unknown): string {
  const rejected = getRejectedWriteMessage(error);

  if (rejected) {
    return rejected;
  }

  if (error instanceof RunApiError) {
    if (error.status === 401) {
      return 'Tu sesión expiró. Iniciá sesión nuevamente.';
    }

    if (error.status === 400) {
      return 'Los datos del Pokémon no son válidos.';
    }

    if (error.status === 404) {
      return 'La partida o el Pokémon ya no está disponible.';
    }

    if (error.status === 409 && error.code === 'QUOTA_EXCEEDED') {
      return 'Esta partida llegó al máximo de Pokémon registrados.';
    }

    if (error.code === 'ID_CONFLICT') {
      return ID_CONFLICT_MESSAGE;
    }

    if (error.status === 409) {
      return 'Esa posición del equipo ya está ocupada.';
    }

    if (error.status === 429) {
      return RATE_LIMITED_MESSAGE;
    }
  }

  return 'No pudimos completar la operación. Intentá nuevamente.';
}
