# Build context: repo root (see docker-compose.yml)
FROM node:24-bookworm-slim AS deps
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY apps/website/package.json ./apps/website/
COPY apps/booking/package.json ./apps/booking/
RUN npm ci

FROM node:24-bookworm-slim AS builder
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY apps/booking ./apps/booking
COPY apps/website/package.json ./apps/website/package.json

# Build-time placeholders only. Runtime secrets come from compose/.env.docker.
ARG DATABASE_URL=postgresql://tcte:tcte@127.0.0.1:5432/tcte_booking?schema=public
ARG JWT_ACCESS_SECRET=build_time_jwt_access_secret_32chars_min
ARG JWT_REFRESH_SECRET=build_time_jwt_refresh_secret_32chars_min
ENV DATABASE_URL=$DATABASE_URL
ENV DIRECT_URL=$DATABASE_URL
ENV JWT_ACCESS_SECRET=$JWT_ACCESS_SECRET
ENV JWT_REFRESH_SECRET=$JWT_REFRESH_SECRET

WORKDIR /app/apps/booking
RUN npx prisma generate && npm run build

FROM node:24-bookworm-slim AS runner
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

COPY package.json package-lock.json ./
COPY apps/website/package.json ./apps/website/
COPY apps/booking/package.json ./apps/booking/
# Include devDependencies so `prisma migrate deploy` / seed have the CLI at runtime.
RUN npm ci --include=dev

COPY --from=builder /app/apps/booking/.next ./apps/booking/.next
COPY --from=builder /app/apps/booking/public ./apps/booking/public
COPY --from=builder /app/apps/booking/generated ./apps/booking/generated
COPY --from=builder /app/apps/booking/prisma ./apps/booking/prisma
COPY --from=builder /app/apps/booking/prisma.config.mjs ./apps/booking/prisma.config.mjs
COPY --from=builder /app/apps/booking/server.js ./apps/booking/server.js
COPY --from=builder /app/apps/booking/next.config.mjs ./apps/booking/next.config.mjs
COPY --from=builder /app/apps/booking/proxy.js ./apps/booking/proxy.js
COPY --from=builder /app/apps/booking/lib ./apps/booking/lib
COPY --from=builder /app/apps/booking/app ./apps/booking/app
COPY --from=builder /app/apps/booking/components ./apps/booking/components
COPY --from=builder /app/apps/booking/jsconfig.json ./apps/booking/jsconfig.json
COPY --from=builder /app/apps/booking/package.json ./apps/booking/package.json

COPY apps/booking/docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh

WORKDIR /app/apps/booking

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=5 \
  CMD curl -fsS http://127.0.0.1:3000/login >/dev/null || exit 1

ENTRYPOINT ["/docker-entrypoint.sh"]
