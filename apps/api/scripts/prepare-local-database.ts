// Prepara una base local descartable para los ensayos: la marca si está vacía y aplica las
// migraciones. Después se siembra con `pnpm db:local:seed`.
//
// Misma protección que la integración: solo acepta una URL de pruebas local, nunca DATABASE_URL.
// La CLI de Prisma necesita esa variable, así que se fija aquí, solo para ella.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { prepareTestDatabase } from '../src/db/open-test-database.js';
import { resolveTestDatabaseUrl } from '../src/db/test-database.js';

const apiRoot = fileURLToPath(new URL('..', import.meta.url));
const prismaCli = createRequire(import.meta.url).resolve('prisma/build/index.js');

async function main(): Promise<void> {
  const databaseUrl = resolveTestDatabaseUrl(process.env);

  const marker = await prepareTestDatabase();
  console.log(
    marker === 'marked'
      ? '✓ Base vacía marcada como descartable'
      : '✓ Base de pruebas ya marcada; se reutiliza',
  );

  const result = spawnSync(
    process.execPath,
    [prismaCli, 'migrate', 'deploy', '--config', 'prisma7.config.ts'],
    {
      cwd: apiRoot,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'inherit',
      timeout: 120_000,
    },
  );

  if (result.status !== 0) {
    throw new Error('No se pudieron aplicar las migraciones');
  }

  console.log('✓ Migraciones aplicadas. Ya se puede sembrar con pnpm db:local:seed');
}

main().catch((error: unknown) => {
  console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
