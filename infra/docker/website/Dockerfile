# Build context: repo root
# The builder is scanned too, so it uses the same Alpine Node base and drops npm
# after the production build. The runtime images stay on patched nginx Alpine.
FROM node:24.24.0-alpine3.24@sha256:0a86784c21bbebb1d901d01fcfb06659da580c0d7e81a712d93e4fa2fb3a89f0 AS build
WORKDIR /app

RUN apk upgrade --no-cache \
  && apk add --no-cache libc6-compat

COPY package.json package-lock.json ./
COPY apps/website/package.json ./apps/website/
COPY apps/booking/package.json ./apps/booking/
RUN npm ci

COPY apps/website ./apps/website

ARG VITE_BOOKING_URL=/book
ENV VITE_BOOKING_URL=$VITE_BOOKING_URL

WORKDIR /app/apps/website
RUN npm run build \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

FROM nginx:stable-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce AS web-server
# Apply Alpine's fixes for CVE-2026-140044, CVE-2026-38754 and CVE-2025-60876.
RUN apk add --no-cache --upgrade \
  'busybox>=1.37.0-r35' 'busybox-binsh>=1.37.0-r35' 'ssl_client>=1.37.0-r35'

FROM web-server AS gateway
COPY infra/docker/gateway/nginx.conf /etc/nginx/conf.d/default.conf
HEALTHCHECK --interval=30s --timeout=5s --retries=5 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1

FROM web-server AS website
COPY infra/docker/website/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/website/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=5 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
