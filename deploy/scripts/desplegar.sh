#!/usr/bin/env bash
# Deploys AdriFitt (latest code of the branch) on the server:
#   deploy/scripts/desplegar.sh              → git pull + build + restart
#   deploy/scripts/desplegar.sh --sin-pull   → the code as it is (no git pull)
#   deploy/scripts/desplegar.sh --sin-construir → only restart with the current images (after editing .env)
# Before restarting it backs up the database (migrations change it), and it waits until the backend
# answers. If it does not, the old containers are gone but the data is intact: fix and run it again.
source "$(dirname "$0")/lib.sh"

pull=true; build=true
for arg in "$@"; do
  case "$arg" in
    --sin-pull) pull=false ;;
    --sin-construir) pull=false; build=false ;;
    *) die "Opción desconocida: $arg (usa --sin-pull o --sin-construir)" ;;
  esac
done

require_env DOMAIN ACME_EMAIL DB_PASSWORD JWT_SECRET PUBLIC_URL WEBAUTHN_RP_ID
if [[ "$(env_get SPRING_PROFILES_ACTIVE)" == *s3* ]]; then
  require_env STORAGE_S3_BUCKET STORAGE_S3_ENDPOINT STORAGE_S3_REGION AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
fi
if [[ "$(env_get SPRING_PROFILES_ACTIVE)" == *s3* ]]; then require_bucket "$(env_get STORAGE_S3_BUCKET)"; fi
if [[ -n "$(env_get BACKUP_PASSPHRASE)" ]]; then require_bucket "$(env_get BACKUP_BUCKET)"; fi
[[ "$(env_get MAIL_MODE)" == "smtp" ]] || warn "MAIL_MODE no es smtp: los emails no se enviarán (solo se guardan en la app)."
[[ -n "$(env_get LEGAL_OWNER_NAME)" ]] || warn "Faltan los datos LEGAL_* del responsable: las páginas legales lo avisarán."
[[ -n "$(env_get BACKUP_PASSPHRASE)" ]] || warn "Sin BACKUP_PASSPHRASE no hay copias de seguridad."
[[ "$(stat -c %a "$ENV_FILE")" == 600 ]] || { chmod 600 "$ENV_FILE"; ok "Permisos de deploy/.env: solo tu usuario"; }

if $pull; then
  log "Actualizando el código"
  git -C "$DEPLOY_DIR/.." pull --ff-only
fi
log "Versión: $(git -C "$DEPLOY_DIR/.." log -1 --format='%h %s (%cd)' --date=format:'%d/%m %H:%M')"

if [[ -n "$("${COMPOSE[@]}" ps -q --status running db 2>/dev/null)" && -n "$(env_get BACKUP_PASSPHRASE)" ]]; then
  log "Copia de la base de datos antes de desplegar"
  "$(dirname "$0")/backup.sh" --solo-bd
fi

if $build; then
  log "Construyendo (la primera vez tarda unos minutos)"
  "${COMPOSE[@]}" build --pull
fi
log "Arrancando"
"${COMPOSE[@]}" up -d --remove-orphans
wait_backend_healthy

# Old images and build cache older than a month: the 80 GB disk stays clean.
docker image prune -f >/dev/null
docker builder prune -f --filter until=720h >/dev/null || true
"${COMPOSE[@]}" ps
ok "Desplegado: $(env_get PUBLIC_URL)"
