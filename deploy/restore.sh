#!/usr/bin/env bash
# On the server, as root: replace the database with a backup. The replaced database is kept beside it.
# Usage: sudo bash restore.sh /var/lib/reworks/backups/reworks-....sqlite
set -euo pipefail
root=${REWORKS_ROOT:-}
backup=$(realpath "${1:?Usage: restore.sh BACKUP}")
as_app() {
  systemd-run --quiet --wait --pipe --collect --uid=reworks --gid=reworks -p UMask=0077 \
    -p EnvironmentFile="$root/etc/reworks/app.env" --working-directory="$root/opt/reworks/current/backend" \
    "$root/opt/reworks/current/.venv/bin/python" -m "$@"
}
systemctl stop reworks
trap 'systemctl start reworks' EXIT
as_app eod.maintenance restore "$backup"
as_app alembic upgrade head
as_app eod.maintenance counts
