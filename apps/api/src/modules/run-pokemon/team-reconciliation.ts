import type { PrismaClient } from '../../generated/prisma/client.js';

import { postgresCode } from '../../db/write-transaction.js';

import { isTransactionConflict } from './published-team.js';
import { TeamSynchronizer } from './team-synchronizer.js';

const PAGE_SIZE = 100;
const MAX_ATTEMPTS = 3;

/** `insufficient_privilege`: la publicación sigue suspendida en la base. */
const PERMISSION_DENIED_CODE = '42501';

export interface ReconciliationResult {
  checked: number;
  /** Partidas cuyo equipo en OBS estaba atrasado. */
  republished: string[];
  failed: { runId: string; error: unknown }[];
}

/**
 * Lleva a OBS los equipos que quedaron sin publicar: los reintentos viven en memoria y se pierden
 * al reiniciar la API, o se abandonan si la pausa suspendió la publicación (ADR 0011).
 *
 * No hace falta saber cuáles quedaron pendientes: se compara cada equipo guardado con el publicado.
 * Solo escribe la copia (`RunPublishedTeam`): no toca la partida ni registra acontecimientos. Se
 * puede repetir y convive con la API en marcha. No avisa a los overlays abiertos, porque corre en
 * otro proceso: vuelven a pedir los datos cuando la API se reinicia.
 */
export async function reconcilePublishedTeams(prisma: PrismaClient): Promise<ReconciliationResult> {
  const synchronizer = new TeamSynchronizer(prisma);
  const result: ReconciliationResult = { checked: 0, republished: [], failed: [] };
  let last: string | null = null;

  for (;;) {
    const runs: { id: string }[] = await prisma.run.findMany({
      where: {
        ...(last !== null && { id: { gt: last } }),
        OR: [{ publishedTeam: { isNot: null } }, { pokemon: { some: { status: 'TEAM' } } }],
      },
      orderBy: { id: 'asc' },
      take: PAGE_SIZE,
      select: { id: true },
    });

    for (const { id } of runs) {
      try {
        const synchronized = await synchronize(synchronizer, id);

        if (synchronized.found && synchronized.changed) {
          result.republished.push(id);
        }
      } catch (error) {
        // Va a fallar igual en todas: mejor cortar que informar una falla por partida.
        if (postgresCode(error) === PERMISSION_DENIED_CODE) {
          throw new Error('Publishing is still suspended in the database', { cause: error });
        }

        // Un equipo mal guardado no debe frenar a los demás.
        result.failed.push({ runId: id, error });
      }

      result.checked += 1;
    }

    last = runs.at(-1)?.id ?? null;

    if (runs.length < PAGE_SIZE) {
      return result;
    }
  }
}

async function synchronize(synchronizer: TeamSynchronizer, runId: string) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await synchronizer.synchronize(runId);
    } catch (error) {
      if (!isTransactionConflict(error) || attempt >= MAX_ATTEMPTS) {
        throw error;
      }
    }
  }
}
