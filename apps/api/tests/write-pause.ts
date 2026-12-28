// E-5, primera parte: la pausa en la API (RUN_WRITES_PAUSED), con el servidor real y por HTTP.
import assert from 'node:assert/strict';

import {
  createWorld,
  expectSuccess,
  logIn,
  openStream,
  protectedWrites,
  readDomain,
  reads,
  securityOperations,
  send,
  startApi,
  waitUntil,
} from '../scripts/api-harness.js';
import { openTestDatabase } from '../src/db/open-test-database.js';

const prisma = await openTestDatabase();
const world = await createWorld(prisma);
const { owner, run, finishedRun } = world;

try {
  // Un valor dudoso no arranca: sería una pausa que nadie sabe si está activa.
  await assert.rejects(
    startApi({ env: { RUN_WRITES_PAUSED: '1' } }),
    /RUN_WRITES_PAUSED must be exactly/,
  );
  console.log('✓ An ambiguous value does not start the API');

  const paused = await startApi({ env: { RUN_WRITES_PAUSED: 'true' } });

  try {
    assert.match(paused.output(), /writes are paused/i);

    const members = await openStream(paused, `/api/runs/${run.id}/events`, owner);
    const obs = await openStream(paused, `/api/obs/overlays/${run.obsToken}/events`);
    const before = await readDomain(prisma);

    for (const call of protectedWrites(world)) {
      const response = await send(paused, call);

      assert.equal(response.status, 503, `${call.name}: ${response.text}`);
      assert.equal(response.json.error, 'WRITES_PAUSED', call.name);
      assert.equal(response.headers.get('retry-after'), null);
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }

    assert.deepEqual(await readDomain(prisma), before);
    assert.deepEqual([members.events(), obs.events()], [['connected'], ['connected']]);
    console.log(`✓ ${protectedWrites(world).length} protected writes: 503, no change, no notice`);

    await expectSuccess(paused, reads(world));
    await logIn();
    console.log('✓ Reads, login, OBS and live channels keep working');

    await expectSuccess(paused, securityOperations(world, finishedRun));
    assert.equal(await prisma.run.count({ where: { id: finishedRun.id } }), 0);

    // En la abierta, todo menos eliminarla: hace falta para comparar sin la pausa.
    await expectSuccess(paused, [
      {
        name: 'revocar el enlace de OBS',
        method: 'DELETE',
        path: `/api/runs/${run.id}/overlays/${run.overlayId}/obs-access`,
        actor: owner,
      },
    ]);
    await waitUntil(() => obs.events().includes('access-revoked'), 'the revocation notice');
    console.log('✓ Security operations work, also on a finished run, and notify');

    await Promise.all([members.close(), obs.close()]);
  } finally {
    await paused.stop();
  }

  // El mismo recorrido sin la pausa: demuestra que lo rechazado era por ella.
  const open = await startApi({ env: { RUN_WRITES_PAUSED: 'false' } });

  try {
    const members = await openStream(open, `/api/runs/${run.id}/events`, owner);

    await expectSuccess(open, protectedWrites(world));
    await waitUntil(() => members.events().includes('pokemon-changed'), 'the live notice');
    await members.close();
    await expectSuccess(open, [
      { name: 'eliminar la partida', method: 'DELETE', path: `/api/runs/${run.id}`, actor: owner },
    ]);
    console.log('✓ Without the pause, the same writes are saved and notified');
  } finally {
    await open.stop();
  }

  console.log('✓ Write pause (API) completed');
} catch (error) {
  console.error('✗ Write pause (API) failed:', error);
  process.exitCode = 1;
} finally {
  await prisma.run.deleteMany({ where: { ownerId: owner.id } });
  await prisma.$disconnect();
}
