#!/usr/bin/env bash
# Actualiza la app a la última versión de main: baja los ficheros de despliegue, descarga las imágenes que
# GitHub Actions publica en GHCR y reinicia lo que haya cambiado. La base de datos se migra sola al arrancar el
# backend (Flyway). Uso: ./deploy.sh  (o IMAGE_TAG=<sha del commit> ./deploy.sh para volver a una versión anterior)
set -euo pipefail
cd "$(dirname "$0")"
git -C ../.. pull --ff-only
docker compose pull
docker compose up -d --no-build
docker image prune -f > /dev/null
docker compose ps
