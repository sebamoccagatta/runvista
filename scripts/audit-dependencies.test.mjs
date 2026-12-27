import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { fileURLToPath, URL } from 'node:url';
import { createGunzip } from 'node:zlib';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ADVISORY = 'GHSA-2222-3333-4444';
const TIMEOUT = 60_000;

const LOCKFILE = `lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      solo-prod:
        specifier: 1.0.0
        version: 1.0.0
    devDependencies:
      solo-dev:
        specifier: 1.0.0
        version: 1.0.0

packages:

  solo-dev@1.0.0:
    resolution: {integrity: sha512-AAAA}

  solo-prod@1.0.0:
    resolution: {integrity: sha512-AAAA}

snapshots:

  solo-dev@1.0.0: {}

  solo-prod@1.0.0: {}
`;

let directory;
let server;
let registry;

// Como el servicio real, solo informa avisos de las dependencias que recibe.
function auditResponse(request) {
  const includesDev = request.includes('"solo-dev"');
  const advisory = {
    github_advisory_id: ADVISORY,
    module_name: 'solo-dev',
    severity: 'high',
    title: 'Aviso de prueba',
    findings: [{ version: '1.0.0', paths: ['.>solo-dev'] }],
  };

  return {
    actions: [],
    advisories: includesDev ? { 1: advisory } : {},
    muted: [],
    metadata: {
      vulnerabilities: { info: 0, low: 0, moderate: 0, high: includesDev ? 1 : 0, critical: 0 },
      dependencies: 1,
      devDependencies: includesDev ? 1 : 0,
      optionalDependencies: 0,
      totalDependencies: includesDev ? 2 : 1,
    },
  };
}

function createProject(name, { workspace = '', npmrc = '' }) {
  const project = join(directory, name);
  const write = (path, content) => writeFileSync(join(project, path), content);

  mkdirSync(join(project, 'scripts'), { recursive: true });
  mkdirSync(join(project, 'security'));

  for (const script of ['audit-dependencies.mjs', 'audit-policy.mjs']) {
    cpSync(fileURLToPath(new URL(script, import.meta.url)), join(project, 'scripts', script));
  }

  write('security/audit-exceptions.json', '[]');
  write('pnpm-lock.yaml', LOCKFILE);
  write('pnpm-workspace.yaml', `packages:\n  - '.'\n${workspace}\n`);
  write('.npmrc', `${npmrc}\n`);
  write(
    'package.json',
    JSON.stringify({
      name: 'audit-fixture',
      version: '1.0.0',
      private: true,
      scripts: { 'audit:deps': 'node scripts/audit-dependencies.mjs' },
      dependencies: { 'solo-prod': '1.0.0' },
      devDependencies: { 'solo-dev': '1.0.0' },
    }),
  );

  return project;
}

async function runAudit(project) {
  // `pnpm test` exporta su propia configuración, y en Windows Vitest la pasa a mayúsculas: sin
  // este filtro, su registro le gana al de la prueba.
  const inherited = Object.entries(process.env).filter(([key]) => !/^p?npm_config_/i.test(key));

  // En Windows pnpm es un .cmd y necesita un shell; el comando es fijo.
  const child = spawn('pnpm run audit:deps', {
    cwd: project,
    shell: true,
    env: { ...Object.fromEntries(inherited), npm_config_registry: registry },
  });
  const exit = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    text(child.stdout),
    text(child.stderr),
    exit,
  ]);

  return { exitCode, output: stdout + stderr };
}

beforeAll(async () => {
  directory = mkdtempSync(join(tmpdir(), 'runvista-audit-'));
  server = createServer(async (request, response) => {
    const compressed = request.headers['content-encoding'] === 'gzip';
    const body = await text(compressed ? request.pipe(createGunzip()) : request);

    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(auditResponse(body)));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  registry = `http://127.0.0.1:${server.address().port}/`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(directory, { recursive: true, force: true });
});

describe('pnpm audit:deps', () => {
  it.each([
    ['default', 'the default configuration', {}],
    ['workspace', 'production: true in pnpm-workspace.yaml', { workspace: 'production: true' }],
    ['production', 'production=true in .npmrc', { npmrc: 'production=true' }],
    ['only', 'only=prod in .npmrc', { npmrc: 'only=prod' }],
  ])(
    'blocks a high development advisory (%s: %s)',
    async (name, _description, configuration) => {
      const { exitCode, output } = await runAudit(createProject(name, configuration));

      expect(output).toContain(`[high] solo-dev@1.0.0 ${ADVISORY}`);
      expect(output).toContain('Altos o críticos sin aceptar: 1');
      expect(exitCode).toBe(1);
    },
    TIMEOUT,
  );
});
