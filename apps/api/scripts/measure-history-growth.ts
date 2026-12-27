// Mediciones de T-1 (ADR 0010): cuánto ocupa el historial y cuánto cuesta escribir cuando ya es
// grande. No es una prueba. Solo corre sobre la base descartable; tarda cerca de un minuto.
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import { openTestDatabase } from '../src/db/open-test-database.js';
import {
  HISTORY_ACTIONS_PER_MINUTE,
  HISTORY_WARNING_EVENTS,
  HistoryLimits,
} from '../src/modules/run-history/history-limits.js';
import { RunHistory } from '../src/modules/run-history/run-history.js';
import { runEventDataSchemas } from '../src/modules/run-history/run-event.schemas.js';

const prisma = await openTestDatabase();
const ownerId = randomUUID();
const limits = new HistoryLimits();

const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

async function timed(repeat: number, work: () => Promise<unknown>): Promise<string> {
  const times: number[] = [];

  for (let i = 0; i < repeat; i += 1) {
    const start = performance.now();
    await work();
    times.push(performance.now() - start);
  }

  return `${median(times).toFixed(1)} ms`;
}

const tableBytes = async () => {
  const [row] = await prisma.$queryRaw<{ bytes: bigint }[]>`
    SELECT pg_total_relation_size('"RunEvent"') AS "bytes"
  `;

  return Number(row!.bytes);
};

try {
  await prisma.user.create({ data: { id: ownerId, displayName: 'T' } });

  const text = '漢'.repeat(200);
  const largest = runEventDataSchemas.RULES_CHANGED.parse({
    preset: { from: 'x'.repeat(40), to: 'x'.repeat(40) },
    rules: Array.from({ length: 50 }, () => ({
      key: 'x'.repeat(60),
      from: 'x'.repeat(40),
      to: 'x'.repeat(40),
    })),
    custom: Array.from({ length: 20 }, () => ({ from: text, to: text })),
  });
  console.log(`Mayor RULES_CHANGED posible: ${Buffer.byteLength(JSON.stringify(largest))} bytes`);

  for (const total of [0, 5_000, 20_000, 100_000]) {
    const run = await prisma.run.create({ data: { title: 'T', ownerId } });
    // Sin el espacio libre de corridas anteriores, que ocultaría parte del crecimiento.
    await prisma.$executeRaw`VACUUM FULL "RunEvent"`;
    const before = await tableBytes();

    for (let saved = 0; saved < total; saved += 5_000) {
      await prisma.runEvent.createMany({
        data: Array.from({ length: 5_000 }, () => ({
          runId: run.id,
          actorId: ownerId,
          type: 'BADGE_OBTAINED',
          data: { key: 'kanto-boulder' },
          voidedAt: new Date(),
          voidedById: ownerId,
        })),
      });
    }

    const perEvent = total ? Math.round(((await tableBytes()) - before) / total) : null;
    await prisma.$executeRaw`ANALYZE "RunEvent"`;

    // Uno por acción, como en `writeToRun`: cada uno admite pocos acontecimientos.
    const newHistory = () => new RunHistory(prisma, run.id, ownerId, limits);
    const cycle = await timed(30, async () => {
      const history = newHistory();
      const event = await history.record({
        type: 'BADGE_OBTAINED',
        data: { key: 'kanto-boulder' },
      });
      await history.findCurrent({ types: ['BADGE_OBTAINED'], key: 'kanto-boulder' });
      await history.void(event.id);
    });
    // El peor caso: no hay ninguno vigente y hay que recorrerlos todos.
    const nothing = await timed(10, () =>
      newHistory().findCurrent({ types: ['BADGE_OBTAINED'], key: 'kanto-boulder' }),
    );
    const volume = await timed(10, () => limits.checkVolume(prisma, run.id, 97n));

    console.log(
      `${total} previos: registrar y anular ${cycle}; buscar sin resultado ${nothing}; aviso ${volume}` +
        (perEvent ? `; ${perEvent} bytes por acontecimiento` : ''),
    );

    if (perEvent) {
      const day = (HISTORY_ACTIONS_PER_MINUTE * 1_440 * perEvent) / 1024 ** 2;
      console.log(
        `  al tope todo el día: ${day.toFixed(0)} MB; aviso a los ${Math.ceil(HISTORY_WARNING_EVENTS / HISTORY_ACTIONS_PER_MINUTE)} min`,
      );
    }
  }

  const clock = { now: 0 };
  const crowded = new HistoryLimits(() => clock.now);
  global.gc?.();
  const heap = process.memoryUsage().heapUsed;
  for (let i = 0; i < 200_000; i += 1) crowded.countAction(randomUUID(), randomUUID());
  global.gc?.();
  console.log(
    `Memoria tras 200.000 pares distintos: ${((process.memoryUsage().heapUsed - heap) / 1024 ** 2).toFixed(1)} MB` +
      (global.gc ? '' : ' (sin --expose-gc: aproximada)'),
  );
  crowded.countAction('a', 'b');
} finally {
  await prisma.run.deleteMany({ where: { ownerId } });
  await prisma.user.deleteMany({ where: { id: ownerId } });
  await prisma.$disconnect();
}
