#!/usr/bin/env bash
# Funciones comunes de los scripts de operación. Se incluye con `source`.
set -euo pipefail

PROD_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_DIR="$(cd "$PROD_DIR/../.." && pwd)"
ENV_FILE="${ENV_FILE:-$PROD_DIR/.env}"
HISTORY_FILE="${HISTORY_FILE:-$PROD_DIR/.deploy-history}"

log() {
  printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2
}

die() {
  log "ERROR: $*"
  exit 1
}

load_env() {
  [[ -f "$ENV_FILE" ]] || die "No existe $ENV_FILE (copiá env.example a .env y completalo)"

  if grep -q 'CHANGE_ME' "$ENV_FILE"; then
    die "$ENV_FILE todavía tiene valores CHANGE_ME"
  fi

  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
}

compose() {
  docker compose \
    --project-directory "$PROD_DIR" \
    -f "$PROD_DIR/compose.yaml" \
    --env-file "$ENV_FILE" \
    "$@"
}

# Fija RUNVISTA_VERSION en el archivo de entorno, para que cualquier `docker compose`
# posterior use las mismas imágenes.
set_version() {
  local version="$1"

  if grep -q '^RUNVISTA_VERSION=' "$ENV_FILE"; then
    sed -i.bak "s/^RUNVISTA_VERSION=.*/RUNVISTA_VERSION=${version}/" "$ENV_FILE"
    rm -f "$ENV_FILE.bak"
  else
    printf '\nRUNVISTA_VERSION=%s\n' "$version" >>"$ENV_FILE"
  fi

  export RUNVISTA_VERSION="$version"
}

wait_healthy() {
  local service="$1" timeout="${2:-180}" waited=0 id status

  id="$(compose ps -q "$service")"
  [[ -n "$id" ]] || die "El servicio $service no está corriendo"

  while ((waited < timeout)); do
    status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id")"

    if [[ "$status" == "healthy" ]]; then
      log "$service: healthy"
      return 0
    fi

    sleep 3
    waited=$((waited + 3))
  done

  die "$service no quedó healthy en ${timeout}s (estado: $status). Revisá: docker compose logs $service"
}

images_exist() {
  local version="$1" image

  for image in runvista-api runvista-migrate runvista-web; do
    docker image inspect "$image:$version" >/dev/null 2>&1 || return 1
  done
}
