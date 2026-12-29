import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { openTestDatabase } from '../src/db/open-test-database.js';

import {
  MAX_COLLABORATORS,
  MAX_PENDING_INVITATIONS,
  RunCollaboratorService,
} from '../src/modules/run-collaborators/run-collaborator.service.js';
import { RunService } from '../src/modules/runs/run.service.js';

const prisma = await openTestDatabase();
const runs = new RunService(prisma);
const collaborators = new RunCollaboratorService(prisma);

const ownerId = randomUUID();
const otherOwnerId = randomUUID();
const aliceId = randomUUID();
const bobId = randomUUID();
const carolId = randomUUID();
const userIds = [ownerId, otherOwnerId, aliceId, bobId, carolId];

const runIds: string[] = [];
const extraUserIds: string[] = [];

async function check(name: string, test: () => Promise<void>) {
  await test();
  console.log(`✓ ${name}`);
}

async function newInvitation(runId: string): Promise<{ id: string; token: string }> {
  const created = await collaborators.createInvitation(ownerId, runId);

  assert.equal(created.status, 'CREATED');

  if (created.status !== 'CREATED') {
    throw new Error('Expected an invitation');
  }

  return { id: created.invitation.id, token: created.token };
}

async function run() {
  await prisma.$connect();

  console.log('Checking run invitations in PostgreSQL...');

  await prisma.user.createMany({
    data: [
      { id: ownerId, displayName: 'Invite Owner' },
      { id: otherOwnerId, displayName: 'Invite Other Owner' },
      { id: aliceId, displayName: 'Alice' },
      { id: bobId, displayName: 'Bob' },
      { id: carolId, displayName: 'Carol' },
    ],
  });

  const { run } = await runs.create(ownerId, { title: 'Invitation test run' });
  runIds.push(run.id);

  await check('Stores only the hash of the invitation link', async () => {
    const { id, token } = await newInvitation(run.id);

    const stored = await prisma.runInvitation.findUniqueOrThrow({ where: { id } });

    assert.notEqual(stored.tokenHash, token);
    assert.equal(stored.tokenHash.length, 64);
    assert.equal(await prisma.runInvitation.count({ where: { tokenHash: token } }), 0);

    await collaborators.revokeInvitation(ownerId, run.id, id);
  });

  await check('Shows what an invitation opens without spending it', async () => {
    const { id, token } = await newInvitation(run.id);

    const preview = await collaborators.preview(token);

    assert.deepEqual(preview, { runTitle: 'Invitation test run', ownerName: 'Invite Owner' });
    assert.equal((await prisma.runInvitation.findUniqueOrThrow({ where: { id } })).usedAt, null);

    await collaborators.revokeInvitation(ownerId, run.id, id);
  });

  const alice = await newInvitation(run.id);

  await check('Accepting adds the person as a collaborator of that run', async () => {
    const result = await collaborators.accept(aliceId, alice.token);

    assert.deepEqual(result, { status: 'ACCEPTED', runId: run.id });

    const participant = await prisma.runParticipant.findUniqueOrThrow({
      where: { runId_userId: { runId: run.id, userId: aliceId } },
    });

    assert.equal(participant.role, 'PLAYER');

    const used = await prisma.runInvitation.findUniqueOrThrow({ where: { id: alice.id } });

    assert.ok(used.usedAt);
    assert.equal(used.usedById, aliceId);

    assert.equal((await runs.getById(aliceId, run.id))?.role, 'COLLABORATOR');
  });

  await check('An invitation works only once', async () => {
    assert.deepEqual(await collaborators.accept(bobId, alice.token), { status: 'INVALID' });
    assert.equal(await collaborators.preview(alice.token), null);
    assert.equal(await runs.getById(bobId, run.id), null);
  });

  await check('Repeating their own acceptance answers the same and writes nothing', async () => {
    const { id, token } = await newInvitation(run.id);

    assert.deepEqual(await collaborators.accept(carolId, token), {
      status: 'ACCEPTED',
      runId: run.id,
    });

    const used = await prisma.runInvitation.findUniqueOrThrow({ where: { id } });
    const joined = await prisma.runParticipant.findMany({ where: { runId: run.id } });

    assert.deepEqual(await collaborators.accept(carolId, token), {
      status: 'ACCEPTED',
      runId: run.id,
    });
    assert.deepEqual(await prisma.runInvitation.findUniqueOrThrow({ where: { id } }), used);
    assert.deepEqual(await prisma.runParticipant.findMany({ where: { runId: run.id } }), joined);
    assert.deepEqual(await collaborators.accept(bobId, token), { status: 'INVALID' });

    // Sin acceso, la invitación usada no sirve para volver.
    assert.equal(await collaborators.removeCollaborator(ownerId, run.id, carolId), true);
    assert.deepEqual(await collaborators.accept(carolId, token), { status: 'INVALID' });
    assert.equal(await runs.getById(carolId, run.id), null);
  });

  await check('The owner opening their own link does not spend it', async () => {
    const { id, token } = await newInvitation(run.id);

    assert.deepEqual(await collaborators.accept(ownerId, token), { status: 'ALREADY_MEMBER' });
    assert.equal((await prisma.runInvitation.findUniqueOrThrow({ where: { id } })).usedAt, null);

    await collaborators.revokeInvitation(ownerId, run.id, id);
  });

  await check('A collaborator opening another link does not spend it either', async () => {
    const { id, token } = await newInvitation(run.id);

    assert.deepEqual(await collaborators.accept(aliceId, token), { status: 'ALREADY_MEMBER' });
    assert.equal((await prisma.runInvitation.findUniqueOrThrow({ where: { id } })).usedAt, null);

    await collaborators.revokeInvitation(ownerId, run.id, id);
  });

  await check('An expired invitation is rejected', async () => {
    const { id, token } = await newInvitation(run.id);

    await prisma.runInvitation.update({
      where: { id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    assert.equal(await collaborators.preview(token), null);
    assert.deepEqual(await collaborators.accept(bobId, token), { status: 'INVALID' });
    assert.equal(await runs.getById(bobId, run.id), null);
  });

  await check('A revoked invitation is rejected', async () => {
    const { id, token } = await newInvitation(run.id);

    assert.equal(await collaborators.revokeInvitation(ownerId, run.id, id), true);
    assert.deepEqual(await collaborators.accept(bobId, token), { status: 'INVALID' });
  });

  await check('A malformed link gets the same answer as an unknown one', async () => {
    assert.deepEqual(await collaborators.accept(bobId, 'not-a-token'), { status: 'INVALID' });
    assert.deepEqual(await collaborators.accept(bobId, 'a'.repeat(64)), { status: 'INVALID' });
    assert.equal(await collaborators.preview('not-a-token'), null);
  });

  await check('Two people opening the same link at once: only one gets in', async () => {
    const { token } = await newInvitation(run.id);

    const results = await Promise.all([
      collaborators.accept(bobId, token),
      collaborators.accept(carolId, token),
    ]);

    const statuses = results.map((result) => result.status).sort();

    assert.deepEqual(statuses, ['ACCEPTED', 'INVALID']);

    const added = await prisma.runParticipant.count({
      where: { runId: run.id, userId: { in: [bobId, carolId] } },
    });

    assert.equal(added, 1);
  });

  await check('Only the owner can invite, list, revoke or remove', async () => {
    const created = await collaborators.createInvitation(aliceId, run.id);

    assert.deepEqual(created, { status: 'RUN_NOT_FOUND' });
    assert.equal((await collaborators.list(aliceId, run.id)).found, false);

    const { id } = await newInvitation(run.id);

    assert.equal(await collaborators.revokeInvitation(aliceId, run.id, id), false);
    assert.equal(await collaborators.removeCollaborator(aliceId, run.id, bobId), false);

    await collaborators.revokeInvitation(ownerId, run.id, id);
  });

  await check('A stranger cannot manage the invitations of another owner’s run', async () => {
    const { id } = await newInvitation(run.id);

    const { run: otherRun } = await runs.create(otherOwnerId, { title: 'Someone else’s run' });
    runIds.push(otherRun.id);

    // La invitación es del run 1: usarla con el run 2 de otra persona no la toca.
    assert.equal(await collaborators.revokeInvitation(otherOwnerId, otherRun.id, id), false);
    assert.equal(await collaborators.revokeInvitation(otherOwnerId, run.id, id), false);

    const intact = await prisma.runInvitation.findUniqueOrThrow({ where: { id } });

    assert.equal(intact.revokedAt, null);

    await collaborators.revokeInvitation(ownerId, run.id, id);
  });

  await check('The owner sees collaborators and pending invitations, never a link', async () => {
    const { id } = await newInvitation(run.id);

    const listed = await collaborators.list(ownerId, run.id);

    assert.ok(listed.found);
    assert.ok(listed.collaborators.some((member) => member.userId === aliceId));
    assert.ok(listed.invitations.some((invitation) => invitation.id === id));
    assert.equal(JSON.stringify(listed).includes('tokenHash'), false);
    assert.equal(JSON.stringify(listed).includes('token'), false);

    await collaborators.revokeInvitation(ownerId, run.id, id);
  });

  await check('Only active invitations are listed', async () => {
    const listed = await collaborators.list(ownerId, run.id);

    assert.ok(listed.found);

    for (const invitation of listed.invitations) {
      const stored = await prisma.runInvitation.findUniqueOrThrow({ where: { id: invitation.id } });

      assert.equal(stored.usedAt, null);
      assert.equal(stored.revokedAt, null);
      assert.ok(stored.expiresAt.getTime() > Date.now());
    }
  });

  await check('Removing a collaborator revokes their access but never the owner’s', async () => {
    const member = (
      await prisma.runParticipant.findMany({
        where: { runId: run.id, userId: { in: [bobId, carolId] } },
      })
    )[0];

    assert.ok(member);

    const removed = await collaborators.removeCollaborator(ownerId, run.id, member.userId);

    assert.equal(removed, true);
    assert.equal(await runs.getById(member.userId, run.id), null);

    assert.equal(await collaborators.removeCollaborator(ownerId, run.id, ownerId), false);
    assert.equal((await runs.getById(ownerId, run.id))?.role, 'OWNER');
  });

  await check('A collaborator can leave, and the owner cannot', async () => {
    assert.equal(await collaborators.leave(aliceId, run.id), true);
    assert.equal(await runs.getById(aliceId, run.id), null);

    assert.equal(await collaborators.leave(aliceId, run.id), false);
    assert.equal(await collaborators.leave(ownerId, run.id), false);
    assert.equal((await runs.getById(ownerId, run.id))?.role, 'OWNER');
  });

  await check('Stops issuing links when too many are pending', async () => {
    const { run: crowded } = await runs.create(ownerId, { title: 'Pending limit run' });
    runIds.push(crowded.id);

    for (let index = 0; index < MAX_PENDING_INVITATIONS; index += 1) {
      await newInvitation(crowded.id);
    }

    const extra = await collaborators.createInvitation(ownerId, crowded.id);

    assert.deepEqual(extra, { status: 'TOO_MANY_INVITATIONS' });
  });

  await check('Stops inviting and accepting when the run is full', async () => {
    const { run: full } = await runs.create(ownerId, { title: 'Full run' });
    runIds.push(full.id);

    const pending = await newInvitation(full.id);

    const members = Array.from({ length: MAX_COLLABORATORS }, () => randomUUID());
    extraUserIds.push(...members);

    await prisma.user.createMany({
      data: members.map((id, index) => ({ id, displayName: `Member ${index}` })),
    });
    await prisma.runParticipant.createMany({
      data: members.map((userId) => ({ runId: full.id, userId, role: 'PLAYER' as const })),
    });

    assert.deepEqual(await collaborators.createInvitation(ownerId, full.id), {
      status: 'RUN_FULL',
    });

    assert.deepEqual(await collaborators.accept(carolId, pending.token), { status: 'RUN_FULL' });
    assert.equal(
      (await prisma.runInvitation.findUniqueOrThrow({ where: { id: pending.id } })).usedAt,
      null,
    );
  });

  await check('Deleting the run deletes its invitations', async () => {
    const { run: doomed } = await runs.create(ownerId, { title: 'Doomed run' });
    runIds.push(doomed.id);

    const { id } = await newInvitation(doomed.id);

    await prisma.run.delete({ where: { id: doomed.id } });

    assert.equal(await prisma.runInvitation.findUnique({ where: { id } }), null);
  });
}

try {
  await run();

  console.log('\nAll run invitation checks passed.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  try {
    await prisma.run.deleteMany({ where: { id: { in: runIds } } });
    await prisma.user.deleteMany({ where: { id: { in: [...userIds, ...extraUserIds] } } });
  } finally {
    await prisma.$disconnect();
  }
}
