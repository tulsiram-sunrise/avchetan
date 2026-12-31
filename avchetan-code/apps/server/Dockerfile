# Avchetan server. Build from avchetan-code/:
#   docker build -f apps/server/Dockerfile -t avchetan-server .
# Runs on Postgres (DB_DRIVER=postgres, DATABASE_URL) or on PGlite in /data (DB_DRIVER=pglite).

FROM node:24.22.3-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS build
WORKDIR /repo
RUN corepack enable
# Manifests first, so the install layer is reused until a dependency changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY tooling/tsconfig.base.json tooling/
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
COPY packages/sync/package.json packages/sync/
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
# No scripts: the root `prepare` installs git hooks, and esbuild's binary arrives as a package.
RUN pnpm install --frozen-lockfile --ignore-scripts --filter @avchetan/server...
COPY packages/shared packages/shared
COPY packages/db packages/db
COPY packages/sync packages/sync
COPY packages/core packages/core
COPY apps/server apps/server
RUN pnpm --filter @avchetan/server build \
  && mkdir -p /out/node_modules/@electric-sql \
  && cp apps/server/dist/server.mjs apps/server/dist/server.mjs.map /out/ \
  && cp -rL apps/server/node_modules/@electric-sql/pglite apps/server/node_modules/@electric-sql/pglite-pgvector /out/node_modules/@electric-sql/

FROM node:24.22.3-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530
ENV NODE_ENV=production \
  PGLITE_DATA_DIR=/data \
  BACKUP_DIR=/backups \
  SYNC_TOKEN_FILE=/secrets/sync-token.txt \
  HUB_SECRET_KEY_FILE=/secrets/hub-secret-key.txt \
  HUB_DATA_KEY_FILE=/secrets/hub-data-key.txt \
  PORT=8787 \
  BIND_HOST=0.0.0.0
WORKDIR /app
# pg_dump for the Cloud server's encrypted daily backups (security spec §10). Debian has only an
# older major, and pg_dump can't dump a newer server, so it comes from the PostgreSQL project's
# own repository (its signing key ships in postgresql-common), matching deploy/cloud's pg18.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates postgresql-common \
  && /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y \
  && apt-get install -y --no-install-recommends postgresql-client-18 \
  && rm -rf /var/lib/apt/lists/*
COPY --from=build /out ./
RUN mkdir /data /backups /secrets /device \
  && chown node:node /data /backups /secrets /device && chmod 700 /secrets
# /secrets holds what the server made itself: a token, the hub's key, and the key of a PGlite hub's
# encrypted files (ADR-0045). They are kept out of /data, whose copies and snapshots travel. /device holds the server device's copy when SERVER_DEVICE_FILE points there
# (the Compose files do); it is rebuilt from the hub, so it is never backed up.
VOLUME ["/data", "/backups", "/secrets", "/device"]
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/v2/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "--enable-source-maps", "server.mjs"]
