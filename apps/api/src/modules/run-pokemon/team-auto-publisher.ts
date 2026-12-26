import { ZodError } from 'zod';

import { isTransactionConflict } from './published-team.js';
import type { TeamSynchronizer } from './team-synchronizer.js';

// Dos cambios casi simultáneos pueden chocar en la transacción serializable.
// Reintentamos pocas veces en el momento, sin demorar la respuesta al usuario.
const MAX_ATTEMPTS = 3;

// Si aun así falla, se sigue intentando en segundo plano durante unos dos minutos: alcanza
// para un reinicio o un corte breve de la base, y después se abandona.
const DEFAULT_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000];

// El pool tiene cinco conexiones por defecto: la recuperación no debe quitárselas a los pedidos.
const MAX_CONCURRENT_RECOVERIES = 2;

// Hay como mucho una recuperación por partida; este tope acota la memoria en un corte masivo.
const MAX_PENDING_RECOVERIES = 500;

interface PublisherLogger {
  info: (details: object, message: string) => void;
  warn: (details: object, message: string) => void;
  error: (details: object, message: string) => void;
}

export interface TeamAutoPublisherDependencies {
  synchronizer: Pick<TeamSynchronizer, 'synchronize'>;
  /** Avisa a los overlays abiertos de la partida que hay un equipo nuevo. */
  notify: (runId: string, version: number) => void;
  logger: PublisherLogger;
  /** Esperas entre reintentos en segundo plano. Su cantidad es el máximo de reintentos. */
  retryDelaysMs?: readonly number[];
}

export interface TeamAutoPublisher {
  /** Llamar solo después de guardar un cambio autorizado: publicar ya no mira permisos. */
  (runId: string): Promise<void>;
  /** Cancela los reintentos pendientes y espera los que ya están usando la base. */
  close: () => Promise<void>;
}

type PublicationResult = Awaited<ReturnType<TeamSynchronizer['synchronize']>>;

interface Recovery {
  runId: string;
  retries: number;
  timer: ReturnType<typeof setTimeout> | null;
}

/** Un equipo que no pasa la validación va a fallar igual en cada reintento. */
function isPermanentError(error: unknown): boolean {
  return error instanceof ZodError;
}

/**
 * Publica el equipo en OBS cuando cambió lo que se ve, y no hace nada si no.
 *
 * Un fallo que puede ser pasajero no se relanza: queda una recuperación en segundo plano.
 * Cada intento vuelve a leer el equipo dentro de su transacción, así que un reintento
 * publica siempre el estado actual y nunca el que había cuando falló.
 *
 * Las recuperaciones viven en memoria: se pierden si el proceso se reinicia.
 */
export function createTeamAutoPublisher({
  synchronizer,
  notify,
  logger,
  retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
}: TeamAutoPublisherDependencies): TeamAutoPublisher {
  /** La recuperación vigente de cada partida. Una que ya no está acá fue reemplazada. */
  const pending = new Map<string, Recovery>();
  const active = new Set<Promise<void>>();

  let ready: Recovery[] = [];
  let closed = false;

  function isCurrent(recovery: Recovery): boolean {
    return pending.get(recovery.runId) === recovery;
  }

  function discard(recovery: Recovery) {
    if (recovery.timer !== null) {
      clearTimeout(recovery.timer);
      recovery.timer = null;
    }

    if (isCurrent(recovery)) {
      pending.delete(recovery.runId);
    }
  }

  function announce(runId: string, result: PublicationResult, recovering: boolean) {
    if (!result.found) {
      return;
    }

    if (result.changed) {
      notify(runId, result.publication.version);
    } else if (recovering && result.version !== null) {
      // El intento fallido pudo guardar el equipo y perder solo la confirmación: ya no hay
      // diferencia que publicar, pero OBS nunca recibió el aviso.
      notify(runId, result.version);
    }
  }

  function schedule(recovery: Recovery) {
    recovery.timer = setTimeout(() => {
      recovery.timer = null;
      ready.push(recovery);
      startReady();
    }, retryDelaysMs[recovery.retries]);

    recovery.timer.unref();
  }

  function startReady() {
    while (active.size < MAX_CONCURRENT_RECOVERIES) {
      const recovery = ready.shift();

      if (!recovery) {
        return;
      }

      if (!isCurrent(recovery)) {
        continue;
      }

      const attempt = recover(recovery).finally(() => {
        active.delete(attempt);
        startReady();
      });

      active.add(attempt);
    }
  }

  async function recover(recovery: Recovery): Promise<void> {
    const { runId } = recovery;

    recovery.retries += 1;

    try {
      const result = await synchronizer.synchronize(runId);

      // Si la partida se eliminó, no queda nada por publicar: termina en silencio.
      announce(runId, result, true);

      if (isCurrent(recovery)) {
        discard(recovery);

        if (result.found) {
          logger.info({ runId, retries: recovery.retries }, 'Team publication recovered');
        }
      }
    } catch (error) {
      // Un cambio posterior ya publicó o tiene su propia recuperación.
      if (!isCurrent(recovery)) {
        return;
      }

      if (isPermanentError(error) || recovery.retries >= retryDelaysMs.length) {
        discard(recovery);
        logger.error(
          { err: error, runId, retries: recovery.retries },
          'Team publication abandoned: OBS keeps the previous team until the next change',
        );

        return;
      }

      schedule(recovery);
    }
  }

  function startRecovery(runId: string, error: unknown) {
    const previous = pending.get(runId);

    if (closed || (!previous && pending.size >= MAX_PENDING_RECOVERIES)) {
      throw error;
    }

    if (previous) {
      discard(previous);
    }

    const recovery: Recovery = { runId, retries: 0, timer: null };

    pending.set(runId, recovery);
    schedule(recovery);

    logger.warn({ err: error, runId }, 'Team publication failed: retrying in background');
  }

  async function publish(runId: string): Promise<void> {
    // Solo cubre los cambios de una recuperación que ya existía al empezar a leer. Una
    // creada mientras tanto puede deberse a un cambio que esta publicación no vio.
    const covered = pending.get(runId);

    for (let attempt = 1; ; attempt += 1) {
      try {
        const result = await synchronizer.synchronize(runId);

        announce(runId, result, covered !== undefined);

        if (covered && result.found) {
          discard(covered);
        }

        return;
      } catch (error) {
        if (isPermanentError(error)) {
          throw error;
        }

        if (!isTransactionConflict(error) || attempt >= MAX_ATTEMPTS) {
          startRecovery(runId, error);
          return;
        }
      }
    }
  }

  async function close(): Promise<void> {
    closed = true;
    ready = [];

    if (pending.size > 0) {
      logger.warn(
        { runIds: [...pending.keys()] },
        'Pending team publications discarded by the server shutdown',
      );
    }

    for (const recovery of [...pending.values()]) {
      discard(recovery);
    }

    await Promise.all(active);
  }

  return Object.assign(publish, { close });
}
