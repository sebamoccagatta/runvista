// E-5, segunda parte: permisos normales, protección del historial y pausa en la base, con los
// scripts de `infra/postgres` y los roles separados. Usa su propia base y sus propios roles.
import assert from 'node:assert/strict';

import {
  checkPausedDatabase,
  createWorld,
  expectSuccess,
  protectedWrites,
  readDomain,
  runReconciliation,
  send,
  startApi,
  waitUntil,
  type World,
} from '../scripts/api-harness.js';
import { withSeparatedRoles, type SeparatedRoles } from '../scripts/separated-roles.js';
import { openTestDatabase } from '../src/db/open-test-database.js';
import type { DatabaseClient } from '../src/db/prisma.js';
import { AuthUserService } from '../src/modules/auth/auth.user-service.js';
import { RunCollaboratorService } from '../src/modules/run-collaborators/run-collaborator.service.js';
import { RunOverlayService } from '../src/modules/run-overlays/run-overlay.service.js';
import { createTeamAutoPublisher } from '../src/modules/run-pokemon/team-auto-publisher.js';
import { reconcilePublishedTeams } from '../src/modules/run-pokemon/team-reconciliation.js';
import { TeamSynchronizer } from '../src/modules/run-pokemon/team-synchronizer.js';
import { writeToRun } from '../src/modules/runs/run-write.js';
import { RunService } from '../src/modules/runs/run.service.js';

// PostgreSQL rechaza fijar el valor de una IDENTITY antes de mirar los permisos.
const DENIED = /permission denied|must be owner|can only be updated to DEFAULT/;

async function denied(prisma: DatabaseClient, sql: string): Promise<void> {
  await assert.rejects(prisma.$executeRawUnsafe(sql), DENIED, sql);
}

/** Todos los permisos otorgados: dos estados iguales tienen que dar lo mismo. */
async function readGrants({ owner }: SeparatedRoles): Promise<string[]> {
  const rows = await owner.$queryRaw<{ item: string }[]>`
    SELECT concat_ws(' ', c.oid::regclass, a.attname, g.grantee::regrole, g.privilege_type,
      g.is_grantable) AS "item"
    FROM pg_class c
    LEFT JOIN pg_attribute a ON a.attrelid = c.oid AND a.attacl IS NOT NULL
    CROSS JOIN LATERAL (
      SELECT * FROM aclexplode(c.relacl) UNION SELECT * FROM aclexplode(a.attacl)
    ) g
    WHERE c.relnamespace = 'public'::regnamespace
    UNION
    SELECT concat_ws(' ', 'default', d.defaclrole::regrole, d.defaclobjtype, g.grantee::regrole,
      g.privilege_type)
    FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) g
    ORDER BY 1
  `;

  return rows.map(({ item }) => item);
}

/** Candado consultivo con el que una prueba detiene al drenaje en un punto exacto. */
const GATE = 4711;

/** Una transacción abierta hasta que se la suelte, después de ejecutar `first`. */
async function openTransaction(prisma: DatabaseClient, first: string) {
  let release!: (next?: string) => void;
  let started!: () => void;
  const released = new Promise<string | undefined>((resolve) => (release = resolve));
  const ready = new Promise<void>((resolve) => (started = resolve));

  const finished = prisma
    .$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(first);
        started();

        const next = await released;

        if (next) {
          await tx.$executeRawUnsafe(next);
        }
      },
      { timeout: 60_000 },
    )
    .then(
      () => null,
      (error: unknown) => error as Error,
    );

  await Promise.race([ready, finished]);

  return {
    /** Ejecuta `next`, si hay, y confirma. Devuelve el error, o `null` si se guardó. */
    finish: (next?: string) => {
      release(next);
      return finished;
    },
  };
}

/** Ninguna sentencia del rol de la API elige el orden, edita un hecho o lo borra. */
async function checkHistoryIsProtected(api: DatabaseClient, runId: string, eventId: string) {
  const insert = (column: string, value: string) =>
    `INSERT INTO "RunEvent" ("id", "runId", "type", "${column}")
     OVERRIDING SYSTEM VALUE VALUES (gen_random_uuid(), '${runId}', 'DIED', ${value})`;

  for (const sql of [
    insert('sequence', '1'),
    insert('voidedAt', 'now()'),
    `UPDATE "RunEvent" SET "sequence" = 1`,
    `UPDATE "RunEvent" SET "sequence" = DEFAULT`,
    ...['id', 'runId', 'type', 'occurredAt', 'actorId', 'pokemonId', 'parentId', 'data'].map(
      (column) => `UPDATE "RunEvent" SET "${column}" = "${column}"`,
    ),
    `DELETE FROM "RunEvent" WHERE "id" = '${eventId}'`,
    `TRUNCATE "RunEvent"`,
    `SELECT nextval('"RunEvent_sequence_seq"')`,
    `SELECT setval('"RunEvent_sequence_seq"', 1)`,
    `ALTER TABLE "RunEvent" ALTER COLUMN "sequence" RESTART WITH 1`,
  ]) {
    await denied(api, sql);
  }
}

async function checkNormalPermissions(roles: SeparatedRoles, { run, owner: actor }: World) {
  const { api, owner, operate } = roles;
  const { id: eventId, sequence } = await owner.runEvent.findFirstOrThrow({
    where: { runId: run.id, type: 'DIED' },
  });

  // El problema: con los permisos que hoy recibe toda tabla nueva, el historial se puede reescribir.
  await assert.rejects(operate('verify-normal'), /unexpected UPDATE on RunEvent/);
  await api.$executeRaw`UPDATE "RunEvent" SET "sequence" = DEFAULT WHERE "id" = ${eventId}::uuid`;

  const moved = await owner.runEvent.findUniqueOrThrow({ where: { id: eventId } });
  assert(moved.sequence > sequence);
  console.log('✓ IDENTITY alone lets the API role move an event with SET sequence = DEFAULT');

  await operate('restore-writes');
  const normal = await readGrants(roles);

  await operate(['restore-writes', 'verify-normal']);
  assert.deepEqual(await readGrants(roles), normal);

  await checkHistoryIsProtected(api, run.id, eventId);

  // Lo que sí hace la aplicación, con su propio código.
  const write = { actorId: actor.id, runId: run.id, action: 'managePokemon' as const };
  const recorded = await writeToRun(api, write, async (_tx, { history }) => {
    const { id } = await history.record({
      type: 'BADGE_OBTAINED',
      data: { key: 'boulder' },
    } as Parameters<typeof history.record>[0]);

    assert.equal(await history.void(id), true);

    return id;
  });
  const voided = await owner.runEvent.findUniqueOrThrow({ where: { id: recorded! } });

  assert.equal(voided.voidedById, actor.id);
  console.log('✓ The API role can only add events and void them');

  // Los efectos de las claves foráneas los ejecuta el dueño de la tabla.
  const discarded = await api.run.create({ data: { title: 'Cascada', ownerId: actor.id } });
  const pokemon = await api.runPokemon.create({ data: { runId: discarded.id, speciesId: 1 } });
  const kept = await api.runEvent.create({
    data: { runId: discarded.id, pokemonId: pokemon.id, type: 'REGISTERED' },
  });

  await api.runPokemon.delete({ where: { id: pokemon.id } });
  assert.equal((await api.runEvent.findUniqueOrThrow({ where: { id: kept.id } })).pokemonId, null);
  await api.run.delete({ where: { id: discarded.id } });
  assert.equal(await api.runEvent.count({ where: { runId: discarded.id } }), 0);
  console.log('✓ Deleting a run still removes its history, without permission to delete events');

  return normal;
}

/**
 * Lo mismo en funcionamiento normal, sin pausa ni restauración de por medio: es la comprobación
 * obligatoria después de una migración. El historial es lo que no puede quedar abierto.
 */
async function checkVerification(roles: SeparatedRoles) {
  const { admin, owner, apiRole, ownerRole, operate } = roles;
  const group = `${apiRole}_group`;
  const cases: [setup: string, undo: string, error: RegExp][] = [
    [
      `GRANT pg_write_all_data TO "${apiRole}" WITH INHERIT FALSE, SET TRUE`,
      `REVOKE pg_write_all_data FROM "${apiRole}"`,
      /unexpected DELETE on RunEvent through pg_write_all_data/,
    ],
    [
      `GRANT "${ownerRole}" TO "${apiRole}"`,
      `REVOKE "${ownerRole}" FROM "${apiRole}"`,
      new RegExp(`unexpected UPDATE on RunEvent through ${ownerRole}`),
    ],
    [
      `GRANT "${group}" TO "${apiRole}" WITH INHERIT FALSE, SET TRUE`,
      `REVOKE "${group}" FROM "${apiRole}"`,
      new RegExp(`unexpected UPDATE \\(sequence, data\\) on RunEvent through ${group}`),
    ],
    [
      `GRANT DELETE ON "RunEvent" TO PUBLIC`,
      `REVOKE DELETE ON "RunEvent" FROM PUBLIC`,
      /unexpected DELETE on RunEvent/,
    ],
    // Como queda una tabla recién creada por una migración, con los permisos por defecto.
    [
      `CREATE TABLE "RunFuture" ("id" int)`,
      `DROP TABLE "RunFuture"`,
      /"RunFuture" is not classified/,
    ],
    [
      `GRANT TRUNCATE ON "RunBadge" TO "${apiRole}"`,
      `REVOKE TRUNCATE ON "RunBadge" FROM "${apiRole}"`,
      /unexpected TRUNCATE on RunBadge/,
    ],
  ];

  await admin.$executeRawUnsafe(`CREATE ROLE "${group}"`);
  await admin.$executeRawUnsafe(`GRANT UPDATE ("sequence", "data") ON "RunEvent" TO "${group}"`);

  try {
    for (const [setup, undo, error] of cases) {
      const client = setup.startsWith('CREATE') ? owner : admin;

      await client.$executeRawUnsafe(setup);
      const before = await readGrants(roles);
      await assert.rejects(operate('verify-normal'), error, setup);
      assert.deepEqual(await readGrants(roles), before, setup);
      await client.$executeRawUnsafe(undo);
    }
  } finally {
    await admin.$executeRawUnsafe(`DROP OWNED BY "${group}"`);
    await admin.$executeRawUnsafe(`DROP ROLE "${group}"`);
  }

  await operate('verify-normal');
  console.log(
    `✓ On its own, the normal check detects ${cases.length} excesses and changes nothing`,
  );
}

/** Casos inseguros armados a propósito en la base descartable: la pausa tiene que rechazarlos. */
async function checkUnsafeRoles(roles: SeparatedRoles) {
  const { admin, owner, api, apiRole, ownerRole, operate } = roles;
  const group = `${apiRole}_group`;
  const cases: { name: string; setup: string[]; undo: string[]; error: RegExp }[] = [
    {
      name: 'pg_write_all_data heredado',
      setup: [`GRANT pg_write_all_data TO "${apiRole}" WITH INHERIT TRUE`],
      undo: [`REVOKE pg_write_all_data FROM "${apiRole}"`],
      error: /unexpected INSERT on RunBadge through pg_write_all_data/,
    },
    {
      name: 'un rol que se puede asumir sin heredarlo',
      setup: [
        `CREATE ROLE "${group}"`,
        `GRANT UPDATE ("title") ON "Run" TO "${group}"`,
        `GRANT "${group}" TO "${apiRole}" WITH INHERIT FALSE, SET TRUE`,
      ],
      undo: [`DROP OWNED BY "${group}"`, `DROP ROLE "${group}"`],
      error: new RegExp(`unexpected UPDATE \\(title\\) on Run through ${group}`),
    },
    {
      name: 'el dueño del esquema',
      setup: [`GRANT "${ownerRole}" TO "${apiRole}"`],
      undo: [`REVOKE "${ownerRole}" FROM "${apiRole}"`],
      error: new RegExp(`through ${ownerRole}`),
    },
    {
      name: 'PUBLIC sobre una tabla',
      setup: [`GRANT INSERT ON "RunParticipant" TO PUBLIC`],
      undo: [`REVOKE INSERT ON "RunParticipant" FROM PUBLIC`],
      error: /unexpected INSERT on RunParticipant/,
    },
    {
      name: 'PUBLIC sobre una columna',
      setup: [`GRANT UPDATE ("layout") ON "RunOverlay" TO PUBLIC`],
      undo: [`REVOKE UPDATE ("layout") ON "RunOverlay" FROM PUBLIC`],
      error: /unexpected UPDATE \(layout\) on RunOverlay/,
    },
    {
      name: 'PUBLIC sobre la secuencia',
      setup: [`GRANT UPDATE ON SEQUENCE "RunEvent_sequence_seq" TO PUBLIC`],
      undo: [`REVOKE UPDATE ON SEQUENCE "RunEvent_sequence_seq" FROM PUBLIC`],
      error: /unexpected access to sequence/,
    },
    {
      name: 'una tabla propia',
      setup: [`ALTER TABLE "RunBadge" OWNER TO "${apiRole}"`],
      undo: [`ALTER TABLE "RunBadge" OWNER TO "${ownerRole}"`],
      error: /RunBadge is missing or not owned|must be owner|permission denied/,
    },
    {
      name: 'superusuario',
      setup: [`ALTER ROLE "${apiRole}" SUPERUSER`],
      undo: [`ALTER ROLE "${apiRole}" NOSUPERUSER`],
      error: /the API role is a superuser/,
    },
    {
      name: 'permisos por defecto de otro rol',
      setup: [`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT INSERT ON TABLES TO "${apiRole}"`],
      undo: [`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE INSERT ON TABLES FROM "${apiRole}"`],
      error: /new tables created by .* would grant INSERT/,
    },
    {
      name: 'una función con permisos del dueño',
      setup: [
        `CREATE FUNCTION public.escape() RETURNS void LANGUAGE sql SECURITY DEFINER
         AS 'DELETE FROM public."RunEvent"'`,
      ],
      undo: [`DROP FUNCTION public.escape()`],
      error: /function escape\(\) runs with the permissions of its owner/,
    },
    {
      name: 'ejecutar programas en el servidor',
      setup: [`GRANT pg_execute_server_program TO "${apiRole}"`],
      undo: [`REVOKE pg_execute_server_program FROM "${apiRole}"`],
      error: /the API can act as pg_execute_server_program/,
    },
  ];

  for (const { name, setup, undo, error } of cases) {
    for (const sql of setup) {
      await admin.$executeRawUnsafe(sql);
    }

    // Lo que excede a Runvista se informa y no se corrige; un intento fallido no deja nada a medias.
    const before = await readGrants(roles);

    await assert.rejects(operate('pause-writes'), error, name);
    assert.deepEqual(await readGrants(roles), before, name);

    for (const sql of undo) {
      await admin.$executeRawUnsafe(sql);
    }
  }

  await assert.rejects(operate('pause-writes', { publishing: 'yes' }), /publishing must match/);
  await assert.rejects(operate('pause-writes', { api_role: 'nobody' }), /does not exist/);
  await assert.rejects(operate('confirm-pause'), /unexpected INSERT on Run /);
  console.log(`✓ ${cases.length} ways to keep writing make the pause fail, and change nothing`);

  // Una tabla creada durante la pausa.
  await operate('pause-writes');
  await owner.$executeRawUnsafe(`CREATE TABLE "RunFuture" ("id" int)`);
  await denied(api, `INSERT INTO "RunFuture" VALUES (1)`);
  await assert.rejects(operate('confirm-pause'), /"RunFuture" is not classified/);
  await owner.$executeRawUnsafe(`DROP TABLE "RunFuture"`);
  await operate('restore-writes', { previous_api: 'stopped' });
  console.log('✓ A table created during the pause is read-only, and has to be classified');
}

async function checkDrain(roles: SeparatedRoles, { run, owner: actor }: World) {
  const { admin, owner, api, apiElsewhere, apiRole, ownerRole, operate } = roles;
  const rename = (title: string) =>
    `UPDATE "Run" SET "title" = '${title}' WHERE "id" = '${run.id}'`;
  const title = async () => (await owner.run.findUniqueOrThrow({ where: { id: run.id } })).title;
  const quick = { drain_seconds: '1' };

  // Una ya terminó de escribir y solo le falta confirmar; a la otra le falta una escritura.
  const committing = await openTransaction(api, rename('Confirmada durante la pausa'));
  const writing = await openTransaction(
    api,
    `UPDATE "RunPokemon" SET "level" = 99 WHERE "runId" = '${run.id}'`,
  );
  const unrelated = await openTransaction(
    admin,
    `UPDATE "User" SET "displayName" = 'Ajena' WHERE "id" = '${actor.id}'`,
  );

  // El dueño no ve cuándo empezó una transacción ajena: con esa columna parecería que no hay.
  const [hidden] = await owner.$queryRaw<{ total: bigint; dated: bigint }[]>`
    SELECT count(*) AS "total", count("xact_start") AS "dated" FROM pg_stat_activity
    WHERE "datname" = current_database() AND "usename" <> current_user
  `;
  assert(hidden!.total >= 3n);
  assert.equal(hidden!.dated, 0n);

  // Las dos de la API están inactivas dentro de su transacción.
  const [idle] = await admin.$queryRaw<{ total: bigint }[]>`
    SELECT count(*) AS "total" FROM pg_stat_activity
    WHERE "usename" = ${apiRole} AND "datname" = current_database()
      AND "state" = 'idle in transaction'
  `;
  assert.equal(idle!.total, 2n);

  // En una sola transacción los permisos nuevos todavía no rigen para nadie más.
  await assert.rejects(
    operate(['pause-writes', 'confirm-pause'], quick, 'BEGIN'),
    /NOT PAUSED: run this outside the transaction/,
  );

  const [applied] = (await operate('pause-writes')).results;
  assert.match(applied!, /verified: paused/);
  assert.doesNotMatch(applied!, /EFFECTIVE/);
  await assert.rejects(operate('confirm-pause', quick), /NOT PAUSED: 2 earlier transactions/);

  const error = await writing.finish(`UPDATE "RunPokemon" SET "level" = 98`);
  assert.match(String(error), DENIED);
  assert.equal((await owner.runPokemon.findFirstOrThrow({ where: { runId: run.id } })).level, 5);
  await assert.rejects(operate('confirm-pause', quick), /NOT PAUSED: 1 earlier transactions/);

  // Esta es la razón de esperar: se guarda después de haber quitado los permisos.
  assert.equal(await committing.finish(), null);
  assert.equal(await title(), 'Confirmada durante la pausa');

  const confirmed = await operate('confirm-pause', quick);
  assert.match(confirmed.results[0]!, /^PAUSE EFFECTIVE \(paused\)/);
  assert.match(confirmed.results[0]!, /1 open transactions of other roles were not waited for/);
  console.log('✓ The pause is not effective while an earlier transaction can still commit');

  // La espera termina sola si la transacción cierra a tiempo.
  await operate('restore-writes', { previous_api: 'stopped' });
  const closing = await openTransaction(api, rename('Cerró a tiempo'));
  await operate('pause-writes');
  const waiting = operate('confirm-pause', { drain_seconds: '20' });
  await new Promise((resolve) => setTimeout(resolve, 500));

  // Lo que llega durante la espera ya nace sin permisos, así que tampoco la prolonga.
  const newcomer = await openTransaction(api, `SELECT 1`);
  await denied(api, rename('Llegó durante la espera'));
  assert.equal(await closing.finish(), null);
  assert.match((await waiting).results[0]!, /Drained 1 earlier/);
  assert.match(String(await newcomer.finish(rename('Llegó durante la espera'))), DENIED);

  // Cortar es una decisión explícita, exige permiso y alcanza solo al rol de la API.
  await operate('restore-writes', { previous_api: 'stopped' });
  const stuck = await openTransaction(api, rename('Nunca confirmada'));
  await operate('pause-writes');
  const elsewhere = await openTransaction(apiElsewhere, `SELECT 1`);
  await assert.rejects(operate('confirm-pause', { ...quick, terminate: 'api' }), DENIED);
  await admin.$executeRawUnsafe(`GRANT pg_signal_backend TO "${ownerRole}" WITH INHERIT TRUE`);

  const cut = await operate('confirm-pause', { ...quick, terminate: 'api' });
  assert.match(cut.results[0]!, /^PAUSE EFFECTIVE/);
  assert.match(cut.warnings.join(), /Terminating API session/);
  assert(await stuck.finish());
  assert.equal(await title(), 'Cerró a tiempo');
  assert.equal(await unrelated.finish(), null, 'An unrelated session was terminated');
  assert.equal(await elsewhere.finish(), null, 'A session of another database was terminated');
  await admin.$executeRawUnsafe(`REVOKE pg_signal_backend FROM "${ownerRole}"`);
  console.log('✓ Waiting is bounded; terminating only reaches the API role, in this database');

  await checkUncertainty(roles, rename('Sin identificar'));
}

/** Si no se puede ver o identificar una transacción, no hay pausa. */
async function checkUncertainty({ admin, api, operate }: SeparatedRoles, write: string) {
  const quick = { drain_seconds: '1' };

  for (const view of ['pg_locks', 'pg_stat_activity']) {
    await admin.$executeRawUnsafe(`REVOKE SELECT ON ${view} FROM PUBLIC`);
    await assert.rejects(operate('confirm-pause', quick), DENIED, view);
    await admin.$executeRawUnsafe(`GRANT SELECT ON ${view} TO PUBLIC`);
  }

  await operate('restore-writes', { previous_api: 'stopped' });
  const pending = await openTransaction(api, write);
  await operate('pause-writes');

  // Simulado: PostgreSQL muestra siempre el rol, así que se tapa la vista en esa sesión. Tampoco se
  // corta una sesión que no se sabe de quién es.
  for (const hidden of ['NULL::oid AS usesysid, datid', 'usesysid, NULL::oid AS datid']) {
    await assert.rejects(
      operate(
        'confirm-pause',
        { ...quick, terminate: 'api' },
        `CREATE TEMP VIEW pg_stat_activity AS SELECT pid, ${hidden} FROM pg_catalog.pg_stat_activity`,
      ),
      /NOT PAUSED/,
    );
  }

  assert.equal(await pending.finish(), null);
  await operate('confirm-pause', quick);
  console.log('✓ Without enough visibility, the pause is never declared effective');

  const [setting] = await admin.$queryRaw<{ value: number }[]>`
    SELECT current_setting('max_prepared_transactions')::int AS "value"
  `;

  // Desactivadas por defecto, también en CI: solo se comprueba en un servidor que las admita.
  if (setting!.value === 0) {
    console.log('- Prepared transactions not checked: max_prepared_transactions is 0');
    return;
  }

  await operate('restore-writes', { previous_api: 'stopped' });
  await (await openTransaction(api, write)).finish(`PREPARE TRANSACTION 'runvista_test'`);
  await operate('pause-writes');
  await assert.rejects(operate('confirm-pause', quick), /has prepared transactions/);
  await api.$executeRawUnsafe(`ROLLBACK PREPARED 'runvista_test'`);
  await operate('confirm-pause', quick);
  console.log('✓ A prepared transaction of the API role prevents the pause');

  // Estaba abierta al empezar y se prepara justo después de que el drenaje buscó preparadas: pierde
  // su `virtualxid` sin haber terminado. La vista solo detiene al drenaje en ese punto.
  await operate('restore-writes', { previous_api: 'stopped' });
  const preparing = await openTransaction(api, write);
  await operate('pause-writes');

  const gate = await openTransaction(admin, `SELECT pg_advisory_xact_lock(${GATE})`);
  const confirmation = operate(
    'confirm-pause',
    { drain_seconds: '20' },
    `CREATE FUNCTION pg_temp.read_then_wait() RETURNS SETOF pg_catalog.pg_prepared_xacts
     LANGUAGE plpgsql AS $$
     BEGIN
       RETURN QUERY SELECT * FROM pg_catalog.pg_prepared_xacts;
       PERFORM pg_advisory_xact_lock(${GATE});
     END $$;
     CREATE TEMP VIEW pg_prepared_xacts AS SELECT * FROM pg_temp.read_then_wait()`,
  ).then(
    ({ results }) => results.join(),
    (error: unknown) => String(error),
  );

  await waitUntil(async () => {
    const waiting = await admin.$queryRaw<unknown[]>`
      SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND objid = ${GATE}::int AND NOT granted
    `;

    return waiting.length > 0;
  }, 'the drain to look for prepared transactions');
  assert.equal(await preparing.finish(`PREPARE TRANSACTION 'runvista_test'`), null);
  assert.equal(await gate.finish(), null);

  const answer = await confirmation;
  await api.$executeRawUnsafe(`ROLLBACK PREPARED 'runvista_test'`);
  assert.match(answer, /has prepared transactions/);
  await operate('confirm-pause', quick);
  console.log('✓ A transaction prepared during the wait prevents the pause');
}

/** Lo que queda permitido alcanza para cada operación, hace falta, y no habilita nada más. */
async function checkPausedPermissions(roles: SeparatedRoles, { owner: actor, run }: World) {
  const { api, owner, apiRole, operate } = roles;
  const collaborators = new RunCollaboratorService(api);
  const users = new AuthUserService(api);

  await operate(['pause-writes', 'pause-writes', 'confirm-pause']);

  const login = () => users.findOrCreateFromTwitch({ id: 'known', displayName: 'Ana' } as never);
  const renew = () => new RunOverlayService(api).issueObsToken(actor.id, run.id, run.overlayId);
  const removeNobody = () => collaborators.removeCollaborator(actor.id, run.id, actor.id);
  const needed: [string, () => Promise<unknown>][] = [
    ['UPDATE ("obsPublicId") ON "RunOverlay"', renew],
    ['UPDATE ("obsTokenHash") ON "RunOverlay"', renew],
    ['UPDATE ("updatedAt") ON "RunOverlay"', renew],
    ['UPDATE ("updatedAt") ON "Run"', removeNobody],
    ['UPDATE ("updatedAt") ON "Run"', () => collaborators.leave(actor.id, run.id)],
    ['DELETE ON "RunParticipant"', removeNobody],
    [
      'UPDATE ("revokedAt") ON "RunInvitation"',
      () => collaborators.revokeInvitation(actor.id, run.id, run.id),
    ],
    ['DELETE ON "Run"', () => new RunService(api).remove(actor.id, actor.id)],
    ['INSERT ON "User"', login],
    ['UPDATE ("displayName") ON "User"', login],
    ['UPDATE ("updatedAt") ON "User"', login],
  ];

  for (const [privilege, operation] of needed) {
    await operation();
    await owner.$executeRawUnsafe(`REVOKE ${privilege} FROM "${apiRole}"`);
    await assert.rejects(operation, DENIED, privilege);
    await assert.rejects(operate('confirm-pause'), /missing /, privilege);
    await operate('pause-writes');
  }

  console.log(`✓ Each of the ${needed.length} exceptions is needed by a real operation`);

  const columns = await owner.$queryRaw<{ table: string; column: string }[]>`
    SELECT "table_name"::text AS "table", "column_name"::text AS "column"
    FROM information_schema.columns
    WHERE "table_schema" = 'public' AND "table_name" NOT IN ('_prisma_migrations', 'Session')
  `;
  const writable = [
    'Run.updatedAt',
    'RunInvitation.revokedAt',
    'RunOverlay.obsPublicId',
    'RunOverlay.obsTokenHash',
    'RunOverlay.updatedAt',
    'User.displayName',
    'User.updatedAt',
  ];
  const accepted: string[] = [];

  // Con una sentencia real por columna, no con lo que dice el catálogo. No alcanza a ninguna fila.
  for (const { table, column } of columns) {
    const sql = `UPDATE "${table}" SET "${column}" = DEFAULT WHERE false`;
    const allowed = await api.$executeRawUnsafe(sql).then(
      () => true,
      (error: unknown) => {
        assert.match(String(error), DENIED, sql);
        return false;
      },
    );

    if (allowed) {
      accepted.push(`${table}.${column}`);
    }
  }

  assert.deepEqual(accepted.sort(), writable);

  for (const table of new Set(columns.map((column) => column.table))) {
    if (table !== 'User') {
      await denied(api, `INSERT INTO "${table}" DEFAULT VALUES`);
    }

    if (!['Run', 'RunParticipant'].includes(table)) {
      await denied(api, `DELETE FROM "${table}" WHERE false`);
    }

    await denied(api, `TRUNCATE "${table}" CASCADE`);
  }

  // Aprovechar una columna permitida para llevar otra.
  await denied(api, `UPDATE "RunOverlay" SET "obsPublicId" = NULL, "layout" = '{}'`);
  console.log(`✓ Of ${columns.length} columns, the API role can only update ${writable.length}`);
}

async function checkPublications(roles: SeparatedRoles, { owner: actor, run }: World) {
  const { api, owner, apiRole, apiUrl, operate } = roles;
  const published = async () => {
    const { team, version } = await owner.runPublishedTeam.findUniqueOrThrow({
      where: { runId: run.id },
    });

    return { level: (team as { level: number }[])[0]?.level, version };
  };
  const logs: string[] = [];
  const log = (_details: object, message: string) => void logs.push(message);
  const publisher = createTeamAutoPublisher({
    synchronizer: new TeamSynchronizer(api),
    notify: () => logs.push('notified'),
    logger: { info: log, warn: log, error: log },
    retryDelaysMs: [20, 20],
  });
  const initial = await published();

  await operate(['pause-writes', 'confirm-pause']);
  // Equivale a un cambio confirmado justo antes de la pausa, que no llegó a publicarse.
  await owner.runPokemon.update({ where: { id: run.pokemonId }, data: { level: 41 } });
  await publisher(run.id);
  await waitUntil(
    () => logs.some((line) => line.includes('abandoned')),
    'the publisher to give up',
  );
  assert(!logs.includes('notified'));
  assert.deepEqual(await published(), initial);
  await assert.rejects(reconcilePublishedTeams(api), /still suspended/);
  console.log('✓ Suspended: the pending publication is abandoned and OBS keeps the previous team');

  // Si el equipo guardado es confiable, se puede dejar terminar lo pendiente.
  await operate(['pause-writes', 'confirm-pause'], { publishing: 'keep' });
  await publisher(run.id);
  assert.deepEqual(await published(), { level: 41, version: initial.version + 1 });
  await denied(api, `UPDATE "RunPublishedTeam" SET "runId" = "runId"`);
  await denied(api, `DELETE FROM "RunPublishedTeam"`);
  await assert.rejects(operate('confirm-pause'), /unexpected INSERT on RunPublishedTeam/);
  await publisher.close();

  // Activar la pausa en la API la reinicia y pierde lo pendiente: con `keep`, se reconcilia ahí mismo.
  await owner.runPokemon.update({ where: { id: run.pokemonId }, data: { level: 40 } });
  assert.deepEqual((await reconcilePublishedTeams(api)).republished, [run.id]);
  assert.equal((await published()).level, 40);
  console.log('✓ Kept: pending publications finish, and only copy what was already saved');

  // Reinicio real: el reintento estaba en la memoria del proceso.
  await operate('restore-writes', { previous_api: 'stopped' });
  await owner.$executeRawUnsafe(`REVOKE UPDATE ON "RunPublishedTeam" FROM "${apiRole}"`);

  const first = await startApi({ databaseUrl: apiUrl });

  try {
    await expectSuccess(first, [
      {
        name: 'editar un Pokémon',
        method: 'PATCH',
        path: `/api/runs/${run.id}/pokemon/${run.pokemonId}`,
        body: { level: 42 },
        actor,
      },
    ]);
    await waitUntil(() => first.output().includes('retrying in background'), 'the pending retry');
  } finally {
    await first.stop();
  }

  await operate('restore-writes');

  const second = await startApi({ databaseUrl: apiUrl, env: { RUN_WRITES_PAUSED: 'true' } });

  try {
    const obs = { name: 'OBS', path: `/api/obs/overlays/${run.obsToken}` };
    const level = async () =>
      ((await send(second, obs)).json as { pokemon: { level: number }[] }).pokemon[0]!.level;

    // Más que la primera espera del publicador: nadie lo va a reintentar.
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    assert.equal(await level(), 40);

    // Otra partida con un equipo que no se puede publicar: se informa y no frena a la primera.
    const broken = await owner.run.create({
      data: {
        title: 'Rota',
        ownerId: actor.id,
        pokemon: { create: { speciesId: 1, status: 'TEAM', teamSlot: 1, heldItem: 'NO ES CLAVE' } },
      },
    });
    const before = await readDomain(owner);
    const partial = await runReconciliation(apiUrl);

    assert.equal(partial.status, 1);
    assert.match(partial.output, /1 republished, 1 failed\s+RECONCILIATION INCOMPLETE/);
    assert.match(partial.output, new RegExp(`Failed: ${broken.id}`));
    assert.equal(await level(), 42);

    // Solo cambió la copia publicada de la partida atrasada.
    const after = await readDomain(owner);
    const others = (rows: string[]) => rows.filter((row) => !row.includes(run.id));
    assert.deepEqual(others(after.RunPublishedTeam!), others(before.RunPublishedTeam!));
    assert.deepEqual({ ...after, RunPublishedTeam: [] }, { ...before, RunPublishedTeam: [] });

    await owner.run.delete({ where: { id: broken.id } });
    const settled = await readDomain(owner);
    const complete = await runReconciliation(apiUrl);

    assert.equal(complete.status, 0, complete.output);
    assert.match(complete.output, / 0 republished, 0 failed\s+Reconciliation complete/);
    assert.deepEqual(await readDomain(owner), settled);
  } finally {
    await second.stop();
  }

  console.log(
    '✓ A restart loses the retry; reconciling republishes it without touching the domain',
  );

  // Al mismo tiempo que otras publicaciones: nunca queda un equipo viejo encima de uno nuevo.
  const concurrent = createTeamAutoPublisher({
    synchronizer: new TeamSynchronizer(api),
    notify: () => {},
    logger: { info: log, warn: log, error: log },
    retryDelaysMs: Array.from({ length: 20 }, () => 20),
  });
  const { version } = await published();
  let changing = true;
  let passes = 0;

  await Promise.all([
    (async () => {
      for (let level = 50; level < 80; level += 1) {
        await owner.runPokemon.update({ where: { id: run.pokemonId }, data: { level } });
        await concurrent(run.id);
      }
      changing = false;
    })(),
    (async () => {
      while (changing) {
        // Un choque agotado se informa como fallo; no se da por reconciliado.
        await reconcilePublishedTeams(api);
        passes += 1;
      }
    })(),
  ]);
  await waitUntil(async () => (await published()).level === 79, 'the last team to be published');
  await concurrent.close();
  assert.deepEqual((await reconcilePublishedTeams(api)).republished, []);

  // Cada cambio se publicó una sola vez como mucho: nadie pisó ni duplicó una versión.
  const final = await published();
  assert(final.version > version && final.version <= version + 30);
  console.log(`✓ ${passes} reconciliations during 30 changes lose and duplicate nothing`);
}

async function checkRestore(roles: SeparatedRoles, world: World, normal: string[]) {
  const { owner, api, apiUrl, operate } = roles;

  await operate(['pause-writes', 'confirm-pause']);
  const paused = await readGrants(roles);

  for (const previous_api of ['', 'yes', 'running']) {
    await assert.rejects(operate('restore-writes', { previous_api }), /previous_api must match/);
  }

  assert.deepEqual(await readGrants(roles), paused);
  await operate(['restore-writes', 'verify-normal'], { previous_api: 'stopped' });
  assert.deepEqual(await readGrants(roles), normal);

  // El perfil restaurado es el restringido, no el que había antes de B1.4.
  const event = await owner.runEvent.findFirstOrThrow({ where: { runId: world.run.id } });
  await checkHistoryIsProtected(api, world.run.id, event.id);

  await owner.$executeRawUnsafe(`CREATE TABLE "RunFuture" ("id" int)`);
  await api.$executeRawUnsafe(`INSERT INTO "RunFuture" VALUES (1)`);
  await owner.$executeRawUnsafe(`DROP TABLE "RunFuture"`);

  const server = await startApi({ databaseUrl: apiUrl });

  try {
    await expectSuccess(server, protectedWrites(world));
    assert.doesNotMatch(server.output(), /permission denied/);
  } finally {
    await server.stop();
  }

  console.log('✓ Restoring returns exactly the normal permissions, and every write works again');
}

try {
  // Falla antes de crear roles si la base del entorno no está marcada.
  await (await openTestDatabase()).$disconnect();

  await withSeparatedRoles('permissions', async (roles) => {
    const world = await createWorld(roles.owner);
    const normal = await checkNormalPermissions(roles, world);

    await checkVerification(roles);
    await checkUnsafeRoles(roles);
    await checkDrain(roles, world);
    await checkPausedPermissions(roles, world);

    // La comprobación anterior renovó el enlace.
    const overlay = await roles.owner.runOverlay.findUniqueOrThrow({
      where: { id: world.run.overlayId },
    });
    world.run.obsToken = overlay.obsPublicId!;

    const server = await startApi({ databaseUrl: roles.apiUrl });

    try {
      await checkPausedDatabase(server, world, { prisma: roles.owner, databaseUrl: roles.apiUrl });
      console.log('✓ With the database paused, the API keeps reads, login, OBS and security');
    } finally {
      await server.stop();
    }

    await checkPublications(roles, world);
    await checkRestore(roles, world, normal);
  });

  console.log('✓ Write permissions completed');
} catch (error) {
  console.error('✗ Write permissions failed:', error);
  process.exitCode = 1;
}
