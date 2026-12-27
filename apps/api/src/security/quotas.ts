/**
 * Cuotas por usuario. Sin ellas, una sola cuenta gratuita puede llenar la base de datos y
 * multiplicar sus conexiones en vivo creando partidas y overlays sin límite.
 *
 * Son generosas para un uso real: un streamer con varias partidas, un overlay por escena
 * y un equipo, una caja y un cementerio grandes no se acerca a ellas.
 *
 * Se comprueban dentro de la misma transacción que la creación. Los topes por partida son
 * exactos, porque se cuentan con su candado tomado. El de partidas por persona no tiene fila que
 * bloquear: con solicitudes simultáneas puede superarse por muy poco, y el rate limiting lo acota.
 */
export const QUOTAS = Object.freeze({
  /** Partidas que una persona puede tener como dueña. */
  runsPerUser: 25,
  /** Overlays por partida. */
  overlaysPerRun: 10,
  /** Pokémon por partida, entre equipo, caja y bajas. */
  pokemonPerRun: 500,
});

export type QuotaResource = 'RUNS' | 'OVERLAYS' | 'POKEMON';

export class QuotaExceededError extends Error {
  readonly resource: QuotaResource;
  readonly limit: number;

  constructor(resource: QuotaResource, limit: number) {
    super(`Quota exceeded for ${resource}`);
    this.name = 'QuotaExceededError';
    this.resource = resource;
    this.limit = limit;
  }
}
