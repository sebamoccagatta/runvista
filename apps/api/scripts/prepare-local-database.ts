// Prepara una base local descartable para los ensayos: la marca si está vacía y aplica las
// migraciones. Después se siembra con `pnpm db:local:seed`.
//
// Con `--pre-mvp` aplica solo las migraciones anteriores al MVP. Al volver a ejecutarlo sin esa
// opción se aplican las que faltan, sobre los datos ya sembrados (E-1).
//
// Misma protección que la integración: solo acepta una URL de pruebas local, nunca DATABASE_URL.
import { prepareTestDatabase } from '../src/db/open-test-database.js';

import { deployMigrations } from './migrations.js';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const preMvp = args.includes('--pre-mvp');

  if (args.length > (preMvp ? 1 : 0)) {
    throw new Error('La única opción es --pre-mvp');
  }

  const marker = await prepareTestDatabase();
  console.log(
    marker === 'marked'
      ? '✓ Base vacía marcada como descartable'
      : '✓ Base de pruebas ya marcada; se reutiliza',
  );

  deployMigrations(preMvp ? 'pre-mvp' : 'all');

  console.log('✓ Migraciones aplicadas. Ya se puede sembrar con pnpm db:local:seed');
}

main().catch((error: unknown) => {
  console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
