# Production web server (deploy/hetzner/docker-compose.yml): Caddy with the Angular build. Caddy serves the
# app, proxies /api to the backend and gets the HTTPS certificate by itself. Config: deploy/hetzner/Caddyfile.
FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx ng build

FROM caddy:2-alpine
# Links the image in GitHub's registry (GHCR) to the repository: without it the CI token can't publish it.
LABEL org.opencontainers.image.source="https://github.com/swiker16/adrifitt" \
      org.opencontainers.image.description="AdriFitt web (Caddy + Angular)"
COPY --from=build /src/dist/adrifit-frontend/browser /srv
