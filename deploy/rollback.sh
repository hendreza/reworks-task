#!/usr/bin/env bash
# On the server, as root: return to the previous application release. The database is not touched.
set -euo pipefail
base=${REWORKS_ROOT:-}/opt/reworks
from=$(readlink "$base/current")
to=$(readlink "$base/previous") || { echo "There is no previous release" >&2; exit 1; }
[[ -d $to ]] || { echo "The previous release is missing: $to" >&2; exit 1; }
ln -s "$to" "$base/current.new" && mv -T "$base/current.new" "$base/current"
ln -sfn "$from" "$base/previous"
systemctl restart reworks
curl -fsS --retry 30 --retry-delay 1 --retry-all-errors --max-time 5 http://127.0.0.1:8000/api/health >/dev/null
echo "Rolled back from $(basename "$from") to $(basename "$to")"
