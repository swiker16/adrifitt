#!/usr/bin/env bash
# Restores the database from a backup in BACKUP_BUCKET/db/ (the latest, or the one given).
#   deploy/scripts/restaurar.sh                      → lists the backups and restores the latest
#   deploy/scripts/restaurar.sh adrifit-20261203-033000.dump.enc
#   deploy/scripts/restaurar.sh /ruta/local/copia.dump.enc
# REPLACES the current database (a safety copy of it is made first). Files in the bucket are not
# touched: if any is missing, they are in BACKUP_BUCKET/archivos/ (rclone copy).
source "$(dirname "$0")/lib.sh"

require_env BACKUP_BUCKET BACKUP_PASSPHRASE
bucket="$(env_get BACKUP_BUCKET)"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
chmod 700 "$work"

if [[ -n "${1:-}" && -f "$1" ]]; then
  cp "$1" "$work/copia.dump.enc"; name="$(basename "$1")"
else
  log "Copias en $bucket/db/:"
  rclone_hz -- lsf "hz:$bucket/db/" | sort | tail -n 10
  name="${1:-$(rclone_hz -- lsf "hz:$bucket/db/" | sort | tail -n 1)}"
  [[ -n "$name" ]] || die "No hay copias en $bucket/db/."
  rclone_hz -v "$work:/work" -- copy "hz:$bucket/db/$name" /work/
  mv "$work/$name" "$work/copia.dump.enc"
fi

BACKUP_PASSPHRASE="$(env_get BACKUP_PASSPHRASE)" \
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE \
  -in "$work/copia.dump.enc" -out "$work/copia.dump" || die "No se puede descifrar: ¿BACKUP_PASSPHRASE es la de esa copia?"

warn "Se va a SUSTITUIR la base de datos actual por la copia $name."
if [[ "${CONFIRMAR:-}" != "si" ]]; then
  read -r -p "Escribe 'si' para continuar: " answer
  [[ "$answer" == "si" ]] || die "Cancelado."
fi

"${COMPOSE[@]}" up -d db
log "Copia de seguridad de la base de datos actual, por si acaso"
"$(dirname "$0")/backup.sh" --solo-bd || warn "No se pudo hacer la copia previa (¿base de datos vacía?)"

log "Parando el backend"
"${COMPOSE[@]}" stop backend
log "Restaurando $name"
"${COMPOSE[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U adrifit -d postgres -q \
  -c "DROP DATABASE IF EXISTS adrifit WITH (FORCE);" -c "CREATE DATABASE adrifit OWNER adrifit;"
"${COMPOSE[@]}" exec -T db pg_restore -U adrifit -d adrifit --no-owner --role=adrifit --exit-on-error < "$work/copia.dump"
ok "Base de datos restaurada"

"${COMPOSE[@]}" up -d backend
wait_backend_healthy
