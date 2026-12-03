# syntax=docker/dockerfile:1.7
#
# Imágenes de producción de Runvista (multi-arquitectura: linux/arm64 y linux/amd64).
# El contexto de build es la raíz del monorepo:
#
#   docker build -f infra/production/Dockerfile --target api .
#
# Targets:
#   api      Fastify API (solo dependencias de producción, usuario sin privilegios).
#   migrate  Prisma CLI + migraciones, para `prisma migrate deploy` (one-shot).
#   web      Caddy con la SPA compilada: sirve el frontend y hace proxy de /api.

ARG NODE_IMAGE=node:22.19.0-bookworm-slim
ARG CADDY_IMAGE=caddy:2.10-alpine

# ---------------------------------------------------------------------------
# base: Node + pnpm fijado por `packageManager` del package.json raíz.
# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS base

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    CI=true

RUN corepack enable

WORKDIR /repo

# ---------------------------------------------------------------------------
# deps: descarga del store a partir del lockfile solamente (capa cacheable).
# ---------------------------------------------------------------------------
FROM base AS deps

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack install

RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm fetch --frozen-lockfile

# ---------------------------------------------------------------------------
# build: instala offline, compila paquetes compartidos, API y web.
# ---------------------------------------------------------------------------
FROM deps AS build

COPY . .

RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --offline

# Paquetes compartidos -> Prisma Client + API -> typecheck de UI + SPA.
RUN pnpm run build:packages \
 && pnpm --filter @runvista/api run build \
 && pnpm run typecheck \
 && pnpm --filter @runvista/web run build

# Árbol autocontenido de la API con dependencias de producción únicamente.
# `deploy` resuelve metadata de todo el workspace, que `fetch` no cachea: no usa --offline,
# pero los tarballs salen del store ya poblado.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @runvista/api deploy --prod --legacy /out/api

# Árbol para migraciones: incluye la CLI de Prisma (devDependency).
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @runvista/api deploy --legacy /out/migrate

# ---------------------------------------------------------------------------
# api: runtime mínimo.
# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS api

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3211

WORKDIR /app

COPY --from=build --chown=root:root /out/api/package.json ./package.json
COPY --from=build --chown=root:root /out/api/node_modules ./node_modules
COPY --from=build --chown=root:root /repo/apps/api/dist ./dist

# El código queda en propiedad de root y en solo lectura para el proceso.
USER node

EXPOSE 3211

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3211)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

STOPSIGNAL SIGTERM

CMD ["node", "dist/server.js"]

# ---------------------------------------------------------------------------
# migrate: aplica las migraciones pendientes y termina.
# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS migrate

# El schema engine de Prisma necesita OpenSSL.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production

WORKDIR /app

COPY --from=build /out/migrate/package.json ./package.json
COPY --from=build /out/migrate/node_modules ./node_modules
COPY --from=build /repo/apps/api/prisma ./prisma
COPY --from=build /repo/apps/api/prisma7.config.ts ./prisma7.config.ts

# Descarga el schema engine de la arquitectura de destino durante el build, para que
# la migración no dependa de Internet al desplegar.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build \
    node_modules/.bin/prisma version --config prisma7.config.ts \
 && chown -R root:root /app

USER node

CMD ["node_modules/.bin/prisma", "migrate", "deploy", "--config", "prisma7.config.ts"]

# ---------------------------------------------------------------------------
# web: Caddy + SPA estática.
# ---------------------------------------------------------------------------
FROM ${CADDY_IMAGE} AS web

COPY infra/production/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
