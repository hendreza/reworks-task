#!/usr/bin/env bash
# On the server, as root: install a release, prove it works, then switch to it.
# The database is backed up first and never replaced. REWORKS_ROOT is only for deploy/rehearse.sh.
set -euo pipefail
root=${REWORKS_ROOT:-}
artifact=${1:?Usage: activate.sh RELEASE.tar.gz}
base=$root/opt/reworks
id=$(basename "$artifact" .tar.gz)
dir=$base/releases/$id
[[ ! -e $dir ]] || { echo "Release $id already exists" >&2; exit 1; }

# Runs a command from the new release as the app user, with the app's settings.
as_app() {
  systemd-run --quiet --wait --pipe --collect --uid=reworks --gid=reworks -p UMask=0077 \
    -p EnvironmentFile="$root/etc/reworks/app.env" --working-directory="$dir/backend" "$dir/.venv/bin/python" -m "$@"
}
healthy() { curl -fsS --retry 30 --retry-delay 1 --retry-all-errors --max-time 5 "http://127.0.0.1:$1/api/health" >/dev/null 2>&1; }
switch_to() { ln -s "$1" "$base/current.new" && mv -T "$base/current.new" "$base/current"; }

activated=
trap '[[ $activated ]] || rm -rf "$dir"' EXIT
mkdir -p "$dir"
tar -xzf "$artifact" -C "$dir" --no-same-owner
python3 -m venv "$dir/.venv"
"$dir/.venv/bin/pip" install --quiet --disable-pip-version-check --only-binary=:all: --require-hashes -r "$dir/backend/requirements.lock"
chmod -R go+rX "$dir"

as_app eod.maintenance check-config
if [[ -e $root/var/lib/reworks/reworks.sqlite ]]; then
  as_app eod.maintenance backup --dir "$root/var/lib/reworks/backups" --keep 7
fi
as_app alembic upgrade head

# The new release must answer on a spare port before it takes over.
systemd-run --quiet --collect --unit=reworks-preflight --uid=reworks --gid=reworks -p UMask=0077 \
  -p EnvironmentFile="$root/etc/reworks/app.env" --working-directory="$dir/backend" \
  "$dir/.venv/bin/python" -m uvicorn --factory eod.api:create_app --host 127.0.0.1 --port 8001
if healthy 8001; then preflight=ok; else preflight=failed; fi
systemctl stop reworks-preflight || true
[[ $preflight == ok ]] || { echo "Release $id failed its health check; nothing was switched" >&2; exit 1; }

old=$(readlink "$base/current" || true)
install -m 0644 "$dir"/deploy/reworks.service "$dir"/deploy/reworks-backup.{service,timer} "$root/etc/systemd/system/"
install -m 0644 "$dir/deploy/Caddyfile" "$root/etc/caddy/Caddyfile"
install -m 0755 "$dir/deploy/cert-hook.sh" "$root/usr/local/sbin/reworks-cert-hook"
systemctl daemon-reload
switch_to "$dir"
activated=1
systemctl enable --quiet reworks caddy
systemctl restart reworks
if ! healthy 8000; then
  echo "Release $id failed after the switch" >&2
  if [[ $old ]]; then switch_to "$old" && systemctl restart reworks && echo "Returned to $(basename "$old")" >&2; fi
  exit 1
fi
[[ -z $old ]] || ln -sfn "$old" "$base/previous"
systemctl enable --quiet --now reworks-backup.timer
if [[ -e $root/etc/letsencrypt/live/reworks/fullchain.pem ]]; then
  "$root/usr/local/sbin/reworks-cert-hook"  # Also installs this release's HTTPS configuration.
else
  systemctl restart caddy
fi

# Keep the current and previous releases, plus the newest of the rest.
find "$base/releases" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort -r |
  { grep -vxF -e "$id" -e "$(basename "${old:-none}")" || true; } | tail -n +2 | while read -r stale; do rm -rf "${base:?}/releases/$stale"; done
echo "Release $id is live"
