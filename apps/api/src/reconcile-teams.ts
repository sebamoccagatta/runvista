// Vuelve a publicar en OBS los equipos atrasados después de una pausa (ADR 0011). Se ejecuta una
// vez, a mano y con el rol de la API: `node dist/reconcile-teams.js`.
import 'dotenv/config';

import { createPrismaClient, resolveDatabasePoolSettings } from './db/prisma.js';
import { reconcilePublishedTeams } from './modules/run-pokemon/team-reconciliation.js';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required to reconcile the published teams');
}

const prisma = createPrismaClient(databaseUrl, resolveDatabasePoolSettings(process.env));

try {
  const { checked, republished, failed } = await reconcilePublishedTeams(prisma);

  console.log(
    `${checked} runs checked, ${republished.length} republished, ${failed.length} failed`,
  );

  console.log(failed.length === 0 ? 'Reconciliation complete' : 'RECONCILIATION INCOMPLETE');

  for (const runId of republished) {
    console.log(`Republished: ${runId}`);
  }

  for (const { runId, error } of failed) {
    console.error(`Failed: ${runId}`, error);
    process.exitCode = 1;
  }
} finally {
  await prisma.$disconnect();
}
