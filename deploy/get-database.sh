#!/usr/bin/env bash
# Copy the live database to database/live.sqlite, to look at. Nothing on the server changes.
# Usage: deploy/get-database.sh [SSH OPTIONS] ubuntu@SERVER_IP
set -euo pipefail
: "${1:?Usage: get-database.sh [SSH OPTIONS] USER@SERVER_IP}"
cd "$(dirname "$0")/.."
umask 077
copy=database/live.sqlite
trap 'rm -f "$copy.partial"' EXIT
# The app's own backup command makes a consistent copy while the app is writing.
ssh "$@" 'sudo -u reworks bash -s' >"$copy.partial" <<'REMOTE'
set -euo pipefail
folder=$(mktemp -d)
trap 'rm -rf "$folder"' EXIT
cd /opt/reworks/current/backend
REWORKS_DB=/var/lib/reworks/reworks.sqlite ../.venv/bin/python -m eod.maintenance backup --dir "$folder" >/dev/null
cat "$folder"/reworks-*.sqlite
REMOTE
mv "$copy.partial" "$copy"
echo "Saved $PWD/$copy"
