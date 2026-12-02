#!/usr/bin/env bash
# Crea el rol de la aplicación con privilegios mínimos (solo DML).
#
# Se ejecuta UNA vez, cuando el volumen de datos está vacío (docker-entrypoint-initdb.d).
#   - POSTGRES_USER (dueño): crea el esquema; lo usan las migraciones y los backups.
#   - POSTGRES_APP_USER: lo usa la API. Lee y escribe filas, pero no puede crear,
#     alterar ni borrar tablas.
set -euo pipefail

: "${POSTGRES_APP_USER:?POSTGRES_APP_USER is required}"
: "${POSTGRES_APP_PASSWORD:?POSTGRES_APP_PASSWORD is required}"

psql -v ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  --set app_user="$POSTGRES_APP_USER" \
  --set app_password="$POSTGRES_APP_PASSWORD" \
  --set owner="$POSTGRES_USER" \
  --set db="$POSTGRES_DB" <<-'EOSQL'
	CREATE ROLE :"app_user" LOGIN PASSWORD :'app_password'
	  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION;

	REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
	GRANT CONNECT ON DATABASE :"db" TO :"app_user";

	REVOKE CREATE ON SCHEMA public FROM PUBLIC;
	GRANT USAGE ON SCHEMA public TO :"app_user";

	-- Todo lo que creen las migraciones (con el rol dueño) queda accesible para la API.
	ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
	  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app_user";
	ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
	  GRANT USAGE, SELECT ON SEQUENCES TO :"app_user";

	-- Por si el esquema ya existía (restauración sobre un volumen nuevo).
	GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"app_user";
	GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"app_user";
EOSQL

echo "Rol de aplicación '$POSTGRES_APP_USER' creado con privilegios mínimos."
