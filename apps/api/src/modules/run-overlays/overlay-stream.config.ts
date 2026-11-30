export const OVERLAY_STREAM_CONFIG = Object.freeze({
  maxConnectionsPerRun: 20,
  maxConnectionsTotal: 500,
  // Personas con la partida abierta: hasta 11 miembros, con alguna pestaña de más.
  maxMemberConnectionsPerRun: 30,
  maxMemberConnectionsTotal: 500,
  heartbeatIntervalMs: 25_000,
  retryAfterSeconds: 10,
  maxBufferedBytes: 64 * 1024,
});
