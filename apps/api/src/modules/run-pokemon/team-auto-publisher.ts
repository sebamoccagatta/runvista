import { isTransactionConflict } from './published-team.js';
import type { RunPokemonPublicationService } from './run-pokemon-publication.service.js';

// Dos cambios casi simultáneos pueden chocar en la transacción serializable.
// Reintentamos pocas veces para que OBS no quede con el equipo anterior.
const MAX_ATTEMPTS = 3;

export interface TeamAutoPublisherDependencies {
  service: Pick<RunPokemonPublicationService, 'publishIfChanged'>;
  /** Avisa a los overlays abiertos de la partida que hay un equipo nuevo. */
  notify: (runId: string, version: number) => void;
}

export type TeamAutoPublisher = (actorId: string, runId: string) => Promise<void>;

/**
 * Publica el equipo en OBS cuando cambió lo que se ve, y no hace nada si no.
 * Si falla de forma definitiva, relanza el error: quien llama decide cómo registrarlo
 * sin que el fallo afecte a la acción del usuario.
 */
export function createTeamAutoPublisher({
  service,
  notify,
}: TeamAutoPublisherDependencies): TeamAutoPublisher {
  return async (actorId, runId) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const result = await service.publishIfChanged(actorId, runId);

        if (result.found && result.changed) {
          notify(runId, result.publication.version);
        }

        return;
      } catch (error) {
        if (!isTransactionConflict(error) || attempt >= MAX_ATTEMPTS) {
          throw error;
        }
      }
    }
  };
}
