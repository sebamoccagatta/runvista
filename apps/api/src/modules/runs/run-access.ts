import type { PrismaClient } from '../../generated/prisma/client.js';

/**
 * Rol de una persona dentro de un run concreto. El acceso se concede por run:
 * ser colaborador de uno no da acceso a los demás.
 */
export type RunRole = 'OWNER' | 'COLLABORATOR';

/** Lo que puede hacer alguien sobre un run. */
export type RunAction =
  | 'view'
  | 'managePokemon'
  | 'manageBadges'
  | 'publishTeam'
  | 'manageConfiguration'
  | 'manageOverlays'
  | 'editRun'
  | 'manageCollaborators';

const COLLABORATOR_ACTIONS: ReadonlySet<RunAction> = new Set([
  'view',
  'managePokemon',
  'manageBadges',
  'publishTeam',
]);

/** Matriz de permisos. El dueño puede todo; el colaborador, solo lo de equipo y medallas. */
export function canPerform(role: RunRole, action: RunAction): boolean {
  if (role === 'OWNER') {
    return true;
  }

  return COLLABORATOR_ACTIONS.has(action);
}

type AccessClient = Pick<PrismaClient, 'run' | 'runParticipant'>;

/**
 * Rol de `actorId` en `runId`, o `null` si no tiene acceso. Un run inexistente y un
 * run ajeno devuelven lo mismo, para no revelar qué partidas existen.
 */
export async function findRunRole(
  client: AccessClient,
  actorId: string,
  runId: string,
): Promise<RunRole | null> {
  const run = await client.run.findUnique({
    where: { id: runId },
    select: { ownerId: true },
  });

  return run ? resolveRunRole(client, actorId, { id: runId, ownerId: run.ownerId }) : null;
}

/** Igual que `findRunRole`, para quien ya leyó la partida (por ejemplo, con el candado). */
export async function resolveRunRole(
  client: Pick<PrismaClient, 'runParticipant'>,
  actorId: string,
  run: { id: string; ownerId: string },
): Promise<RunRole | null> {
  if (run.ownerId === actorId) {
    return 'OWNER';
  }

  const participant = await client.runParticipant.findUnique({
    where: {
      runId_userId: {
        runId: run.id,
        userId: actorId,
      },
    },
    select: { role: true },
  });

  // VIEWER no se concede en esta etapa: ninguna invitación lo crea.
  return participant?.role === 'PLAYER' ? 'COLLABORATOR' : null;
}

/** Rol del actor en el run, solo si puede realizar `action`; si no, `null`. */
export async function requireRunAction(
  client: AccessClient,
  actorId: string,
  runId: string,
  action: RunAction,
): Promise<RunRole | null> {
  const role = await findRunRole(client, actorId, runId);

  if (role === null || !canPerform(role, action)) {
    return null;
  }

  return role;
}
