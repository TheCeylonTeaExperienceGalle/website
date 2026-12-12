# Build context: repo root
FROM node:24-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/website/package.json ./apps/website/
COPY apps/booking/package.json ./apps/booking/
RUN npm ci

COPY apps/website ./apps/website

ARG VITE_BOOKING_URL=/book
ENV VITE_BOOKING_URL=$VITE_BOOKING_URL

WORKDIR /app/apps/website
RUN npm run build

FROM nginx:1.27-alpine
COPY infra/docker/website/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/website/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=5 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
