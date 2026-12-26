import type { PrismaClient } from '../../generated/prisma/client.js';

import { isSameTeam } from './published-team.js';
import { storedTeamSchema } from './run-pokemon-publication.schemas.js';
import { TRANSACTION_OPTIONS, loadTeam, writeSnapshot } from './run-pokemon-publication.service.js';

/**
 * Sincronización interna: lleva a OBS el equipo que ya está guardado en la partida.
 *
 * No comprueba permisos, a propósito. El permiso se exige al guardar cada cambio; una vez
 * confirmado, publicarlo no depende de que su autor siga teniendo acceso. Por eso esta clase
 * no debe llegar a una ruta HTTP: publicar a pedido de una persona es
 * `RunPokemonPublicationService.publish`, que sí la autoriza.
 *
 * Solo recibe el id de la partida: el equipo siempre se lee de la base.
 */
export class TeamSynchronizer {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Publica el equipo solo si lo que se ve en OBS cambió respecto del último
   * snapshot. Sin publicación previa y con el equipo vacío tampoco hay nada que mostrar.
   */
  async synchronize(runId: string) {
    return this.prisma.$transaction(async (tx) => {
      const run = await tx.run.findUnique({ where: { id: runId }, select: { id: true } });

      if (!run) {
        return { found: false as const };
      }

      const stored = await tx.runPublishedTeam.findUnique({
        where: { runId },
        select: { team: true, version: true },
      });

      const team = await loadTeam(tx, runId);

      if (!stored && team.length === 0) {
        return { found: true as const, changed: false as const, version: null };
      }

      if (stored) {
        const previous = storedTeamSchema.safeParse(stored.team);

        // Un snapshot ilegible se vuelve a publicar en lugar de dejar OBS con datos rotos.
        if (previous.success && isSameTeam(previous.data, team)) {
          return { found: true as const, changed: false as const, version: stored.version };
        }
      }

      return {
        found: true as const,
        changed: true as const,
        publication: await writeSnapshot(tx, runId, team),
      };
    }, TRANSACTION_OPTIONS);
  }
}
