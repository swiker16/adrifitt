#!/usr/bin/env bash
# Trae al servidor los datos de una instalación anterior (p. ej. la del PC): la base de datos SUSTITUYE a la actual
# y los archivos (fotos, vídeos, analíticas) van al bucket de Object Storage, o al disco del servidor sin el perfil s3.
# Normalmente lo lanza migrar-desde-pc.ps1 desde el PC; a mano:
#   ./importar-datos.sh /tmp/adrifit.dump [/tmp/uploads.tar]
# El .dump es de pg_dump -Fc (de PostgreSQL 18 o anterior); el .tar, la carpeta uploads empaquetada (tar -cf).
# Antes de tocar nada hace una copia de la base de datos actual (backup.sh).
set -euo pipefail
umask 077
cd "$(dirname "$0")"

dump=${1:?Uso: ./importar-datos.sh fichero.dump [uploads.tar]}
uploads=${2:-}
[[ -f "$dump" ]] || { echo "No existe $dump" >&2; exit 1; }
[[ -z "$uploads" || -f "$uploads" ]] || { echo "No existe $uploads" >&2; exit 1; }
[[ -f .env ]] || { echo "Falta el .env en $(pwd)" >&2; exit 1; }
dump=$(realpath "$dump")
[[ -n "$uploads" ]] && uploads=$(realpath "$uploads")

# Only the variables this script needs (.env is not a shell script: MAIL_FROM has < and >).
env_get() { grep -E "^$1=" .env | tail -n 1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' || true; }
db_password=$(env_get DB_PASSWORD)
# The newest client reads dumps of any older version and restores into the server's PostgreSQL 17.
pg_client=postgres:18-alpine

echo "== 1/6 Base de datos en marcha"
docker compose up -d --wait db
network=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$(docker compose ps -q db)" | awk '{print $1}')

echo "== 2/6 Copia de seguridad de la base de datos actual"
./backup.sh

echo "== 3/6 Parando el backend"
docker compose stop api

echo "== 4/6 Cargando la base de datos ($(du -h "$dump" | cut -f1))"
# The whole schema goes, not only what the dump contains: if the old installation had fewer migrations, tables
# that the server created with newer ones would stay behind and Flyway would fail creating them again.
docker compose exec -T db psql -q -U adrifit -d adrifit -v ON_ERROR_STOP=1 \
  -c 'SET client_min_messages = warning' -c 'DROP SCHEMA public CASCADE' -c 'CREATE SCHEMA public'
docker run --rm --network "$network" -e PGPASSWORD="$db_password" -v "$dump:/import.dump:ro" "$pg_client" \
  pg_restore -h db -U adrifit -d adrifit --no-owner --no-acl --exit-on-error /import.dump
docker compose exec -T db psql -U adrifit -d adrifit -At \
  -c "SELECT 'Usuarios: ' || (SELECT count(*) FROM users) || ' · clientes: ' || (SELECT count(*) FROM clients)"

echo "== 5/6 Archivos"
if [[ -z "$uploads" ]]; then
  echo "Sin archivos que subir."
else
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  tar -xf "$uploads" -C "$work"
  echo "$(find "$work" -type f | wc -l) archivo(s), $(du -sh "$work" | cut -f1)"
  if [[ "$(env_get SPRING_PROFILES_ACTIVE)" == *s3* ]]; then
    # Same keys as on disk: the path inside uploads.
    docker run --rm -v "$work:/uploads:ro" \
      -e AWS_ACCESS_KEY_ID="$(env_get AWS_ACCESS_KEY_ID)" \
      -e AWS_SECRET_ACCESS_KEY="$(env_get AWS_SECRET_ACCESS_KEY)" \
      -e AWS_DEFAULT_REGION="$(env_get STORAGE_S3_REGION)" \
      -e AWS_REQUEST_CHECKSUM_CALCULATION=when_required \
      -e AWS_RESPONSE_CHECKSUM_VALIDATION=when_required \
      amazon/aws-cli --endpoint-url "$(env_get STORAGE_S3_ENDPOINT)" --only-show-errors \
      s3 sync /uploads "s3://$(env_get STORAGE_S3_BUCKET)/"
    echo "Subidos al bucket $(env_get STORAGE_S3_BUCKET)."
  else
    docker compose run --rm --no-deps -u 0 -v "$work:/import:ro" --entrypoint sh api \
      -c 'cp -a /import/. /app/uploads/ && chown -R app:app /app/uploads'
    echo "Copiados al disco del servidor (volumen uploads)."
  fi
fi

echo "== 6/6 Arrancando el backend (aplica las migraciones que falten)"
started=$(date -u +%Y-%m-%dT%H:%M:%SZ)
docker compose up -d api
for _ in $(seq 1 60); do
  if docker compose logs --since "$started" api 2>&1 | grep -q 'Started AdrifitBackendApplication'; then
    docker compose logs --since "$started" api 2>&1 | grep -E 'Migrating schema|Successfully applied|Schema .* is up to date' || true
    rm -f "$dump" ${uploads:+"$uploads"}
    echo
    echo "Hecho: la app ya funciona con los datos importados (y los ficheros subidos se han borrado de /tmp)."
    echo "La copia de antes de importar está en /var/backups/adrifitt."
    exit 0
  fi
  if docker compose logs --since "$started" api 2>&1 | grep -q 'Application run failed'; then
    break
  fi
  sleep 3
done
echo
echo "El backend no ha arrancado bien. Últimas líneas del log:" >&2
docker compose logs --tail 40 api >&2
exit 1
