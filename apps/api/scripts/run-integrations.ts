// Prepara una base de pruebas y ejecuta todas las integraciones. Es el único listado: lo usan
// tanto CI como el desarrollo local, con `pnpm test:integration` desde la raíz.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveTestDatabaseUrl } from '../src/db/test-database.js';

const STEP_TIMEOUT_MS = 120_000;
const apiRoot = fileURLToPath(new URL('..', import.meta.url));
const prismaCli = createRequire(import.meta.url).resolve('prisma/build/index.js');

function list(directory: string, accepts: (path: string) => boolean): string[] {
  return readdirSync(join(apiRoot, directory), { recursive: true, encoding: 'utf8' })
    .map((path) => `${directory}/${path.replaceAll('\\', '/')}`)
    .filter(accepts)
    .sort();
}

function run(name: string, args: string[], env: NodeJS.ProcessEnv): void {
  console.log(`\n▶ ${name}`);

  const result = spawnSync(process.execPath, args, {
    cwd: apiRoot,
    env,
    stdio: 'inherit',
    timeout: STEP_TIMEOUT_MS,
  });

  if (result.status !== 0) {
    const reason = result.error?.message ?? `exit ${result.status ?? result.signal}`;
    throw new Error(`${name} failed (${reason})`);
  }
}

async function main(): Promise<void> {
  // Antes que nada: con una configuración insegura no se ejecuta ningún paso.
  const databaseUrl = resolveTestDatabaseUrl(process.env);

  const scripts = [
    ...list('tests', (path) => path.endsWith('.ts')),
    ...list('src/modules', (path) => path.endsWith('.integration.ts')),
    'src/db/smoke-test.ts',
  ];

  // La CLI de Prisma lee DATABASE_URL. Se fija acá para que nunca tome la de `.env`.
  const prismaEnv = { ...process.env, DATABASE_URL: databaseUrl };
  const scriptEnv: NodeJS.ProcessEnv = { ...process.env };
  delete scriptEnv.DATABASE_URL;

  const prisma = (name: string, ...args: string[]) =>
    run(name, [prismaCli, ...args, '--config', 'prisma7.config.ts'], prismaEnv);

  prisma('Prisma: validar el esquema', 'validate');
  prisma('Prisma: generar el cliente', 'generate');

  // Se importa recién ahora porque depende del cliente generado.
  const { prepareTestDatabase } = await import('../src/db/open-test-database.js');
  const marker = await prepareTestDatabase();
  console.log(
    marker === 'marked'
      ? '\n✓ Base vacía marcada como descartable'
      : '\n✓ Base de pruebas ya marcada; se reutiliza',
  );

  prisma('Prisma: aplicar las migraciones', 'migrate', 'deploy');
  prisma('Prisma: verificar el estado de las migraciones', 'migrate', 'status');

  const failed: string[] = [];

  for (const script of scripts) {
    try {
      run(script, ['--import', 'tsx', script], scriptEnv);
    } catch (error) {
      console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
      failed.push(script);
    }
  }

  console.log(`\nIntegraciones: ${scripts.length - failed.length} de ${scripts.length} aprobadas`);

  if (failed.length > 0) {
    throw new Error(`Failed integrations: ${failed.join(', ')}`);
  }
}

main().catch((error: unknown) => {
  console.error(`\n✗ ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
