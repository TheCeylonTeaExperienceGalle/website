#!/usr/bin/env bash
set -euo pipefail
: "${REVISION:?full commit SHA required}"
[[ "$REVISION" =~ ^[0-9a-f]{40}$ ]]
bash scripts/ci/install-scanner.sh trivy
trivy="$HOME/.local/bin/trivy"
# Fetch the advisory database now; scanner/download failures block the job.
"$trivy" image --download-db-only
scan_status=0
scan_image() {
  local report=$1 image=$2
  # Collect every image's findings, while retaining a failing release result.
  if ! "$trivy" image --scanners vuln --severity HIGH,CRITICAL --exit-code 1 --format json --output "$report" "$image"; then
    scan_status=1
  fi
}
for stage in deps builder; do
  docker build --target "$stage" -f apps/booking/Dockerfile -t "tcte-booking-$stage:$REVISION" .
  scan_image "booking-$stage-trivy.json" "tcte-booking-$stage:$REVISION"
done
docker build --target build -f infra/docker/website/Dockerfile -t "tcte-website-build:$REVISION" .
scan_image website-build-trivy.json "tcte-website-build:$REVISION"
docker build -f apps/booking/Dockerfile -t "tcte-booking:$REVISION" .
docker build -f infra/docker/website/Dockerfile -t "tcte-website:$REVISION" .
for image in "tcte-booking:$REVISION" "tcte-website:$REVISION"; do
  scan_image "${image%%:*}-trivy.json" "$image"
done
# PostgreSQL's rebuilt gosu compiler stage also stays in scan scope.
docker build --target tools -f infra/docker/postgres/Dockerfile -t "tcte-postgres-tools:$REVISION" .
scan_image postgres-tools-trivy.json "tcte-postgres-tools:$REVISION"
docker build -f infra/docker/postgres/Dockerfile -t "tcte-postgres:$REVISION" .
scan_image postgres-trivy.json "tcte-postgres:$REVISION"
docker build --target gateway -f infra/docker/website/Dockerfile -t "tcte-gateway:$REVISION" .
scan_image gateway-trivy.json "tcte-gateway:$REVISION"

exit "$scan_status"
