import { describe, expect, it, vi } from 'vitest';

import type { PrismaClient } from '../../generated/prisma/client.js';

import { canPerform, findRunRole, requireRunAction, type RunAction } from './run-access.js';

const actorId = '550e8400-e29b-41d4-a716-446655440000';
const ownerId = '650e8400-e29b-41d4-a716-446655440000';
const runId = '660e8400-e29b-41d4-a716-446655440000';

const ALL_ACTIONS: RunAction[] = [
  'view',
  'managePokemon',
  'manageBadges',
  'publishTeam',
  'manageConfiguration',
  'manageOverlays',
  'editRun',
  'manageCollaborators',
];

const COLLABORATOR_ACTIONS: RunAction[] = ['view', 'managePokemon', 'manageBadges', 'publishTeam'];

function client(options: {
  run: { ownerId: string } | null;
  participant: { role: string } | null;
}) {
  return {
    run: { findUnique: vi.fn().mockResolvedValue(options.run) },
    runParticipant: { findUnique: vi.fn().mockResolvedValue(options.participant) },
  } as unknown as Pick<PrismaClient, 'run' | 'runParticipant'>;
}

describe('canPerform', () => {
  it('lets the owner do everything', () => {
    for (const action of ALL_ACTIONS) {
      expect(canPerform('OWNER', action), action).toBe(true);
    }
  });

  it('lets a collaborator register, move and update Pokémon, mark badges and publish the team', () => {
    for (const action of COLLABORATOR_ACTIONS) {
      expect(canPerform('COLLABORATOR', action), action).toBe(true);
    }
  });

  it('keeps configuration, overlays, run edits and collaborators for the owner only', () => {
    for (const action of [
      'manageConfiguration',
      'manageOverlays',
      'editRun',
      'manageCollaborators',
    ] as const) {
      expect(canPerform('COLLABORATOR', action), action).toBe(false);
    }
  });
});

describe('findRunRole', () => {
  it('returns OWNER for the run owner', async () => {
    const db = client({ run: { ownerId: actorId }, participant: null });

    expect(await findRunRole(db, actorId, runId)).toBe('OWNER');
  });

  it('returns COLLABORATOR for a player registered on that run', async () => {
    const db = client({ run: { ownerId }, participant: { role: 'PLAYER' } });

    expect(await findRunRole(db, actorId, runId)).toBe('COLLABORATOR');
  });

  it('returns null for a stranger', async () => {
    const db = client({ run: { ownerId }, participant: null });

    expect(await findRunRole(db, actorId, runId)).toBeNull();
  });

  it('does not grant access to a viewer in this stage', async () => {
    const db = client({ run: { ownerId }, participant: { role: 'VIEWER' } });

    expect(await findRunRole(db, actorId, runId)).toBeNull();
  });

  it('returns null for a run that does not exist, the same as a run that is not theirs', async () => {
    const db = client({ run: null, participant: null });

    expect(await findRunRole(db, actorId, runId)).toBeNull();
  });

  it('looks the participant up for this run only', async () => {
    const db = client({ run: { ownerId }, participant: { role: 'PLAYER' } });

    await findRunRole(db, actorId, runId);

    expect(db.runParticipant.findUnique).toHaveBeenCalledWith({
      where: { runId_userId: { runId, userId: actorId } },
      select: { role: true },
    });
  });
});

describe('requireRunAction', () => {
  it('returns the role when the action is allowed', async () => {
    const db = client({ run: { ownerId }, participant: { role: 'PLAYER' } });

    expect(await requireRunAction(db, actorId, runId, 'managePokemon')).toBe('COLLABORATOR');
  });

  it('returns null when the role cannot perform the action', async () => {
    const db = client({ run: { ownerId }, participant: { role: 'PLAYER' } });

    expect(await requireRunAction(db, actorId, runId, 'manageOverlays')).toBeNull();
  });

  it('returns null for a stranger even on a view action', async () => {
    const db = client({ run: { ownerId }, participant: null });

    expect(await requireRunAction(db, actorId, runId, 'view')).toBeNull();
  });
});
