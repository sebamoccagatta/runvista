// Código de la API anterior al MVP, tal como está en producción, para ensayar la vuelta atrás.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PREVIOUS_API_COMMIT = '277d0b2';

const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url));

function run(command: string, args: string[], cwd: string): void {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', timeout: 60_000 });

  if (result.status !== 0) {
    throw new Error(
      `${command} ${args[0]} failed (${result.status}): ${result.error?.message ?? result.stderr}`,
    );
  }
}

/**
 * Extrae la API de ese commit dentro de `apps/api/tmp` (ignorada por Git): ahí encuentra las
 * dependencias externas ya instaladas. Los paquetes propios son los de ese commit, compilados aparte.
 */
export async function withPreviousApi(work: (root: string) => Promise<void>): Promise<void> {
  const parent = join(repositoryRoot, 'apps/api/tmp');

  mkdirSync(parent, { recursive: true });

  const directory = mkdtempSync(join(parent, 'previous-api-'));

  try {
    const archive = relative(repositoryRoot, join(directory, 'api.tar')).replaceAll('\\', '/');

    run(
      'git',
      ['archive', '-o', archive, PREVIOUS_API_COMMIT, 'apps/api', 'packages', 'tsconfig.base.json'],
      repositoryRoot,
    );
    // Ruta relativa: el `tar` de Git para Windows toma `C:` como el nombre de un servidor.
    run('tar', ['-xf', 'api.tar'], directory);

    const root = join(directory, 'apps/api');
    const prismaCli = join(repositoryRoot, 'apps/api/node_modules/prisma/build/index.js');

    const tsc = createRequire(join(repositoryRoot, 'package.json')).resolve('typescript/bin/tsc');
    const scope = join(root, 'node_modules/@runvista');

    mkdirSync(scope, { recursive: true });

    for (const name of ['pokemon', 'overlay-engine']) {
      const source = join(directory, 'packages', name);

      run(process.execPath, [tsc, '-p', 'tsconfig.json'], source);
      // Con prioridad sobre los actuales. `junction` no requiere privilegios en Windows.
      symlinkSync(source, join(scope, name), 'junction');
    }

    run(process.execPath, [prismaCli, 'generate', '--config', 'prisma7.config.ts'], root);
    await work(root);
  } finally {
    // Solo la carpeta que creó esta ejecución. Windows puede tardar en soltar la de un proceso que
    // acaba de terminar.
    rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
