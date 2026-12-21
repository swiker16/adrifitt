#!/usr/bin/env bash
# Actualiza la app a la última versión de main: baja el código, reconstruye las imágenes y reinicia lo que
# haya cambiado. La base de datos se migra sola al arrancar el backend (Flyway). Uso: ./deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
git -C ../.. pull --ff-only
docker compose build --pull
docker compose up -d
docker image prune -f > /dev/null
docker compose ps
