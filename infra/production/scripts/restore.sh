#!/usr/bin/env bash
# Restaura un backup de scripts/backup.sh sobre la base de producción.
#
#   scripts/restore.sh <archivo.dump> --confirm
#
# DESTRUCTIVO: reemplaza el contenido de la base. Antes de restaurar guarda un backup de
# seguridad del estado actual. Detiene la API y Caddy mientras dura la restauración.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

dump="${1:-}"
[[ -n "$dump" && -f "$dump" ]] || die "Uso: restore.sh <archivo.dump> --confirm"
[[ "${2:-}" == "--confirm" ]] || die "Operación destructiva: agregá --confirm para ejecutarla"

load_env

if [[ -f "$dump.sha256" ]]; then
  (cd "$(dirname "$dump")" && sha256sum -c "$(basename "$dump").sha256") || die "El checksum no coincide"
else
  die "Falta $dump.sha256: no se puede verificar la integridad del backup"
fi

log "Backup de seguridad del estado actual antes de restaurar"
"$PROD_DIR/scripts/backup.sh" "pre-restore"

log "Deteniendo API y Caddy"
compose stop api caddy

log "Restaurando $dump en '$POSTGRES_DB'"
compose exec -T postgres \
  pg_restore --username "$POSTGRES_OWNER_USER" --dbname "$POSTGRES_DB" \
  --clean --if-exists --no-owner --no-privileges --exit-on-error <"$dump"

log "Restaurado. Levantando servicios"
compose up -d api caddy
wait_healthy api 120
log "Listo. Verificá el estado con: scripts/deploy.sh (o curl a /api/health)"
