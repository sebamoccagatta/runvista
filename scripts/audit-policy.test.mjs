import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

import { describe, expect, it } from 'vitest';

import { evaluateAudit, parseAuditReport, parseExceptions } from './audit-policy.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const versioned = read('security/audit-exceptions.json');
const exceptions = parseExceptions(versioned, read);

const EFFECT = {
  github_advisory_id: 'GHSA-7589-6fvf-x4pw',
  module_name: 'effect',
  severity: 'high',
  title: 'ReDoS',
  findings: [{ version: '3.20.0', paths: ['apps__api>prisma>@prisma/config>effect'] }],
};
const MYSQL = {
  github_advisory_id: 'GHSA-f763-mv98-7rv9',
  module_name: 'mysql2',
  severity: 'high',
  title: 'SQL injection',
  findings: [{ version: '3.24.4', paths: ['apps__api>prisma>mysql2'] }],
};
const NEW_ID = 'GHSA-2222-3333-4444';

function report(...advisories) {
  const vulnerabilities = { info: 0, low: 0, moderate: 0, high: 0, critical: 0 };
  advisories.forEach(({ severity }) => (vulnerabilities[severity] += 1));

  return {
    advisories: Object.fromEntries(advisories.map((advisory, index) => [index, advisory])),
    metadata: { vulnerabilities, totalDependencies: 506 },
  };
}

function evaluate(...advisories) {
  const findings = parseAuditReport(
    JSON.stringify(report(...advisories)),
    advisories.length > 0 ? 1 : 0,
  );

  return evaluateAudit(findings, exceptions);
}

describe('audit policy', () => {
  it('accepts exactly the two documented advisories', () => {
    const result = evaluate(EFFECT, MYSQL);

    expect(result.accepted).toHaveLength(2);
    expect(result.blocking).toEqual([]);
    expect(result.unusedExceptions).toEqual([]);
  });

  it.each(['high', 'critical'])('blocks a new %s advisory', (severity) => {
    const result = evaluate(EFFECT, MYSQL, {
      ...EFFECT,
      github_advisory_id: NEW_ID,
      module_name: 'fastify',
      severity,
    });

    expect(result.blocking).toMatchObject([{ advisory: NEW_ID, severity }]);
  });

  it('blocks a new advisory of an accepted package', () => {
    expect(evaluate(EFFECT, { ...EFFECT, github_advisory_id: NEW_ID }).blocking).toMatchObject([
      { advisory: NEW_ID, package: 'effect' },
    ]);
  });

  it('blocks an accepted advisory in another version, even next to the accepted one', () => {
    const findings = [...EFFECT.findings, { version: '3.21.0', paths: ['apps__web>effect'] }];
    const result = evaluate({ ...EFFECT, findings });

    expect(result.accepted).toMatchObject([{ version: '3.20.0' }]);
    expect(result.blocking).toMatchObject([{ version: '3.21.0' }]);
  });

  it('blocks an accepted advisory whose severity went up', () => {
    expect(evaluate({ ...MYSQL, severity: 'critical' }).blocking).toHaveLength(1);
  });

  it.each(['info', 'low', 'moderate'])('reports a %s advisory without blocking', (severity) => {
    const result = evaluate({ ...EFFECT, github_advisory_id: NEW_ID, severity });

    expect(result.informative).toHaveLength(1);
    expect(result.blocking).toEqual([]);
  });

  it('reports the exceptions that are no longer needed', () => {
    expect(evaluate(EFFECT).unusedExceptions).toMatchObject([{ package: 'mysql2' }]);
  });
});

describe('audit failures', () => {
  const clean = report();

  it('accepts a clean report', () => {
    expect(parseAuditReport(JSON.stringify(clean), 0)).toEqual([]);
  });

  it.each([
    ['a network error', { error: { code: 'ECONNREFUSED', message: 'failed' } }, 1],
    ['a service error with exit code 0', { error: { code: 'ERR_PNPM_AUDIT_BAD_RESPONSE' } }, 0],
    ['an empty object', {}, 0],
    ['a list', [], 0],
    ['no metadata', { advisories: {} }, 0],
    ['no analyzed dependencies', { ...clean, metadata: { vulnerabilities: {} } }, 0],
    ['an unexpected exit code', clean, 1],
    ['a hidden advisory', { ...report(EFFECT), advisories: {} }, 1],
    [
      'one of two advisories hidden by pnpm',
      { ...report(EFFECT, MYSQL), advisories: { 0: MYSQL } },
      1,
    ],
    ['an advisory missing from the summary', { ...report(EFFECT), metadata: clean.metadata }, 1],
    ['an unknown severity', report({ ...EFFECT, severity: 'urgent' }), 1],
    ['an advisory without id', report({ ...EFFECT, github_advisory_id: undefined }), 1],
    ['an advisory without versions', report({ ...EFFECT, findings: [] }), 1],
  ])('rejects %s', (_case, value, exitCode) => {
    expect(() => parseAuditReport(JSON.stringify(value), exitCode)).toThrow();
  });

  it.each(['', '<html>502 Bad Gateway</html>', '{"advisories":'])('rejects output %j', (stdout) => {
    expect(() => parseAuditReport(stdout, 1)).toThrow(/valid JSON/);
  });
});

describe('exceptions file', () => {
  const [valid] = JSON.parse(versioned);

  it.each([
    ['a CVE instead of a GHSA', { advisory: 'CVE-2026-121707' }],
    ['a wildcard advisory', { advisory: '*' }],
    ['no package', { package: '' }],
    ['a version range', { version: '^3.20.0' }],
    ['a wildcard version', { version: '*' }],
    ['no severity', { severity: undefined }],
    ['no reason', { reason: ' ' }],
    ['no reevaluation conditions', { reevaluateWhen: [] }],
    ['a reference that does not mention it', { reference: 'package.json' }],
  ])('rejects %s', (_case, change) => {
    const text = JSON.stringify([{ ...valid, ...change }]);

    expect(() => parseExceptions(text, read)).toThrow(/exception/);
  });

  it('rejects duplicates', () => {
    expect(() => parseExceptions(JSON.stringify([valid, valid]), read)).toThrow(/duplicated/);
  });
});
