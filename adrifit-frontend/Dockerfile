# syntax=docker/dockerfile:1.7
# AdriFitt web: the Angular app built here and served by Caddy, which also gets the HTTPS certificate
# (Let's Encrypt) and passes /api to the backend. The Caddyfile comes from deploy/ (mounted by the
# compose file), so changing it doesn't need a new build.

FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
# The build peaks at ~1.5 GB: capped so it fits next to the running app on a 4 GB server.
ENV NODE_OPTIONS=--max-old-space-size=1536 \
    NG_CLI_ANALYTICS=false
RUN npx ng build

FROM caddy:2-alpine
COPY --from=build /src/dist/adrifit-frontend/browser /srv
