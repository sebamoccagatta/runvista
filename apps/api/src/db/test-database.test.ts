import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  assertMarkedTestDatabase,
  needsTestDatabaseMarker,
  resolveTestDatabaseUrl,
  TEST_DATABASE_MARKER,
  UnsafeTestDatabaseError,
} from './test-database.js';

const SAFE_URL = 'postgresql://tester:s3cret@127.0.0.1:55432/runvista_test';

describe('resolveTestDatabaseUrl', () => {
  it.each([
    SAFE_URL,
    'postgres://tester:s3cret@localhost:5432/runvista_test',
    'postgresql://tester:s3cret@[::1]:5432/runvista_test_ci_2',
  ])('accepts an explicit disposable database: %s', (url) => {
    expect(resolveTestDatabaseUrl({ TEST_DATABASE_URL: url })).toBe(url);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['blank', '   '],
    ['not a URL', 'runvista_test'],
    ['another protocol', 'mysql://tester:s3cret@127.0.0.1:55432/runvista_test'],
    ['surrounding spaces', ` ${SAFE_URL}`],
    ['a remote host', 'postgresql://tester:s3cret@db.example.com:5432/runvista_test'],
    ['a Neon host', 'postgresql://tester:s3cret@ep-x-pooler.example.neon.tech:5432/runvista_test'],
    ['a private network host', 'postgresql://tester:s3cret@10.0.0.5:5432/runvista_test'],
    ['a lookalike host', 'postgresql://tester:s3cret@localhost.example.com:5432/runvista_test'],
    ['a host hidden behind the user', 'postgresql://127.0.0.1:1@db.example.com:5432/runvista_test'],
    ['several hosts', 'postgresql://tester:s3cret@127.0.0.1:1,db.example.com:2/runvista_test'],
    ['no host', 'postgresql:///runvista_test'],
    ['a host parameter', `${SAFE_URL}?host=db.example.com`],
    ['a port parameter', `${SAFE_URL}?port=6543`],
    ['an empty query', `${SAFE_URL}?`],
    ['a fragment', `${SAFE_URL}#x`],
    ['no port', 'postgresql://tester:s3cret@127.0.0.1/runvista_test'],
    ['no user', 'postgresql://127.0.0.1:55432/runvista_test'],
    ['no password', 'postgresql://tester@127.0.0.1:55432/runvista_test'],
    ['no database', 'postgresql://tester:s3cret@127.0.0.1:55432/'],
    ['the development database', 'postgresql://tester:s3cret@127.0.0.1:5434/runvista_adm'],
    ['the production name', 'postgresql://tester:s3cret@127.0.0.1:5432/runvista'],
    ['a name that only contains test', 'postgresql://tester:s3cret@127.0.0.1:5432/prod_test'],
    ['an encoded name', 'postgresql://tester:s3cret@127.0.0.1:5432/runvista%5Ftest'],
    ['a nested path', 'postgresql://tester:s3cret@127.0.0.1:5432/runvista_test/other'],
  ])('rejects %s', (_case, url) => {
    expect(() => resolveTestDatabaseUrl({ TEST_DATABASE_URL: url })).toThrow(
      UnsafeTestDatabaseError,
    );
  });

  it.each(['production', 'Production', ' production '])('rejects NODE_ENV=%j', (nodeEnv) => {
    expect(() =>
      resolveTestDatabaseUrl({ NODE_ENV: nodeEnv, TEST_DATABASE_URL: SAFE_URL }),
    ).toThrow(/production/);
  });

  it('never falls back to DATABASE_URL', () => {
    const env = { DATABASE_URL: SAFE_URL, NODE_ENV: 'test' };

    expect(() => resolveTestDatabaseUrl(env)).toThrow(/TEST_DATABASE_URL is required/);
  });

  it('does not leak the password in the error', () => {
    expect.assertions(1);

    try {
      resolveTestDatabaseUrl({ TEST_DATABASE_URL: `${SAFE_URL}?host=db.example.com` });
    } catch (error) {
      expect(String(error)).not.toContain('s3cret');
    }
  });
});

describe('server marker', () => {
  const empty = { database: 'runvista_test', comment: null, tables: 0 };
  const marked = { database: 'runvista_test', comment: TEST_DATABASE_MARKER, tables: 13 };

  it('accepts a marked database', () => {
    expect(() => assertMarkedTestDatabase(SAFE_URL, marked)).not.toThrow();
    expect(needsTestDatabaseMarker(SAFE_URL, marked)).toBe(false);
  });

  it('only lets an empty database be marked', () => {
    expect(needsTestDatabaseMarker(SAFE_URL, empty)).toBe(true);
    expect(() => assertMarkedTestDatabase(SAFE_URL, empty)).toThrow(UnsafeTestDatabaseError);
  });

  // Un túnel local hacia una base remota: la URL es correcta, pero el servidor tiene datos.
  it.each([
    ['has tables and no marker', { ...empty, tables: 13 }],
    ['has another comment', { ...empty, comment: 'main database' }],
    ['is another database', { ...marked, database: 'runvista' }],
  ])('rejects a server that %s', (_case, state) => {
    expect(() => assertMarkedTestDatabase(SAFE_URL, state)).toThrow(UnsafeTestDatabaseError);
    expect(() => needsTestDatabaseMarker(SAFE_URL, state)).toThrow(UnsafeTestDatabaseError);
  });
});

describe('database scripts', () => {
  const apiRoot = fileURLToPath(new URL('../..', import.meta.url));

  function find(directory: string, suffix: string): string[] {
    return readdirSync(join(apiRoot, directory), { recursive: true, encoding: 'utf8' })
      .filter((path) => path.endsWith(suffix))
      .map((path) => `${directory}/${path.replaceAll('\\', '/')}`);
  }

  const scripts = [
    ...find('tests', '.ts'),
    ...find('src/modules', '.integration.ts'),
    'src/db/smoke-test.ts',
  ];

  it('finds the scripts', () => {
    expect(scripts.length).toBeGreaterThanOrEqual(12);
  });

  it.each(scripts)('%s only connects through the shared guard', (script) => {
    const source = readFileSync(join(apiRoot, script), 'utf8');

    expect(source).toContain('await openTestDatabase()');
    expect(source).not.toMatch(/createPrismaClient|new PrismaClient|DATABASE_URL|dotenv/);
  });
});
