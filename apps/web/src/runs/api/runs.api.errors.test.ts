import { describe, expect, it } from 'vitest';

import { getOverlayErrorMessage } from '../overlays/overlay.api';
import { getPokemonErrorMessage } from '../pokemon/pokemon.api';
import { getRunErrorMessage, RATE_LIMITED_MESSAGE, readErrorCode, RunApiError } from './runs.api';

function jsonResponse(body: unknown, status = 409): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('readErrorCode', () => {
  it('reads the error code of the response', async () => {
    expect(await readErrorCode(jsonResponse({ error: 'QUOTA_EXCEEDED' }))).toBe('QUOTA_EXCEEDED');
  });

  it('returns undefined when the response has no usable body', async () => {
    expect(await readErrorCode(new Response('', { status: 500 }))).toBeUndefined();
    expect(await readErrorCode(new Response('<html>', { status: 502 }))).toBeUndefined();
    expect(await readErrorCode(jsonResponse({ error: 42 }))).toBeUndefined();
    expect(await readErrorCode(jsonResponse(null))).toBeUndefined();
  });
});

describe('quota and rate limit messages', () => {
  const quota = new RunApiError('Conflict', 409, 'QUOTA_EXCEEDED');
  const limited = new RunApiError('Too many', 429);

  it('explains that the run limit was reached', () => {
    expect(getRunErrorMessage(quota, 'create')).toBe(
      'Llegaste al máximo de partidas. Eliminá alguna para crear otra.',
    );
  });

  it('tells a quota apart from an occupied team slot', () => {
    expect(getPokemonErrorMessage(quota)).toBe(
      'Esta partida llegó al máximo de Pokémon registrados.',
    );
    expect(getPokemonErrorMessage(new RunApiError('Conflict', 409, 'TEAM_SLOT_OCCUPIED'))).toBe(
      'Esa posición del equipo ya está ocupada.',
    );
    expect(getPokemonErrorMessage(new RunApiError('Conflict', 409))).toBe(
      'Esa posición del equipo ya está ocupada.',
    );
  });

  it('tells a quota apart from a name conflict on overlays', () => {
    expect(getOverlayErrorMessage(quota)).toBe(
      'Esta partida llegó al máximo de diseños de overlay.',
    );
    expect(getOverlayErrorMessage(new RunApiError('Conflict', 409, 'OVERLAY_NAME_CONFLICT'))).toBe(
      'Ya existe un diseño con ese nombre en esta partida.',
    );
  });

  it('asks to wait when requests were limited', () => {
    expect(getRunErrorMessage(limited, 'update')).toBe(RATE_LIMITED_MESSAGE);
    expect(getPokemonErrorMessage(limited)).toBe(RATE_LIMITED_MESSAGE);
    expect(getOverlayErrorMessage(limited)).toBe(RATE_LIMITED_MESSAGE);
  });
});
