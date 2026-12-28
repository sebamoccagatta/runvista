import { isPokemonGameId } from '@runvista/pokemon';

import { requestRead, requestWrite } from '../api/transport';

export const CHALLENGE_TYPES = ['NORMAL', 'NUZLOCKE', 'RANDOMLOCKE', 'CUSTOM'] as const;

export type ChallengeType = (typeof CHALLENGE_TYPES)[number];

export const CHALLENGE_LABELS: Record<ChallengeType, string> = {
  NORMAL: 'Normal',
  NUZLOCKE: 'Nuzlocke',
  RANDOMLOCKE: 'Randomlocke',
  CUSTOM: 'Personalizado',
};

export const MAX_LEVEL_CAP_INCREASE = 100;

export interface RunConfiguration {
  runId: string;
  gameId: string;
  challengeType: ChallengeType;
  /** Aumento porcentual del nivel de los rivales; se aplica a los topes de medalla. */
  levelCapIncrease: number;
  createdAt: string;
  updatedAt: string;
}

export interface SaveRunConfigurationInput {
  gameId: string;
  challengeType: ChallengeType;
  levelCapIncrease?: number;
}

function isChallengeType(value: unknown): value is ChallengeType {
  return CHALLENGE_TYPES.some((type) => type === value);
}

function isConfiguration(value: unknown): value is RunConfiguration {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const data = value as Record<string, unknown>;

  return (
    typeof data.runId === 'string' &&
    typeof data.gameId === 'string' &&
    isPokemonGameId(data.gameId) &&
    isChallengeType(data.challengeType) &&
    Number.isInteger(data.levelCapIncrease) &&
    (data.levelCapIncrease as number) >= 0 &&
    (data.levelCapIncrease as number) <= MAX_LEVEL_CAP_INCREASE &&
    typeof data.createdAt === 'string' &&
    typeof data.updatedAt === 'string'
  );
}

const configurationPath = (runId: string) => `/api/runs/${encodeURIComponent(runId)}/configuration`;

function hasConfiguration(value: unknown): value is { configuration: unknown } {
  return typeof value === 'object' && value !== null && 'configuration' in value;
}

function isSavedConfiguration(
  value: unknown,
  runId: string,
): value is { configuration: RunConfiguration } {
  return (
    hasConfiguration(value) &&
    isConfiguration(value.configuration) &&
    value.configuration.runId === runId
  );
}

/** `null`: la partida todavía no tiene juego. */
export async function getRunConfiguration(
  runId: string,
  signal?: AbortSignal,
): Promise<RunConfiguration | null> {
  const payload = await requestRead(configurationPath(runId), signal);

  if (hasConfiguration(payload) && payload.configuration === null) {
    return null;
  }

  if (!isSavedConfiguration(payload, runId)) {
    throw new Error('Invalid configuration response');
  }

  return payload.configuration;
}

export async function saveRunConfiguration(
  runId: string,
  input: SaveRunConfigurationInput,
): Promise<RunConfiguration> {
  const { configuration } = await requestWrite(
    configurationPath(runId),
    { method: 'PUT', body: input },
    (data): data is { configuration: RunConfiguration } => isSavedConfiguration(data, runId),
  );

  return configuration;
}
