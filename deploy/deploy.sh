#!/usr/bin/env bash
# Build the committed code here, upload it, and activate it on the server.
# Usage: deploy/deploy.sh ubuntu@SERVER_IP
set -euo pipefail
target=${1:?Usage: deploy.sh USER@SERVER_IP}
cd "$(dirname "$0")/.."
[[ -z $(git status --porcelain) ]] || { echo "Commit or remove local changes first; releases are built from HEAD." >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
release=$(date -u +%Y%m%dT%H%M%SZ)-$(git rev-parse --short HEAD)

git archive HEAD | tar -x -C "$work"
(cd "$work/frontend" && npm ci --no-audit --no-fund && npm run build)
tar -czf "$work/$release.tar.gz" -C "$work" backend data deploy frontend/dist
scp "$work/$release.tar.gz" "$target:/tmp/"
ssh "$target" "tar -xzOf /tmp/$release.tar.gz deploy/activate.sh >/tmp/$release.sh && sudo bash /tmp/$release.sh /tmp/$release.tar.gz; status=\$?; rm -f /tmp/$release.sh /tmp/$release.tar.gz; exit \$status"
