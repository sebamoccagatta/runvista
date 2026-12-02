#!/usr/bin/env bash
# Despliegue y rollback de Runvista.
#
#   scripts/deploy.sh                 # despliega el HEAD actual (tag = commit corto)
#   scripts/deploy.sh <version>       # despliega una versión ya construida o buildeable
#   scripts/deploy.sh rollback <ver>  # vuelve a las imágenes de <ver> (sin tocar la base)
#
# Orden: backup -> build -> PostgreSQL healthy -> migraciones -> API healthy -> Caddy.
# Si una migración falla, la API vieja sigue corriendo: nada se reemplaza.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

load_env
cd "$REPO_DIR"

mode="deploy"
if [[ "${1:-}" == "rollback" ]]; then
  mode="rollback"
  shift
fi

if [[ "$mode" == "rollback" ]]; then
  target="${1:?Uso: deploy.sh rollback <version>}"
  images_exist "$target" || die "Faltan imágenes runvista-*:$target. Reconstruílas desde ese commit."
else
  target="${1:-$(git rev-parse --short HEAD)}"
fi

[[ "$target" =~ ^[A-Za-z0-9._-]+$ ]] || die "Versión inválida: $target"

log "Versión objetivo: $target (en .env: ${RUNVISTA_VERSION:-sin definir})"

if [[ "$mode" == "deploy" ]]; then
  # Backup previo: si la base ya existe, se respalda antes de migrar.
  if [[ -n "$(compose ps -q postgres 2>/dev/null)" ]]; then
    log "Backup previo a migrar"
    "$PROD_DIR/scripts/backup.sh" "pre-$target"
  fi

  log "Construyendo imágenes $target"
  RUNVISTA_VERSION="$target" compose build

  compose up -d postgres
  wait_healthy postgres

  log "Aplicando migraciones (prisma migrate deploy)"
  RUNVISTA_VERSION="$target" compose run --rm migrate
fi

set_version "$target"

compose up -d --no-build api
wait_healthy api 120

compose up -d --no-build caddy
wait_healthy caddy 90

# Verificación final desde fuera del contenedor de API, a través de Caddy.
if curl -fsS --max-time 10 "https://${RUNVISTA_DOMAIN}${PUBLIC_PORT_SUFFIX:-}/api/health" >/dev/null 2>&1 ||
  curl -fsSk --max-time 10 --resolve "${RUNVISTA_DOMAIN}:${HTTPS_PORT:-443}:127.0.0.1" \
    "https://${RUNVISTA_DOMAIN}:${HTTPS_PORT:-443}/api/health" >/dev/null 2>&1; then
  log "Health externo OK"
else
  log "ADVERTENCIA: el health externo no respondió. Revisá: docker compose logs caddy api"
fi

printf '%s %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$mode" "$target" >>"$HISTORY_FILE"
log "Listo: $mode $target"
