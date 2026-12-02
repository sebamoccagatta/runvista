#!/usr/bin/env bash
# Backup lógico de PostgreSQL (pg_dump, formato custom comprimido).
#
#   scripts/backup.sh [etiqueta]
#
# Genera BACKUP_DIR/runvista-<fecha>[-etiqueta].dump (+ .sha256), lo verifica con
# pg_restore --list y borra los backups con más de BACKUP_RETENTION_DAYS días.
# Pensado para cron/systemd timer; ver docs/architecture/deployment.md.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

load_env

label="${1:-}"
backup_dir="${BACKUP_DIR:-./backups}"
retention="${BACKUP_RETENTION_DAYS:-14}"

[[ "$backup_dir" = /* ]] || backup_dir="$PROD_DIR/$backup_dir"
[[ "$retention" =~ ^[0-9]+$ ]] || die "BACKUP_RETENTION_DAYS debe ser un número"
[[ -z "$label" || "$label" =~ ^[A-Za-z0-9._-]+$ ]] || die "Etiqueta inválida: $label"

umask 077
mkdir -p "$backup_dir"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
name="runvista-${stamp}${label:+-$label}.dump"
target="$backup_dir/$name"
partial="$target.partial"

trap 'rm -f "$partial"' EXIT

log "Backup de '$POSTGRES_DB' -> $target"

compose exec -T postgres \
  pg_dump --username "$POSTGRES_OWNER_USER" --dbname "$POSTGRES_DB" \
  --format custom --compress 6 --no-password >"$partial"

[[ -s "$partial" ]] || die "El backup quedó vacío"

# Un dump ilegible no es un backup: se verifica antes de darlo por bueno.
compose exec -T postgres pg_restore --list <"$partial" >/dev/null ||
  die "pg_restore no puede leer el backup generado"

mv "$partial" "$target"
(cd "$backup_dir" && sha256sum "$name" >"$name.sha256")

log "OK: $(du -h "$target" | cut -f1) — $target"

if ((retention > 0)); then
  find "$backup_dir" -maxdepth 1 -type f \( -name 'runvista-*.dump' -o -name 'runvista-*.dump.sha256' \) \
    -mtime "+$retention" -print -delete | while read -r removed; do
    log "Retención: borrado $removed"
  done
fi

printf '%s\n' "$target"
