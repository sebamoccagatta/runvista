import { isBadgeImageUrl } from '@runvista/pokemon/badges';

import { requestRead, requestWrite } from '../api/transport';

export interface RunBadge {
  key: string;
  region: string;
  name: string;
  leader: string;
  colors: { primary: string; secondary: string };
  imageUrl: string;
  levelCap: number;
  obtained: boolean;
  obtainedAt: string | null;
}

/** Medalla tal como la envía el overlay público: solo lo que se dibuja. */
export interface OverlayBadge {
  key: string;
  name: string;
  colors: { primary: string; secondary: string };
  imageUrl: string;
  obtained: boolean;
}

export type RunBadgesState =
  | { configured: false; badges: [] }
  | {
      configured: true;
      gameId: string;
      levelCapIncrease: number;
      badges: RunBadge[];
      /** Opcional: la web y la API se despliegan por separado. */
      league?: { name: string; role: 'elite' | 'champion'; levelCap: number }[] | null;
    };

const HEX_COLOR = /^#[0-9a-f]{6}$/;

function isBadge(value: unknown): value is RunBadge {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const data = value as Record<string, unknown>;
  const colors = data.colors as Record<string, unknown> | undefined;

  return (
    typeof data.key === 'string' &&
    typeof data.region === 'string' &&
    typeof data.name === 'string' &&
    typeof data.leader === 'string' &&
    typeof colors?.primary === 'string' &&
    HEX_COLOR.test(colors.primary) &&
    typeof colors?.secondary === 'string' &&
    HEX_COLOR.test(colors.secondary) &&
    isBadgeImageUrl(data.imageUrl) &&
    typeof data.levelCap === 'number' &&
    typeof data.obtained === 'boolean' &&
    (data.obtainedAt === null || typeof data.obtainedAt === 'string')
  );
}

function isLeague(value: unknown): boolean {
  if (value === undefined || value === null) return true;

  return Array.isArray(value) && value.every(isLeagueMember);
}

function isLeagueMember(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;

  const data = value as Record<string, unknown>;

  return (
    typeof data.name === 'string' &&
    (data.role === 'elite' || data.role === 'champion') &&
    typeof data.levelCap === 'number'
  );
}

function isState(value: unknown): value is RunBadgesState {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const data = value as Record<string, unknown>;

  if (!Array.isArray(data.badges) || !data.badges.every(isBadge)) {
    return false;
  }

  if (data.configured === false) {
    return data.badges.length === 0;
  }

  return (
    data.configured === true &&
    typeof data.gameId === 'string' &&
    typeof data.levelCapIncrease === 'number' &&
    isLeague(data.league)
  );
}

function isSavedBadge(value: unknown): value is { obtainedAt: string | null } {
  if (typeof value !== 'object' || value === null || !('obtainedAt' in value)) {
    return false;
  }

  return value.obtainedAt === null || typeof value.obtainedAt === 'string';
}

const badgesPath = (runId: string) => `/api/runs/${encodeURIComponent(runId)}/badges`;

export async function getRunBadges(runId: string, signal?: AbortSignal): Promise<RunBadgesState> {
  const payload = await requestRead(badgesPath(runId), signal);

  if (!isState(payload)) {
    throw new Error('Invalid badges response');
  }

  return payload;
}

export function setRunBadge(
  runId: string,
  key: string,
  obtained: boolean,
): Promise<{ obtainedAt: string | null }> {
  return requestWrite(
    `${badgesPath(runId)}/${encodeURIComponent(key)}`,
    { method: 'PUT', body: { obtained } },
    isSavedBadge,
  );
}
