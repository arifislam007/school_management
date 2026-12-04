# Build context: repository root (see infra/docker-compose.yml)
FROM node:20-bookworm-slim AS base
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app

# ---------- build ----------
FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
# The Prisma schema is needed by the postinstall `prisma generate`.
COPY apps/api/prisma apps/api/prisma
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@school/api..."
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @school/shared build && pnpm --filter @school/api build

# ---------- runtime ----------
FROM base AS runtime
# Chromium renders the printable PDFs (result cards, tabulation sheets); Noto fonts cover Bangla.
RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium fonts-noto-core fonts-noto-ui-core \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    PDF_CHROMIUM_PATH=/usr/bin/chromium
COPY --from=build /app /app
WORKDIR /app/apps/api
RUN mkdir -p storage && chown -R node:node storage \
  && chmod +x docker-entrypoint.sh
USER node
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["./docker-entrypoint.sh"]
