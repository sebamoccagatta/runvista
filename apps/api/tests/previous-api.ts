// E-6: vuelta a la API de 277d0b2 con el esquema y los datos del MVP. Solo corre con la pausa
// efectiva, también acá: nunca se le devuelven las escrituras.
import assert from 'node:assert/strict';

import {
  checkPausedDatabase,
  createWorld,
  expectSuccess,
  readDomain,
  reads,
  startApi,
} from '../scripts/api-harness.js';
import { withPreviousApi } from '../scripts/previous-api.js';
import { withSeparatedRoles } from '../scripts/separated-roles.js';
import { openTestDatabase } from '../src/db/open-test-database.js';

try {
  await (await openTestDatabase()).$disconnect();

  await withPreviousApi((root) =>
    withSeparatedRoles('previous', async ({ owner, apiUrl, operate }) => {
      const world = await createWorld(owner);

      await operate('restore-writes');
      await operate(['pause-writes', 'confirm-pause']);

      const previous = await startApi({ databaseUrl: apiUrl, root });

      try {
        await checkPausedDatabase(previous, world, { prisma: owner, databaseUrl: apiUrl, root });
      } finally {
        await previous.stop();
      }

      console.log('✓ The previous API reads and revokes access, and cannot write the domain');

      const after = await readDomain(owner);

      // Los datos que esa versión no conoce siguen ahí al volver a la actual.
      const run = await owner.run.findUniqueOrThrow({
        where: { id: world.run.id },
        include: { events: true, configuration: true, overlays: true, leagueVictories: true },
      });

      assert.equal(run.events.length, 2);
      assert.deepEqual(run.configuration?.rules, { version: 1 });
      assert.deepEqual(run.overlays[0]?.widgets, { kept: true });
      assert.equal(run.overlays[0]?.designVersion, 3);
      assert.equal(run.leagueVictories.length, 1);

      await operate(['restore-writes', 'verify-normal'], { previous_api: 'stopped' });

      const current = await startApi({ databaseUrl: apiUrl });

      try {
        await expectSuccess(current, reads(world));
      } finally {
        await current.stop();
      }

      assert.deepEqual(await readDomain(owner), after);
      console.log('✓ Back on the current API, the MVP data is intact');
    }),
  );

  console.log('✓ Rollback to the previous API completed');
} catch (error) {
  console.error('✗ Rollback to the previous API failed:', error);
  process.exitCode = 1;
}
