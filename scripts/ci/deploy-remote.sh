#!/usr/bin/env bash
set -euo pipefail
# Runs on the EC2 host inside the verified release directory.
TCTE_ROOT=${TCTE_ROOT:-/opt/tcte}
exec 9>"$TCTE_ROOT/deploy.lock"
flock -n 9 || { echo "Another deployment holds the host lock" >&2; exit 1; }
[[ "$(cat revision)" =~ ^[0-9a-f]{40}$ ]]
export REVISION
REVISION=$(cat revision)
sha256sum --check --status SHA256SUMS
export TCTE_ENV_FILE="$TCTE_ROOT/.env.production"
[[ -f "$TCTE_ENV_FILE" ]]
# Keep the env file out of the release archive and logs.
chmod 600 "$TCTE_ENV_FILE"
compose=(docker compose --env-file "$TCTE_ENV_FILE" -f compose.yml)
[[ "${1:-deploy}" == deploy || "${1:-}" == rollback ]]
"${compose[@]}" config --quiet
docker load --input images.tar.gz
"${compose[@]}" up -d --wait --wait-timeout 120 postgres
mkdir -p "$TCTE_ROOT/backups"
chmod 700 "$TCTE_ROOT/backups"
# A failed backup blocks deployment. Migrations run once at booking startup.
"${compose[@]}" exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$TCTE_ROOT/backups/$REVISION-$(date -u +%Y%m%dT%H%M%SZ).dump"
previous=$(readlink -f "$TCTE_ROOT/current" || true)
if ! "${compose[@]}" up -d --no-build --wait --wait-timeout 300; then
  echo 'Deployment failed; attempting previous app release. Database is not rolled back.' >&2
  if [[ -n "$previous" && "$previous" != "$PWD" && -f "$previous/revision" ]]; then
    old_revision=$(cat "$previous/revision")
    (cd "$previous" && REVISION="$old_revision" docker compose --env-file "$TCTE_ENV_FILE" -f compose.yml up -d --no-build --wait --wait-timeout 300)
  fi
  exit 1
fi
if [[ -n "$previous" && "$previous" != "$PWD" ]]; then ln -sfn "$previous" "$TCTE_ROOT/previous"; fi
ln -sfn "$PWD" "$TCTE_ROOT/current"
printf 'Deployed %s\n' "$REVISION"
