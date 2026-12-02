#!/usr/bin/env bash
# Nightly backup (cron at 03:30, installed by setup-servidor.sh):
#   1. Database: pg_dump encrypted with BACKUP_PASSPHRASE (AES-256) → bucket BACKUP_BUCKET/db/.
#   2. Files (BACKUP_FILES=true): mirror of the app bucket in BACKUP_BUCKET/archivos/; files deleted
#      in the app are kept BACKUP_KEEP_DAYS days in archivos-borrados/ and then go for good.
#   3. Copies older than BACKUP_KEEP_DAYS are deleted (GDPR: a deleted client disappears from them).
# Options: --solo-bd (only the database, used before each deploy).
source "$(dirname "$0")/lib.sh"

only_db=false
[[ "${1:-}" == "--solo-bd" ]] && only_db=true

require_env BACKUP_BUCKET BACKUP_PASSPHRASE STORAGE_S3_ENDPOINT AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
bucket="$(env_get BACKUP_BUCKET)"
require_bucket "$bucket"
keep="$(env_get BACKUP_KEEP_DAYS)"; keep="${keep:-30}"
local_dir="${BACKUP_LOCAL_DIR:-/opt/adrifit/backups}"
mkdir -p "$local_dir"
stamp="$(date +%Y%m%d-%H%M%S)"
file="adrifit-$stamp.dump.enc"

log "Copia de la base de datos → $file"
"${COMPOSE[@]}" exec -T db pg_dump -U adrifit -d adrifit -Fc -Z 6 \
  | BACKUP_PASSPHRASE="$(env_get BACKUP_PASSPHRASE)" \
    openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE -out "$local_dir/$file"
# pipefail: if pg_dump failed, set -e already stopped here. An empty file would also be wrong.
[[ -s "$local_dir/$file" ]] || die "La copia está vacía."
chmod 600 "$local_dir/$file"
ok "Base de datos: $(du -h "$local_dir/$file" | cut -f1)"

rclone_hz -v "$local_dir:/backups:ro" -- copy "/backups/$file" "hz:$bucket/db/"
ok "Subida a $bucket/db/"

if ! $only_db && [[ "$(env_get BACKUP_FILES)" == "true" && "$(env_get SPRING_PROFILES_ACTIVE)" == *s3* ]]; then
  src="$(env_get STORAGE_S3_BUCKET)"
  log "Archivos: $src → $bucket/archivos/"
  # Server-side copy inside Object Storage: nothing goes through this server.
  rclone_hz -- sync "hz:$src" "hz:$bucket/archivos" --backup-dir "hz:$bucket/archivos-borrados/$stamp" \
    --fast-list --transfers 8 --stats-one-line --stats 0
  ok "Archivos al día"
fi

if ! $only_db; then
  log "Borrando copias de más de $keep días"
  rclone_hz -- delete "hz:$bucket/db" --min-age "${keep}d"
  # Deleted files keep their own date: they go by the date of the night they were set aside (folder name).
  limit="$(date -d "-$keep days" +%Y%m%d-%H%M%S)"
  while read -r dir; do
    dir="${dir%/}"
    [[ "$dir" =~ ^[0-9]{8}-[0-9]{6}$ && "$dir" < "$limit" ]] && rclone_hz -- purge "hz:$bucket/archivos-borrados/$dir"
  done < <(rclone_hz -- lsf --dirs-only "hz:$bucket/archivos-borrados" 2>/dev/null || true)
fi
# On the server only the last 3 (they are in the bucket anyway).
ls -1t "$local_dir"/adrifit-*.dump.enc 2>/dev/null | tail -n +4 | xargs -r rm -f

ping_url="$(env_get BACKUP_PING_URL)"
[[ -n "$ping_url" ]] && curl -fsS -m 10 --retry 3 "$ping_url" >/dev/null || true
ok "Copia terminada ($stamp)"
