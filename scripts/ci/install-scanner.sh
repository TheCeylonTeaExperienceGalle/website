#!/usr/bin/env bash
set -euo pipefail
case "${1:-}" in
  gitleaks)
    url=https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz
    digest=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb ;;
  trivy)
    url=https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_Linux-64bit.tar.gz
    digest=c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6 ;;
  actionlint)
    url=https://github.com/rhysd/actionlint/releases/download/v1.7.12/actionlint_1.7.12_linux_amd64.tar.gz
    digest=8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8 ;;
  *) echo 'Unknown scanner' >&2; exit 1 ;;
esac
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl --fail --silent --show-error --location --retry 3 "$url" -o "$work/scanner.tgz"
printf '%s  %s\n' "$digest" "$work/scanner.tgz" | sha256sum --check --status
tar -xzf "$work/scanner.tgz" -C "$work" "$1"
mkdir -p "${SCANNER_BIN:-$HOME/.local/bin}"
install -m 0755 "$work/$1" "${SCANNER_BIN:-$HOME/.local/bin}/$1"
