/**
 * Mediciones que respaldan los tiempos de espera de las escrituras (T-12, ADR 0009). No es una
 * prueba: imprime tablas. Usa la misma base descartable que las integraciones.
 *
 *   TEST_DATABASE_URL=... pnpm --filter @runvista/api exec tsx scripts/measure-write-timeouts.ts
 */
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import { openTestDatabase } from '../src/db/open-test-database.js';
import {
  DatabaseBusyError,
  runWriteTransaction,
  WRITE_TIMEOUTS,
} from '../src/db/write-transaction.js';
import { RunPokemonService } from '../src/modules/run-pokemon/run-pokemon.service.js';
import { lockRun } from '../src/modules/runs/run-write.js';

const CONCURRENCY = 10;

// Los de Prisma son los que regían antes, sin límite para el candado.
const PROFILES = {
  'Prisma (antes)': { poolWaitMs: 2_000, lockWaitMs: 60_000, transactionMs: 5_000 },
  'candado 1 s': { poolWaitMs: 1_500, lockWaitMs: 1_000, transactionMs: 3_000 },
  elegidos: { ...WRITE_TIMEOUTS },
  'candado 5 s': { poolWaitMs: 6_000, lockWaitMs: 5_000, transactionMs: 10_000 },
};

const prisma = await openTestDatabase();
const ownerId = randomUUID();
const runIds = Array.from({ length: CONCURRENCY + 1 }, () => randomUUID());

type Timeouts = (typeof PROFILES)[keyof typeof PROFILES];

async function write(runId: string, workMs: number, timeouts: Timeouts) {
  const startedAt = performance.now();
  let outcome = 'ok';

  try {
    await runWriteTransaction(
      prisma,
      async (tx) => {
        await lockRun(tx, runId, timeouts);
        await tx.$executeRaw`SELECT pg_sleep(${workMs / 1000}::float8)`;
      },
      timeouts,
    );
  } catch (error) {
    if (!(error instanceof DatabaseBusyError)) throw error;
    outcome = error.reason;
  }

  return { outcome, ms: Math.round(performance.now() - startedAt) };
}

function summary(results: { outcome: string; ms: number }[]) {
  const outcomes: Record<string, number> = {};

  for (const { outcome } of results) outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;

  return {
    resultado: JSON.stringify(outcomes),
    'más lenta (ms)': Math.max(...results.map((result) => result.ms)),
  };
}

try {
  await prisma.user.create({ data: { id: ownerId, displayName: 'Measure' } });
  await prisma.run.createMany({ data: runIds.map((id) => ({ id, title: 'Measure', ownerId })) });

  const [sharedRunId, ...separateRunIds] = runIds as [string, ...string[]];

  console.log('Costo real: 10 registros simultáneos en la misma partida, 20 rondas');
  const pokemon = new RunPokemonService(prisma);
  const samples: number[] = [];

  for (let round = 0; round < 20; round += 1) {
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        const startedAt = performance.now();
        await pokemon.create(ownerId, sharedRunId, { speciesId: 25 });
        samples.push(performance.now() - startedAt);
      }),
    );
  }

  samples.sort((a, b) => a - b);
  console.table({
    ms: {
      mediana: Math.round(samples[samples.length / 2]!),
      p95: Math.round(samples[Math.floor(samples.length * 0.95)]!),
      máximo: Math.round(samples.at(-1)!),
    },
  });

  for (const [name, timeouts] of Object.entries(PROFILES)) {
    const rows: Record<string, object> = {};

    for (const workMs of [100, 300, 600]) {
      rows[`misma partida, ${workMs} ms`] = summary(
        await Promise.all(
          Array.from({ length: CONCURRENCY }, () => write(sharedRunId, workMs, timeouts)),
        ),
      );
    }

    rows['10 partidas, 600 ms'] = summary(
      await Promise.all(separateRunIds.map((id) => write(id, 600, timeouts))),
    );

    // Una partida trabada ocupa las cinco conexiones; en el medio llega otra partida.
    const blocker = await openTestDatabase();
    let locked!: () => void;
    const isLocked = new Promise<void>((resolve) => (locked = resolve));
    const holding = blocker.$transaction(
      async (tx) => {
        await lockRun(tx, sharedRunId);
        locked();
        await sleep(Math.min(timeouts.lockWaitMs, 5_000) + 500);
      },
      { timeout: 20_000 },
    );

    await isLocked;
    const stuck = Array.from({ length: 5 }, () => write(sharedRunId, 0, timeouts));
    await sleep(50);
    rows['otra partida, con una trabada'] = summary([await write(separateRunIds[0]!, 0, timeouts)]);
    await Promise.all([...stuck, holding]);
    await blocker.$disconnect();

    console.log(`\n${name}: ${JSON.stringify(timeouts)}`);
    console.table(rows);
  }
} finally {
  await prisma.run.deleteMany({ where: { ownerId } });
  await prisma.user.deleteMany({ where: { id: ownerId } });
  await prisma.$disconnect();
}
