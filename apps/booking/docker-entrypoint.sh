#!/bin/sh
set -eu

echo "[booking] waiting for database..."
i=0
until node -e "
const { Client } = require('pg');
const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) process.exit(1);
const client = new Client({ connectionString: url });
client.connect()
  .then(() => client.end())
  .then(() => process.exit(0))
  .catch(() => process.exit(1));
" 2>/dev/null; do
  i=$((i + 1))
  if [ "$i" -ge 60 ]; then
    echo "[booking] database not reachable after 60 attempts" >&2
    exit 1
  fi
  sleep 2
done

prisma_cli=/app/node_modules/.bin/prisma
if [ ! -x "$prisma_cli" ]; then
  echo "[booking] prisma CLI is missing from the image" >&2
  exit 1
fi

echo "[booking] applying migrations..."
"$prisma_cli" migrate deploy

if [ "${ALLOW_SEED:-false}" = "true" ]; then
  echo "[booking] seeding database (ALLOW_SEED=true)..."
  "$prisma_cli" db seed
fi

echo "[booking] starting server on ${HOSTNAME:-0.0.0.0}:${PORT:-3000}"
exec node server.js
