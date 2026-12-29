#!/usr/bin/env bash
set -euo pipefail
: "${REVISION:?required}"
work=$(mktemp -d)
cp docker-compose.production.yml "$work/compose.yml"
cp infra/docker/gateway/nginx.conf "$work/gateway.conf"
export TCTE_ENV_FILE="$work/env"
export TCTE_PG_VOLUME="tcte-ci-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
export POSTGRES_USER=tcte_ci POSTGRES_DB=tcte_ci POSTGRES_PASSWORD=ci_only_password
export HOST_PORT=18080 GATEWAY_BIND=127.0.0.1
cat > "$TCTE_ENV_FILE" <<'ENV'
JWT_ACCESS_SECRET=ci-only-access-secret-not-for-production-000
JWT_REFRESH_SECRET=ci-only-refresh-secret-not-for-production-000
JWT_ACCESS_EXPIRY=15m
JWT_REFRESH_EXPIRY=7d
PAYHERE_ENABLED=false
ENV
compose=(docker compose -p "tcte-ci-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT" -f "$work/compose.yml")
cleanup() {
  "${compose[@]}" down -v --remove-orphans
  rm -rf "$work"
}
trap cleanup EXIT
"${compose[@]}" up -d --wait --wait-timeout 240
for path in / /book /login /api/public/locations; do
  curl --fail --silent --show-error "http://127.0.0.1:18080$path" -o /dev/null
done
# Anonymous callers cannot write protected records.
code=$(curl --silent --output /dev/null --write-out '%{http_code}' http://127.0.0.1:18080/api/users)
[[ "$code" == 401 || "$code" == 403 ]]
