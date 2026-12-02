#!/usr/bin/env bash
# Shared helpers of the deploy scripts (sourced, not run).
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$DEPLOY_DIR/.env"
COMPOSE=(docker compose --project-directory "$DEPLOY_DIR" -f "$DEPLOY_DIR/docker-compose.yml")

log()  { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m OK\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m !!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

[[ -f "$ENV_FILE" ]] || die "Falta $ENV_FILE (cópialo de .env.example y rellénalo)."

# Images of the commit that is checked out (GitHub Actions builds one per commit of main), so code,
# compose file and images always match. Every script uses the same ones.
IMAGE_TAG="${IMAGE_TAG:-$(git -C "$DEPLOY_DIR/.." rev-parse HEAD 2>/dev/null || echo latest)}"
export IMAGE_TAG

# Value of KEY in deploy/.env, without running the file (values have spaces and < >).
env_get() {
  local line
  line="$(grep -E "^[[:space:]]*$1=" "$ENV_FILE" | tail -n 1 || true)"
  line="${line#*=}"
  line="${line%$'\r'}"
  if [[ "$line" =~ ^\"(.*)\"$ || "$line" =~ ^\'(.*)\'$ ]]; then line="${BASH_REMATCH[1]}"; fi
  printf '%s' "$line"
}

require_env() {
  local missing=()
  for k in "$@"; do [[ -n "$(env_get "$k")" ]] || missing+=("$k"); done
  ((${#missing[@]} == 0)) || die "Faltan en deploy/.env: ${missing[*]}"
}

# rclone (in Docker, nothing to install) against Hetzner Object Storage as remote "hz:".
# Extra docker options before "--", rclone arguments after it.
rclone_hz() {
  local docker_opts=()
  while (($#)) && [[ "$1" != "--" ]]; do docker_opts+=("$1"); shift; done
  [[ "${1:-}" == "--" ]] && shift
  local provider; provider="$(env_get RCLONE_PROVIDER)"
  docker run --rm --network "${RCLONE_NETWORK:-host}" "${docker_opts[@]}" \
    -e RCLONE_CONFIG_HZ_TYPE=s3 \
    -e RCLONE_CONFIG_HZ_PROVIDER="${provider:-Other}" \
    -e RCLONE_CONFIG_HZ_ENDPOINT="$(env_get STORAGE_S3_ENDPOINT)" \
    -e RCLONE_CONFIG_HZ_REGION="$(env_get STORAGE_S3_REGION)" \
    -e RCLONE_CONFIG_HZ_ACCESS_KEY_ID="$(env_get AWS_ACCESS_KEY_ID)" \
    -e RCLONE_CONFIG_HZ_SECRET_ACCESS_KEY="$(env_get AWS_SECRET_ACCESS_KEY)" \
    -e RCLONE_CONFIG_HZ_FORCE_PATH_STYLE="$( [[ "$(env_get STORAGE_S3_PATH_STYLE)" == true ]] && echo true || echo false )" \
    -e RCLONE_CONFIG_HZ_NO_CHECK_BUCKET=true \
    rclone/rclone:1 "$@"
}

# Fails with a clear message when a bucket does not exist or the S3 keys are wrong.
require_bucket() {
  rclone_hz -- lsf "hz:$1" --max-depth 1 --files-only >/dev/null 2>&1 \
    || die "No puedo entrar en el bucket '$1' ($(env_get STORAGE_S3_ENDPOINT)): créalo en la consola de Hetzner o revisa AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY."
}

# Waits until the backend container reports healthy (the first start loads the food catalog).
wait_backend_healthy() {
  local limit="${1:-900}" waited=0 state id
  id="$("${COMPOSE[@]}" ps -q backend)"
  [[ -n "$id" ]] || die "El contenedor del backend no está creado."
  while ((waited < limit)); do
    state="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id")"
    case "$state" in
      healthy) ok "Backend funcionando (${waited}s)"; return 0 ;;
      exited|dead) "${COMPOSE[@]}" logs --tail 60 backend; die "El backend se ha parado al arrancar (log arriba)." ;;
    esac
    sleep 5; waited=$((waited + 5))
    ((waited % 60 == 0)) && log "Esperando al backend… ${waited}s ($state)"
  done
  "${COMPOSE[@]}" logs --tail 60 backend
  die "El backend no responde tras ${limit}s (log arriba)."
}
