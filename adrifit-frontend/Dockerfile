# Production web server (deploy/hetzner/docker-compose.yml): Caddy with the Angular build. Caddy serves the
# app, proxies /api to the backend and gets the HTTPS certificate by itself. Config: deploy/hetzner/Caddyfile.
FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx ng build

FROM caddy:2-alpine
COPY --from=build /src/dist/adrifit-frontend/browser /srv
