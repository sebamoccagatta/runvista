// Levanta la API como proceso y recorre por HTTP la matriz de la pausa. Sirve igual para la versión
// actual y para la anterior, porque solo usa rutas y sesiones, sin importar servicios.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DatabaseClient } from '../src/db/prisma.js';
import { resolveTestDatabaseUrl } from '../src/db/test-database.js';
import { generateSession, SESSION_COOKIE_NAME } from '../src/modules/auth/auth.session.js';
import {
  generateInvitationToken,
  hashInvitationToken,
} from '../src/modules/run-collaborators/invitation-token.js';
import { createDefaultOverlayLayout } from '../src/modules/run-overlays/run-overlay.schemas.js';

import { openAs } from './separated-roles.js';

const apiRoot = fileURLToPath(new URL('..', import.meta.url));
const ORIGIN = 'http://localhost:5173';

/**
 * Entorno de un proceso de prueba, sin `.env`: nunca debe completar lo que falte con la configuración
 * local. Otro proceso no pasa por `openTestDatabase`, así que la marca se comprueba antes.
 */
async function isolatedEnv(
  databaseUrl: string,
  extra: Record<string, string> = {},
): Promise<NodeJS.ProcessEnv> {
  await (await openAs(databaseUrl)).$disconnect();

  const env = { ...process.env };

  delete env.RUN_WRITES_PAUSED;

  return {
    ...env,
    NODE_ENV: 'development',
    DOTENV_CONFIG_PATH: join(apiRoot, 'tests', 'no-env-file'),
    DATABASE_URL: databaseUrl,
    HOST: '127.0.0.1',
    FRONTEND_ORIGIN: ORIGIN,
    TRUST_PROXY: '1',
    TWITCH_CLIENT_ID: 'test',
    TWITCH_CLIENT_SECRET: 'test',
    TWITCH_REDIRECT_URI: 'http://localhost:3211/api/auth/twitch/callback',
    ...extra,
  };
}

async function freePort(): Promise<number> {
  const server = createServer();

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  const { port } = server.address() as AddressInfo;

  await new Promise((resolve) => server.close(resolve));

  return port;
}

export interface ApiServer {
  url: string;
  output: () => string;
  /** Corta el proceso de golpe: lo que vivía en memoria se pierde. */
  stop: () => Promise<void>;
}

/** Sin `databaseUrl` usa la base de pruebas del entorno. */
export async function startApi({
  databaseUrl = resolveTestDatabaseUrl(process.env),
  root = apiRoot,
  env = {},
}: { databaseUrl?: string; root?: string; env?: Record<string, string> } = {}): Promise<ApiServer> {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  let output = '';

  const processEnv = await isolatedEnv(databaseUrl, { PORT: String(port), ...env });
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
    cwd: root,
    env: processEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));

  child.stdout.on('data', (chunk) => (output += String(chunk)));
  child.stderr.on('data', (chunk) => (output += String(chunk)));

  const stop = async () => {
    child.kill('SIGKILL');
    await exited;
  };

  const deadline = Date.now() + 30_000;

  for (;;) {
    const ready = await fetch(`${url}/api/health`).then(
      (response) => response.ok,
      () => false,
    );

    if (ready) {
      return { url, output: () => output, stop };
    }

    if (child.exitCode !== null || Date.now() > deadline) {
      await stop();
      throw new Error(`The API did not start:\n${output}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** Inicia sesión con los servicios de esa versión: Twitch es lo único que no se puede llamar. */
export async function logIn({
  databaseUrl = resolveTestDatabaseUrl(process.env),
  root = apiRoot,
}: { databaseUrl?: string; root?: string } = {}): Promise<void> {
  const twitchId = `login-${randomUUID()}`;
  const program = `
    import { createPrismaClient } from './src/db/prisma.ts';
    import { AuthUserService } from './src/modules/auth/auth.user-service.ts';
    import { AuthSessionService } from './src/modules/auth/auth.session-service.ts';

    const prisma = createPrismaClient(process.env.DATABASE_URL);
    const users = new AuthUserService(prisma);
    const sessions = new AuthSessionService(prisma);

    for (const displayName of ['Nueva', 'Renombrada']) {
      const user = await users.findOrCreateFromTwitch({ id: '${twitchId}', displayName });
      const session = await sessions.resolveUser(await sessions.create(user.id));

      if (session?.displayName !== displayName) throw new Error('The session was not created');
    }

    await prisma.$disconnect();
  `;
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '--eval', program],
    { cwd: root, env: await isolatedEnv(databaseUrl), encoding: 'utf8', timeout: 60_000 },
  );

  assert.equal(result.status, 0, `Login failed:\n${result.stderr}`);
}

/** Ejecuta la reconciliación como lo haría una persona: en otro proceso y con la API en pausa. */
export async function runReconciliation(databaseUrl: string) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'src/reconcile-teams.ts'],
    {
      cwd: apiRoot,
      env: await isolatedEnv(databaseUrl, { RUN_WRITES_PAUSED: 'true' }),
      encoding: 'utf8',
      timeout: 60_000,
    },
  );

  return { status, output: stdout + stderr };
}

export interface Actor {
  id: string;
  token: string;
}

export interface TestRun {
  id: string;
  pokemonId: string;
  overlayId: string;
  obsToken: string;
  cancelledInvitationId: string;
  invitationToken: string;
  collaborator: Actor;
  leaving: Actor;
}

export interface World {
  owner: Actor;
  guest: Actor;
  run: TestRun;
  finishedRun: TestRun;
}

async function createActor(prisma: DatabaseClient, displayName: string): Promise<Actor> {
  const session = generateSession();
  const user = await prisma.user.create({
    data: {
      displayName,
      sessions: { create: { tokenHash: session.tokenHash, expiresAt: session.expiresAt } },
    },
  });

  return { id: user.id, token: session.token };
}

async function createTestRun(
  prisma: DatabaseClient,
  owner: Actor,
  finishedAt: Date | null,
): Promise<TestRun> {
  const collaborator = await createActor(prisma, 'Colabora');
  const leaving = await createActor(prisma, 'Se va');
  const invitationToken = generateInvitationToken();
  const obsToken = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 86_400_000);
  const pokemonId = randomUUID();
  const member = { speciesId: 25, pokemonId: null, nickname: null, level: 5, teamSlot: 1 };

  const run = await prisma.run.create({
    data: {
      title: 'Partida',
      ownerId: owner.id,
      ...(finishedAt && { finishedAt, outcome: 'completed', status: 'COMPLETED' as const }),
      configuration: { create: { gameId: 'red', rules: { version: 1 } } },
      participants: {
        create: [
          { userId: owner.id, role: 'OWNER' },
          { userId: collaborator.id },
          { userId: leaving.id },
        ],
      },
      pokemon: { create: { ...member, id: pokemonId, status: 'TEAM' } },
      overlays: {
        create: {
          name: 'Diseño',
          layout: createDefaultOverlayLayout() as object,
          widgets: { kept: true },
          designVersion: 3,
          obsPublicId: obsToken,
        },
      },
      publishedTeam: {
        create: { team: [{ ...member, isShiny: false, pokeBall: null, heldItem: null }] },
      },
      leagueVictories: { create: { memberKey: 'champion' } },
      badges: { create: { badgeKey: 'kanto-boulder' } },
      invitations: {
        create: {
          createdById: owner.id,
          tokenHash: hashInvitationToken(invitationToken),
          expiresAt,
        },
      },
    },
    include: { overlays: true },
  });

  const cancelled = await prisma.runInvitation.create({
    data: {
      runId: run.id,
      createdById: owner.id,
      tokenHash: hashInvitationToken(generateInvitationToken()),
      expiresAt,
    },
  });
  const event = await prisma.runEvent.create({
    data: { runId: run.id, pokemonId, actorId: owner.id, type: 'DIED', data: {} },
  });

  await prisma.runEvent.create({
    data: { runId: run.id, parentId: event.id, actorId: owner.id, type: 'RULE_EXCEPTION' },
  });

  return {
    id: run.id,
    pokemonId,
    overlayId: run.overlays[0]!.id,
    obsToken,
    cancelledInvitationId: cancelled.id,
    invitationToken,
    collaborator,
    leaving,
  };
}

/** Datos sintéticos con todo lo que toca la matriz: una partida abierta y otra finalizada. */
export async function createWorld(prisma: DatabaseClient): Promise<World> {
  const owner = await createActor(prisma, 'Dueña');

  return {
    owner,
    guest: await createActor(prisma, 'Invitada'),
    run: await createTestRun(prisma, owner, null),
    finishedRun: await createTestRun(prisma, owner, new Date()),
  };
}

export interface ApiCall {
  name: string;
  actor?: Actor;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: object;
}

/** Escrituras que la pausa rechaza. Sin ella, todas funcionan en este orden. */
export function protectedWrites({ owner, guest, run }: World): ApiCall[] {
  const base = `/api/runs/${run.id}`;
  const write = (
    name: string,
    method: NonNullable<ApiCall['method']>,
    path: string,
    body?: object,
    actor = owner,
  ): ApiCall => ({ name, method, path, actor, ...(body && { body }) });

  return [
    write('crear una partida', 'POST', '/api/runs', { title: 'Otra' }),
    write('editar la partida', 'PATCH', base, { title: 'Editada' }),
    write('guardar la configuración', 'PUT', `${base}/configuration`, {
      gameId: 'red',
      challengeType: 'NUZLOCKE',
      levelCapIncrease: 10,
    }),
    write('marcar una medalla', 'PUT', `${base}/badges/kanto-cascade`, { obtained: true }),
    write('desmarcar una medalla', 'PUT', `${base}/badges/kanto-boulder`, { obtained: false }),
    write('registrar un Pokémon', 'POST', `${base}/pokemon`, { speciesId: 1 }),
    write('editar un Pokémon', 'PATCH', `${base}/pokemon/${run.pokemonId}`, { level: 9 }),
    write('mover un Pokémon', 'PATCH', `${base}/pokemon/${run.pokemonId}/move`, {
      status: 'FAINTED',
    }),
    write('publicar el equipo', 'POST', `${base}/pokemon/publish`),
    write('crear un diseño', 'POST', `${base}/overlays`, {
      name: 'Nuevo',
      layout: createDefaultOverlayLayout(),
    }),
    write('editar un diseño', 'PATCH', `${base}/overlays/${run.overlayId}`, { name: 'Otro' }),
    write('crear una invitación', 'POST', `${base}/invitations`),
    write(
      'aceptar una invitación',
      'POST',
      `/api/invitations/${run.invitationToken}/accept`,
      {},
      guest,
    ),
    write('eliminar un diseño', 'DELETE', `${base}/overlays/${run.overlayId}`),
  ];
}

export function reads({ owner, run }: World): ApiCall[] {
  const base = `/api/runs/${run.id}`;
  const paths = {
    'sesión actual': '/api/auth/me',
    'listar partidas': '/api/runs',
    'ver una partida': base,
    'ver la configuración': `${base}/configuration`,
    'ver las medallas': `${base}/badges`,
    'ver los Pokémon': `${base}/pokemon`,
    'ver la publicación': `${base}/pokemon/publication`,
    'ver los diseños': `${base}/overlays`,
    'ver el enlace de OBS': `${base}/overlays/${run.overlayId}/obs-access`,
    'ver los colaboradores': `${base}/collaborators`,
    'ver una invitación': `/api/invitations/${run.invitationToken}`,
    'overlay público': `/api/obs/overlays/${run.obsToken}`,
  };

  return Object.entries(paths).map(([name, path]) => ({ name, path, actor: owner }));
}

/** Lo que quita acceso o elimina, en un orden en que cada paso todavía es posible. */
export function securityOperations({ owner }: World, run: TestRun): ApiCall[] {
  const base = `/api/runs/${run.id}`;
  const access = `${base}/overlays/${run.overlayId}/obs-access`;
  const { collaborator, leaving } = run;

  return [
    { name: 'renovar el enlace de OBS', method: 'POST', path: access, actor: owner },
    { name: 'revocar el enlace de OBS', method: 'DELETE', path: access, actor: owner },
    {
      name: 'cancelar una invitación',
      method: 'DELETE',
      path: `${base}/invitations/${run.cancelledInvitationId}`,
      actor: owner,
    },
    {
      name: 'quitar a un colaborador',
      method: 'DELETE',
      path: `${base}/collaborators/${collaborator.id}`,
      actor: owner,
    },
    { name: 'salir de la partida', method: 'POST', path: `${base}/leave`, actor: leaving },
    { name: 'cerrar sesión', method: 'POST', path: '/api/auth/logout', actor: leaving },
    { name: 'eliminar la partida', method: 'DELETE', path: base, actor: owner },
  ];
}

let address = 0;

function headers(actor?: Actor): Record<string, string> {
  address += 1;

  return {
    origin: ORIGIN,
    // Cada llamada sale de otra IP: acá no se prueba el límite de solicitudes.
    'x-forwarded-for': `10.0.${address >> 8}.${address & 255}`,
    ...(actor && { cookie: `${SESSION_COOKIE_NAME}=${actor.token}` }),
  };
}

export async function send(api: ApiServer, { actor, method = 'GET', path, body }: ApiCall) {
  const response = await fetch(`${api.url}${path}`, {
    method,
    headers: { ...headers(actor), ...(body && { 'content-type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  const text = await response.text();

  return {
    status: response.status,
    headers: response.headers,
    text,
    json: (() => {
      try {
        return JSON.parse(text) as Record<string, unknown>;
      } catch {
        return {};
      }
    })(),
  };
}

export async function expectSuccess(api: ApiServer, calls: ApiCall[]): Promise<void> {
  for (const call of calls) {
    const response = await send(api, call);

    assert(
      response.status >= 200 && response.status < 300,
      `${call.name}: ${response.status} ${response.text}\n${api.output().slice(-2_000)}`,
    );
  }
}

/** Canal en vivo abierto: `events` son los avisos recibidos hasta el momento. */
export async function openStream(api: ApiServer, path: string, actor?: Actor) {
  const controller = new AbortController();
  const response = await fetch(`${api.url}${path}`, {
    headers: headers(actor),
    signal: controller.signal,
  });

  assert.equal(response.status, 200, `${path}: ${response.status}`);

  let received = '';
  const finished = (async () => {
    try {
      for await (const chunk of response.body!) {
        received += Buffer.from(chunk as Uint8Array).toString('utf8');
      }
    } catch {
      // Se cortó desde este lado.
    }
  })();

  const events = () => [...received.matchAll(/^event: (.+)$/gm)].map((match) => match[1]!);

  await waitUntil(() => events().includes('connected'), 'the stream to connect');

  return {
    events,
    close: async () => {
      controller.abort();
      await finished;
    },
  };
}

export async function waitUntil(
  condition: () => boolean | Promise<boolean>,
  what: string,
  timeoutMs = 10_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (!(await condition())) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/**
 * La pausa en la base vista desde una API que no la conoce: lo protegido falla sin dejar cambios ni
 * avisos, y lectura, login, OBS y seguridad siguen. Al terminar elimina la partida finalizada.
 */
export async function checkPausedDatabase(
  api: ApiServer,
  world: World,
  { prisma, databaseUrl, root }: { prisma: DatabaseClient; databaseUrl: string; root?: string },
): Promise<void> {
  const { owner, run, finishedRun } = world;
  const members = await openStream(api, `/api/runs/${run.id}/events`, owner);
  const obs = await openStream(api, `/api/obs/overlays/${run.obsToken}/events`);
  const before = await readDomain(prisma);
  const writes = protectedWrites(world);

  for (const call of writes) {
    const response = await send(api, call);

    // La persona ve un error genérico, sin detalles de la base.
    assert.equal(response.status, 500, `${call.name}: ${response.status} ${response.text}`);
    assert.doesNotMatch(response.text, /permission|42501/);
  }

  assert.deepEqual(await readDomain(prisma), before);
  assert.deepEqual([members.events(), obs.events()], [['connected'], ['connected']]);
  assert((api.output().match(/permission denied for table/g) ?? []).length >= writes.length);

  await expectSuccess(api, reads(world));
  await logIn({ databaseUrl, ...(root && { root }) });
  await expectSuccess(api, securityOperations(world, finishedRun));

  for (const [table, rows] of Object.entries(await readDomain(prisma))) {
    // Se fue la partida finalizada entera, y nada de la otra.
    assert.deepEqual(
      rows,
      before[table]!.filter((row) => !row.includes(finishedRun.id)),
      table,
    );
  }

  await Promise.all([members.close(), obs.close()]);
}

const DOMAIN_TABLES = [
  'Run',
  'RunConfiguration',
  'RunPokemon',
  'RunBadge',
  'RunLeagueVictory',
  'RunEvent',
  'RunInvitation',
  'RunParticipant',
  'RunOverlay',
  'RunPublishedTeam',
];

/** Todas las filas del dominio, para comprobar que un rechazo no dejó ningún cambio. */
export async function readDomain(prisma: DatabaseClient): Promise<Record<string, string[]>> {
  const domain: Record<string, string[]> = {};

  for (const table of DOMAIN_TABLES) {
    const rows = await prisma.$queryRawUnsafe<{ row: string }[]>(
      `SELECT to_jsonb(t)::text AS "row" FROM "${table}" t ORDER BY 1`,
    );

    domain[table] = rows.map(({ row }) => row);
  }

  return domain;
}
