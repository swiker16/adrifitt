#!/usr/bin/env bash
# Imports the data exported from the Windows PC (deploy/windows/exportar-desde-windows.ps1):
#   deploy/scripts/importar-datos.sh [/opt/adrifit/migracion]
#   - adrifit.dump    → REPLACES the server database (a backup of it is made first if possible)
#   - uploads.tar.gz  → files to the Object Storage bucket (or to the "uploads" volume without S3)
# Then the backend starts and Flyway brings the database up to the current version.
source "$(dirname "$0")/lib.sh"

dir="${1:-/opt/adrifit/migracion}"
dump="$dir/adrifit.dump"
tgz="$dir/uploads.tar.gz"
[[ -f "$dump" ]] || die "No está $dump (sube antes la exportación del PC)."
s3=false; [[ "$(env_get SPRING_PROFILES_ACTIVE)" == *s3* ]] && s3=true
$s3 && require_env STORAGE_S3_BUCKET STORAGE_S3_ENDPOINT AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY

warn "Se va a SUSTITUIR la base de datos del servidor por la del PC ($(du -h "$dump" | cut -f1))."
if [[ "${CONFIRMAR:-}" != "si" ]]; then
  read -r -p "Escribe 'si' para continuar: " answer
  [[ "$answer" == "si" ]] || die "Cancelado."
fi

log "Base de datos"
"${COMPOSE[@]}" up -d db
for _ in $(seq 1 30); do "${COMPOSE[@]}" exec -T db pg_isready -U adrifit -d adrifit -q && break; sleep 2; done
"${COMPOSE[@]}" stop backend 2>/dev/null || true
if [[ -n "$(env_get BACKUP_PASSPHRASE)" ]]; then
  "$(dirname "$0")/backup.sh" --solo-bd || warn "No se pudo copiar la base de datos actual (si estaba vacía, no pasa nada)."
fi
"${COMPOSE[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U adrifit -d postgres -q \
  -c "DROP DATABASE IF EXISTS adrifit WITH (FORCE);" -c "CREATE DATABASE adrifit OWNER adrifit;"
"${COMPOSE[@]}" exec -T db pg_restore -U adrifit -d adrifit --no-owner --role=adrifit --exit-on-error < "$dump"
clients="$("${COMPOSE[@]}" exec -T db psql -U adrifit -d adrifit -tAc "SELECT count(*) FROM clients")"
ok "Base de datos importada ($clients clientes)"

# The backend creates the TRAINER_USERNAME account when it does not exist: with a different name than the
# trainer of the PC there would be a second trainer, with access to everything and the .env password.
trainers="$("${COMPOSE[@]}" exec -T db psql -U adrifit -d adrifit -tAc \
  "SELECT string_agg(username, ', ' ORDER BY id) FROM users WHERE role = 'TRAINER' AND NOT sandbox")"
wanted="$(env_get TRAINER_USERNAME)"; wanted="${wanted:-trainer}"
if [[ -n "$trainers" && ", $trainers, " != *", $wanted, "* ]]; then
  die "TRAINER_USERNAME=$wanted no es el entrenador del PC ($trainers). Pon TRAINER_USERNAME=<su usuario> en deploy/.env y vuelve a lanzar este script (la app no se ha arrancado)."
fi
ok "Entrenador: $trainers"

if [[ -f "$tgz" ]]; then
  work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
  tar -xzf "$tgz" -C "$work"
  count="$(find "$work" -type f | wc -l)"
  expected="$(tr -dc '0-9' < "$dir/num-archivos.txt" 2>/dev/null || true)"
  [[ -z "$expected" || "$count" == "$expected" ]] || die "El paquete tiene $count archivos y en el PC había $expected."
  if $s3; then
    bucket="$(env_get STORAGE_S3_BUCKET)"
    log "Subiendo $count archivos al bucket $bucket"
    # Same paths as on the PC: photos/1/xxx.jpg on disk = key photos/1/xxx.jpg in the bucket.
    rclone_hz -v "$work:/data:ro" -- copy /data "hz:$bucket" --transfers 8 --stats-one-line --stats 30s
    rclone_hz -v "$work:/data:ro" -- check /data "hz:$bucket" --one-way --size-only
    ok "Archivos en el bucket ($count)"
  else
    log "Copiando $count archivos al volumen uploads"
    "${COMPOSE[@]}" run --rm --no-deps -v "$work:/data:ro" --entrypoint sh backend -c 'cp -a /data/. /app/uploads/'
    ok "Archivos copiados ($count)"
  fi
else
  warn "No está $tgz: solo se ha importado la base de datos."
fi

log "Arrancando la app (aplica las migraciones pendientes)"
"${COMPOSE[@]}" up -d
wait_backend_healthy
version="$("${COMPOSE[@]}" exec -T db psql -U adrifit -d adrifit -tAc "SELECT max(version::int) FROM flyway_schema_history WHERE success")"
ok "Migración terminada: base de datos en la versión V$version"
echo
echo "Comprueba la app y, cuando todo esté bien, borra la exportación:  rm -rf $dir/*"
