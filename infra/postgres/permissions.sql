-- Permisos del rol de la API: qué puede escribir en funcionamiento normal y con la pausa (ADR 0011).
--
-- Este archivo solo define funciones temporales, que desaparecen al cerrar la sesión: no cambia
-- nada. Se carga siempre antes de otro, en la MISMA sesión y con el rol dueño de las tablas:
--
--   psql "<URL directa del dueño>" -v ON_ERROR_STOP=1 -f permissions.sql -f pause-writes.sql
--
-- Opciones, con `-c "SET runvista.<opción> = '<valor>'"` antes de los archivos:
--   api_role          Rol de la API. Por defecto, runvista_api.
--   publishing        suspend (por defecto) | keep: si con la pausa se puede publicar el equipo.
--   drain_seconds     Cuánto esperar a las transacciones abiertas. Por defecto 30; máximo 600.
--   terminate         no (por defecto) | api: cortar las del rol de la API que no terminen a tiempo.
--   previous_api      stopped: declara que la API anterior ya no corre. Obligatorio para reanudar.

DO $$
BEGIN
  -- El permiso MAINTAIN y el formato de las membresías que se comprueban abajo son de esta versión.
  IF current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION 'PostgreSQL 17 or later is required';
  END IF;
END
$$;

-- Una opción mal escrita detiene el procedimiento: nunca se reemplaza por el valor por defecto.
CREATE OR REPLACE FUNCTION pg_temp.runvista_option(option text, fallback text, allowed text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  value text := coalesce(nullif(current_setting('runvista.' || option, true), ''), fallback);
BEGIN
  IF value IS NULL OR value !~ ('^(' || allowed || ')$') THEN
    RAISE EXCEPTION 'runvista.% must match %, got %', option, allowed, coalesce(value, 'nothing');
  END IF;

  RETURN value;
END
$$;

CREATE OR REPLACE FUNCTION pg_temp.runvista_api_role() RETURNS oid LANGUAGE plpgsql AS $$
DECLARE
  role_name text := pg_temp.runvista_option('api_role', 'runvista_api', '[a-z_][a-z0-9_]*');
  role_id oid := to_regrole(role_name);
BEGIN
  IF role_id IS NULL THEN
    RAISE EXCEPTION 'The API role % does not exist', role_name;
  END IF;

  RETURN role_id;
END
$$;

-- normal | paused | paused-publishing, según las opciones.
CREATE OR REPLACE FUNCTION pg_temp.runvista_paused_mode() RETURNS text LANGUAGE sql AS $$
  SELECT CASE pg_temp.runvista_option('publishing', 'suspend', 'suspend|keep')
    WHEN 'keep' THEN 'paused-publishing' ELSE 'paused' END
$$;

-- La matriz aprobada. `cols` en NULL es toda la tabla. Una tabla nueva se agrega acá: mientras
-- falte, las comprobaciones fallan.
CREATE OR REPLACE FUNCTION pg_temp.runvista_expected(mode text)
RETURNS TABLE (tbl text, privilege text, cols text[]) LANGUAGE sql AS $$
  WITH managed (tbl) AS (
    VALUES ('User'), ('Session'), ('Run'), ('RunConfiguration'), ('RunPokemon'), ('RunBadge'),
      ('RunLeagueVictory'), ('RunEvent'), ('RunInvitation'), ('RunParticipant'), ('RunOverlay'),
      ('RunPublishedTeam')
  )
  SELECT tbl, 'SELECT', NULL::text[] FROM managed

  UNION ALL
  SELECT tbl, privilege, NULL FROM managed, (VALUES ('INSERT'), ('UPDATE'), ('DELETE')) p (privilege)
  WHERE mode = 'normal' AND tbl <> 'RunEvent'

  UNION ALL
  SELECT * FROM (VALUES
    -- Historial: se agrega y se anula. Sin `sequence` en ninguna lista, y sin DELETE.
    ('RunEvent', 'INSERT',
      ARRAY['id', 'runId', 'type', 'occurredAt', 'actorId', 'pokemonId', 'parentId', 'data']),
    ('RunEvent', 'UPDATE', ARRAY['voidedAt', 'voidedById'])
  ) v WHERE mode = 'normal'

  UNION ALL
  SELECT * FROM (VALUES
    -- Iniciar y cerrar sesión. Sin borrar usuarios ni cambiar su `id`: las claves foráneas lo
    -- propagarían a partidas, colaboradores e historial con los permisos del dueño.
    ('Session', 'INSERT', NULL::text[]),
    ('Session', 'UPDATE', NULL),
    ('Session', 'DELETE', NULL),
    ('User', 'INSERT', NULL),
    ('User', 'UPDATE', ARRAY['displayName', 'updatedAt']),
    -- Eliminar una partida, y el candado: FOR NO KEY UPDATE exige UPDATE sobre alguna columna.
    -- `updatedAt` solo ordena el listado y se muestra como fecha.
    ('Run', 'DELETE', NULL),
    ('Run', 'UPDATE', ARRAY['updatedAt']),
    -- Quitar un colaborador y salir.
    ('RunParticipant', 'DELETE', NULL),
    -- Cancelar una invitación.
    ('RunInvitation', 'UPDATE', ARRAY['revokedAt']),
    -- Renovar y revocar el enlace de OBS.
    ('RunOverlay', 'UPDATE', ARRAY['obsPublicId', 'obsTokenHash', 'updatedAt'])
  ) v WHERE mode IN ('paused', 'paused-publishing')

  UNION ALL
  SELECT * FROM (VALUES
    ('RunPublishedTeam', 'INSERT', NULL::text[]),
    ('RunPublishedTeam', 'UPDATE', ARRAY['team', 'version', 'publishedAt'])
  ) v WHERE mode = 'paused-publishing'
$$;

-- Compara los permisos EFECTIVOS con la matriz y devuelve las diferencias. No cambia nada.
--
-- Se mira cada rol al que la API pertenece, también si no hereda de él (podría usar SET ROLE).
-- `has_*_privilege` ya cuenta PUBLIC, la propiedad, pg_write_all_data y superusuario.
CREATE OR REPLACE FUNCTION pg_temp.runvista_problems(mode text)
RETURNS SETOF text LANGUAGE plpgsql AS $$
DECLARE
  api oid := pg_temp.runvista_api_role();
BEGIN
  IF (SELECT rolsuper FROM pg_roles WHERE oid = api) THEN
    RETURN NEXT 'the API role is a superuser';
    RETURN;
  END IF;

  RETURN QUERY
  SELECT format('table %s is missing or not owned by %s', e.tbl, current_user)
  FROM (SELECT DISTINCT tbl FROM pg_temp.runvista_expected(mode)) e
  WHERE NOT EXISTS (
    SELECT FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relname = e.tbl AND c.relkind = 'r'
      AND c.relowner = current_user::regrole
  );

  IF FOUND THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT format('%s is not classified in permissions.sql', c.oid::regclass)
  FROM pg_class c
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND c.relname <> '_prisma_migrations'
    AND c.relname NOT IN (SELECT e.tbl FROM pg_temp.runvista_expected(mode) e);

  RETURN QUERY
  SELECT format('the API can act as %s, which runs programs or writes files on the server', r.rolname)
  FROM pg_roles r
  WHERE r.rolname IN ('pg_execute_server_program', 'pg_write_server_files')
    AND pg_has_role(api, r.oid, 'MEMBER');

  -- De más, sobre la tabla entera.
  RETURN QUERY
  SELECT format('unexpected %s on %s through %s', p.privilege, e.tbl, r.rolname)
  FROM (SELECT DISTINCT tbl FROM pg_temp.runvista_expected(mode)) e
  CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER',
    'MAINTAIN']) p (privilege)
  JOIN pg_roles r ON pg_has_role(api, r.oid, 'MEMBER')
  WHERE has_table_privilege(r.oid, format('public.%I', e.tbl), p.privilege)
    AND NOT EXISTS (
      SELECT FROM pg_temp.runvista_expected(mode) x
      WHERE x.tbl = e.tbl AND x.privilege = p.privilege AND x.cols IS NULL
    );

  -- De más, solo sobre columnas.
  RETURN QUERY
  SELECT format('unexpected %s (%s) on %s through %s', p.privilege,
    string_agg(a.attname, ', ' ORDER BY a.attnum), e.tbl, r.rolname)
  FROM (SELECT DISTINCT tbl FROM pg_temp.runvista_expected(mode)) e
  CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'REFERENCES']) p (privilege)
  JOIN pg_roles r ON pg_has_role(api, r.oid, 'MEMBER')
  JOIN pg_attribute a ON a.attrelid = format('public.%I', e.tbl)::regclass
    AND a.attnum > 0 AND NOT a.attisdropped
  WHERE NOT has_table_privilege(r.oid, a.attrelid, p.privilege)
    AND has_column_privilege(r.oid, a.attrelid, a.attnum, p.privilege)
    AND NOT EXISTS (
      SELECT FROM pg_temp.runvista_expected(mode) x
      WHERE x.tbl = e.tbl AND x.privilege = p.privilege
        AND (x.cols IS NULL OR a.attname = ANY (x.cols))
    )
  GROUP BY p.privilege, e.tbl, r.rolname;

  -- De menos.
  RETURN QUERY
  SELECT format('missing %s%s on %s', x.privilege, ' (' || c.col || ')', x.tbl)
  FROM pg_temp.runvista_expected(mode) x
  LEFT JOIN LATERAL unnest(x.cols) c (col) ON true
  WHERE NOT CASE WHEN x.cols IS NULL
    THEN has_table_privilege(api, format('public.%I', x.tbl), x.privilege)
    ELSE has_column_privilege(api, format('public.%I', x.tbl), c.col, x.privilege) END;

  IF NOT has_schema_privilege(api, 'public', 'USAGE') THEN
    RETURN NEXT 'missing USAGE on schema public';
  END IF;

  -- IDENTITY no necesita permisos sobre su secuencia. Con USAGE se gastan valores y con UPDATE se
  -- reinicia el orden del historial.
  RETURN QUERY
  SELECT format('unexpected access to sequence %s through %s', c.oid::regclass, r.rolname)
  FROM pg_class c JOIN pg_roles r ON pg_has_role(api, r.oid, 'MEMBER')
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S'
    AND has_sequence_privilege(r.oid, c.oid, 'USAGE, UPDATE');

  -- Una función así escribe con los permisos de su dueño. Hoy no hay ninguna.
  RETURN QUERY
  SELECT format('function %s runs with the permissions of its owner', f.oid::regprocedure)
  FROM pg_proc f
  WHERE f.pronamespace = 'public'::regnamespace AND f.prosecdef
    AND EXISTS (
      SELECT FROM pg_roles r
      WHERE pg_has_role(api, r.oid, 'MEMBER') AND has_function_privilege(r.oid, f.oid, 'EXECUTE')
    );

  -- Con qué permisos nacería una tabla nueva, la cree quien la cree.
  RETURN QUERY
  SELECT format('new tables created by %s would grant %s to %s', d.defaclrole::regrole,
    string_agg(DISTINCT g.privilege_type, ', '),
    CASE g.grantee WHEN 0 THEN 'PUBLIC' ELSE g.grantee::regrole::text END)
  FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) g
  WHERE d.defaclobjtype = 'r' AND d.defaclnamespace IN (0, 'public'::regnamespace)
    AND CASE WHEN g.grantee = 0 THEN true ELSE pg_has_role(api, g.grantee, 'MEMBER') END
    AND g.grantee <> d.defaclrole
    AND g.privilege_type <> 'SELECT'
    AND NOT (mode = 'normal' AND g.grantee = api
      AND g.privilege_type IN ('INSERT', 'UPDATE', 'DELETE'))
  GROUP BY d.defaclrole, g.grantee;

  RETURN QUERY
  SELECT format('new tables would not grant %s to the API', p.privilege)
  FROM unnest(CASE mode WHEN 'normal' THEN ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']
    ELSE ARRAY['SELECT'] END) p (privilege)
  WHERE NOT EXISTS (
    SELECT FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) g
    WHERE d.defaclobjtype = 'r' AND d.defaclnamespace = 'public'::regnamespace
      AND d.defaclrole = current_user::regrole AND g.grantee = api
      AND g.privilege_type = p.privilege
  );
END
$$;

CREATE OR REPLACE FUNCTION pg_temp.runvista_verify(mode text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  problems text := (
    SELECT string_agg('  - ' || p, E'\n' ORDER BY p) FROM pg_temp.runvista_problems(mode) p
  );
BEGIN
  IF problems IS NOT NULL THEN
    RAISE EXCEPTION E'Effective permissions are not the approved ones (%):\n%', mode, problems;
  END IF;

  RETURN format('Effective permissions verified: %s', mode);
END
$$;

-- Aplica la matriz y la comprueba en la misma transacción: si algo no cierra, no queda ningún
-- cambio. Parte siempre de cero, así que se puede repetir. Solo toca los permisos del rol de la API
-- sobre los objetos de Runvista: no modifica membresías, PUBLIC ni otros roles.
CREATE OR REPLACE FUNCTION pg_temp.runvista_apply(mode text)
RETURNS text LANGUAGE plpgsql SET lock_timeout = '10s' AS $$
DECLARE
  api regrole := pg_temp.runvista_api_role();
  item record;
BEGIN
  -- Dos personas a la vez dejarían una mezcla.
  PERFORM pg_advisory_xact_lock(hashtextextended('runvista.write-permissions', 0));

  FOR item IN SELECT DISTINCT tbl FROM pg_temp.runvista_expected(mode) LOOP
    -- También retira los permisos por columna.
    EXECUTE format('REVOKE ALL ON public.%I FROM %s', item.tbl, api);
  END LOOP;

  FOR item IN SELECT * FROM pg_temp.runvista_expected(mode) LOOP
    EXECUTE format('GRANT %s %s ON public.%I TO %s', item.privilege,
      (SELECT '(' || string_agg(quote_ident(c), ', ') || ')' FROM unnest(item.cols) c),
      item.tbl, api);
  END LOOP;

  EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %s', api);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %s', api);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT %s ON TABLES TO %s',
    CASE mode WHEN 'normal' THEN 'SELECT, INSERT, UPDATE, DELETE' ELSE 'SELECT' END, api);

  RETURN pg_temp.runvista_verify(mode);
END
$$;

-- Transacciones abiertas en esta base, por sesión. Toda transacción tiene un `virtualxid` propio.
-- No se usa `xact_start`: quien no es miembro del otro rol lo ve en NULL, y parecería que no hay
-- ninguna abierta.
--
-- `role` queda en NULL si no se pudo saber de quién es la sesión: quien llama tiene que esperarla.
CREATE OR REPLACE FUNCTION pg_temp.runvista_open_transactions()
RETURNS TABLE (pid int, role oid, xact text) LANGUAGE sql AS $$
  SELECT l.pid, CASE WHEN a.datid IS NOT NULL THEN a.usesysid END, l.virtualxid
  FROM pg_locks l
  LEFT JOIN pg_stat_activity a ON a.pid = l.pid
  WHERE l.locktype = 'virtualxid' AND l.granted AND l.virtualxid = l.virtualtransaction
    AND l.pid <> pg_backend_pid()
    AND (a.datid IS NULL
      OR a.datid = (SELECT oid FROM pg_database WHERE datname = current_database()))
$$;

-- Espera a las transacciones que ya estaban abiertas. Quitar permisos frena la próxima sentencia,
-- pero no un COMMIT pendiente. Las que empiecen después ya nacen con los permisos de la pausa.
CREATE OR REPLACE FUNCTION pg_temp.runvista_drain() RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  api oid := pg_temp.runvista_api_role();
  seconds int := pg_temp.runvista_option('drain_seconds', '30', '[1-9][0-9]{0,2}')::int;
  terminate boolean := pg_temp.runvista_option('terminate', 'no', 'no|api') = 'api';
  deadline timestamptz := clock_timestamp() + make_interval(secs => least(seconds, 600));
  waiting text[];
  total int;
  others int;
  others_note text := '';
  target record;
BEGIN
  PERFORM pg_stat_clear_snapshot();

  SELECT coalesce(array_agg(t.xact) FILTER (WHERE t.role = api OR t.role IS NULL), '{}'),
    count(*) FILTER (WHERE t.role <> api)
  INTO waiting, others
  FROM pg_temp.runvista_open_transactions() t;

  total := cardinality(waiting);

  IF others > 0 THEN
    others_note := format('. %s open transactions of other roles were not waited for: check them',
      others);
  END IF;

  LOOP
    waiting := ARRAY(
      SELECT l.virtualxid FROM pg_locks l
      WHERE l.locktype = 'virtualxid' AND l.granted AND l.virtualxid = l.virtualtransaction
        AND l.virtualxid = ANY (waiting)
    );

    -- Una transacción preparada no tiene sesión y se puede confirmar en cualquier momento. Se busca
    -- después de leer `pg_locks`: PREPARE la publica antes de soltar su `virtualxid`, así que una
    -- que ya no figura arriba terminó o aparece acá. Al revés, podría escaparse entre las dos.
    IF EXISTS (
      SELECT FROM pg_prepared_xacts p JOIN pg_roles r ON r.rolname = p.owner
      WHERE r.oid = api AND p.database = current_database()
    ) THEN
      RAISE EXCEPTION 'The API role has prepared transactions: resolve them by hand';
    END IF;

    EXIT WHEN cardinality(waiting) = 0;

    IF clock_timestamp() > deadline THEN
      IF NOT terminate THEN
        RAISE EXCEPTION 'NOT PAUSED: % earlier transactions can still commit', cardinality(waiting)
          USING HINT = 'Stop the API and run this again, or SET runvista.terminate = ''api''.';
      END IF;

      PERFORM pg_stat_clear_snapshot();

      FOR target IN
        SELECT t.pid FROM pg_temp.runvista_open_transactions() t
        WHERE t.role = api AND t.xact = ANY (waiting)
      LOOP
        RAISE WARNING 'Terminating API session %', target.pid;
        PERFORM pg_terminate_backend(target.pid);
      END LOOP;

      -- Una sola vez, y con un último plazo para que terminen de cerrarse.
      terminate := false;
      deadline := clock_timestamp() + interval '10 seconds';
    END IF;

    PERFORM pg_sleep(0.1);
  END LOOP;

  RETURN format('Drained %s earlier transactions%s', total, others_note);
END
$$;

CREATE OR REPLACE FUNCTION pg_temp.runvista_confirm_pause() RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  mode text := pg_temp.runvista_paused_mode();
  drained text;
BEGIN
  -- Dentro de la transacción que pausa (`psql --single-transaction`), los permisos se ven cambiados
  -- pero los demás siguen escribiendo hasta el COMMIT.
  IF pg_current_xact_id_if_assigned() IS NOT NULL THEN
    RAISE EXCEPTION 'NOT PAUSED: run this outside the transaction that changes the permissions';
  END IF;

  -- Antes y después: si alguien devuelve un permiso durante la espera, no hay pausa.
  PERFORM pg_temp.runvista_verify(mode);
  drained := pg_temp.runvista_drain();
  PERFORM pg_temp.runvista_verify(mode);

  RETURN format('PAUSE EFFECTIVE (%s). %s', mode, drained);
END
$$;

CREATE OR REPLACE FUNCTION pg_temp.runvista_restore() RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  -- Solo importa si de verdad se van a reanudar las escrituras: tras una migración, sin pausa, este
  -- mismo procedimiento fija los permisos de las tablas nuevas.
  IF NOT coalesce(has_table_privilege(pg_temp.runvista_api_role(), to_regclass('public."Run"'),
    'INSERT'), false) THEN
    PERFORM pg_temp.runvista_option('previous_api', NULL, 'stopped');
  END IF;

  RETURN pg_temp.runvista_apply('normal');
END
$$;
