#!/usr/bin/env bash
# Copia de la base de datos: pg_dump comprimido en /var/backups/adrifitt (se guardan BACKUP_LOCAL_DAYS días) y,
# si BACKUP_S3_BUCKET está definido, otra copia en Hetzner Object Storage. setup-server.sh lo programa cada noche.
# Restaurar: ver README.md («Restaurar una copia»).
set -euo pipefail
umask 077
cd "$(dirname "$0")"
# Only the variables this script needs (.env is not a shell script: MAIL_FROM has < and >).
env_get() { grep -E "^$1=" .env | tail -n 1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' || true; }
BACKUP_S3_BUCKET=$(env_get BACKUP_S3_BUCKET)
BACKUP_LOCAL_DAYS=$(env_get BACKUP_LOCAL_DAYS)

dir=/var/backups/adrifitt
mkdir -p "$dir"
file="adrifit-$(date +%F-%H%M).dump"

docker compose exec -T db pg_dump -U adrifit -d adrifit -Fc > "$dir/$file.tmp"
mv "$dir/$file.tmp" "$dir/$file"
find "$dir" -name 'adrifit-*.dump' -mtime +"${BACKUP_LOCAL_DAYS:-7}" -delete

if [[ -n "${BACKUP_S3_BUCKET:-}" ]]; then
  docker run --rm -v "$dir:/backup:ro" \
    -e AWS_ACCESS_KEY_ID="$(env_get AWS_ACCESS_KEY_ID)" \
    -e AWS_SECRET_ACCESS_KEY="$(env_get AWS_SECRET_ACCESS_KEY)" \
    -e AWS_DEFAULT_REGION="$(env_get STORAGE_S3_REGION)" \
    -e AWS_REQUEST_CHECKSUM_CALCULATION=when_required \
    -e AWS_RESPONSE_CHECKSUM_VALIDATION=when_required \
    amazon/aws-cli --endpoint-url "$(env_get STORAGE_S3_ENDPOINT)" --only-show-errors \
    s3 cp "/backup/$file" "s3://$BACKUP_S3_BUCKET/db/$file"
fi
echo "Copia hecha: $dir/$file"
