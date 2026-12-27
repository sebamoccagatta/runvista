// Audita las dependencias de producción y de desarrollo. Se ejecuta con `pnpm audit:deps`.
import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

import { evaluateAudit, parseAuditReport, parseExceptions } from './audit-policy.mjs';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

function runPnpmAudit() {
  // La ruta de pnpm la define `pnpm run`; así no hace falta un shell en Windows.
  const pnpm = process.env.npm_execpath;

  if (!pnpm) {
    throw new Error('run it with pnpm audit:deps');
  }

  const isScript = /\.[cm]?js$/.test(pnpm);
  // Con `production` u `only` en la configuración, pnpm omite sin avisar las de desarrollo.
  const args = ['audit', '--json', '--config.production=false', '--config.only='];

  const result = spawnSync(isScript ? process.execPath : pnpm, isScript ? [pnpm, ...args] : args, {
    cwd: fileURLToPath(root),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 120_000,
  });

  if (result.error || result.status === null) {
    throw new Error(`pnpm audit did not finish: ${result.error?.message ?? result.signal}`);
  }

  return parseAuditReport(result.stdout, result.status);
}

function describe(finding) {
  const { severity, package: name, version, advisory, title, path } = finding;
  return `[${severity}] ${name}@${version} ${advisory} ${title} (${path})`;
}

// En GitHub Actions, además, aparece como anotación del check.
function notice(level, message) {
  console.log(process.env.GITHUB_ACTIONS ? `::${level}::${message}` : message);
}

try {
  const exceptions = parseExceptions(read('security/audit-exceptions.json'), read);
  const result = evaluateAudit(runPnpmAudit(), exceptions);

  console.log(`Aceptados por excepción: ${result.accepted.length}`);
  result.accepted.forEach((finding) => console.log(`  ${describe(finding)}`));

  console.log(`Para evaluar, sin bloquear: ${result.informative.length}`);
  result.informative.forEach((finding) => notice('warning', describe(finding)));

  for (const { advisory, package: name, version } of result.unusedExceptions) {
    notice(
      'warning',
      `Excepción sin uso, revisar si se puede quitar: ${advisory} ${name}@${version}`,
    );
  }

  console.log(`Altos o críticos sin aceptar: ${result.blocking.length}`);
  result.blocking.forEach((finding) => notice('error', describe(finding)));

  if (result.blocking.length > 0) {
    process.exitCode = 1;
  }
} catch (error) {
  notice('error', `La auditoría no se pudo completar: ${error.message}`);
  process.exitCode = 1;
}
