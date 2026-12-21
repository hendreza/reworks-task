#!/usr/bin/env bash
# Rehearse activate, failed release, rollback and restore on this machine, without root or AWS.
# Runs the real scripts under a temporary root. Only systemd and the two port numbers are stand-ins;
# Caddy, certificates, file ownership and the firewall are not exercised.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -d frontend/dist ]] || { echo "Build the frontend first: (cd frontend && npm ci && npm run build)" >&2; exit 1; }
work=$(mktemp -d)
root=$work/root
mkdir -p "$work/bin" "$root"/{etc/{reworks,systemd/system,caddy/enabled},usr/local/sbin,var/lib/reworks,opt/reworks/releases}
stop() { [[ ! -s $1 ]] || { kill "$(<"$1")" 2>/dev/null && while kill -0 "$(<"$1")" 2>/dev/null; do sleep 0.1; done; rm -f "$1"; }; }
trap 'stop "$work/app.pid"; stop "$work/preflight.pid"; rm -rf "$work"' EXIT
free_port() { python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'; }
app=$(free_port) spare=$(free_port)
printf 'REWORKS_OWNER=rehearsal\nREWORKS_DB=%s\n' "$root/var/lib/reworks/reworks.sqlite" >"$root/etc/reworks/app.env"

# systemd-run: load the environment file, change directory, run; --unit means "in the background".
cat >"$work/bin/systemd-run" <<STUB
#!/usr/bin/env bash
set -euo pipefail
unit=
while [[ \$1 == -* ]]; do
  case \$1 in
    -p) [[ \$2 != EnvironmentFile=* ]] || { set -a; . "\${2#*=}"; set +a; }; shift ;;
    --working-directory=*) cd "\${1#*=}" ;;
    --unit=*) unit=1 ;;
  esac
  shift
done
[[ \$unit ]] || exec "\$@"
"\${@/#8001/$spare}" >"$work/preflight.log" 2>&1 & echo \$! >"$work/preflight.pid"
STUB
cat >"$work/bin/systemctl" <<STUB
#!/usr/bin/env bash
set -euo pipefail
stop() { [[ ! -s \$1 ]] || { kill "\$(<"\$1")" 2>/dev/null && while kill -0 "\$(<"\$1")" 2>/dev/null; do sleep 0.1; done; rm -f "\$1"; }; }
case "\$*" in
  "stop reworks-preflight") stop "$work/preflight.pid" ;;
  "stop reworks") stop "$work/app.pid" ;;
  "restart reworks" | "start reworks")
    stop "$work/app.pid"
    set -a; . "$root/etc/reworks/app.env"; set +a
    cd "$root/opt/reworks/current/backend"
    ../.venv/bin/python -m uvicorn --factory eod.api:create_app --host 127.0.0.1 --port $app >"$work/app.log" 2>&1 & echo \$! >"$work/app.pid" ;;
esac
STUB
cat >"$work/bin/curl" <<STUB
#!/usr/bin/env bash
args=("\${@/127.0.0.1:8000/127.0.0.1:$app}")
exec $(command -v curl) "\${args[@]/127.0.0.1:8001/127.0.0.1:$spare}"
STUB
chmod +x "$work"/bin/*
export PATH="$work/bin:$PATH" REWORKS_ROOT=$root

api() { curl -fsS -H 'X-Reworks-Owner: rehearsal' "$@"; }
batches() { api http://127.0.0.1:8000/api/batches | python3 -c 'import json, sys; print(len(json.load(sys.stdin)["batches"]))'; }
add_sample() {
  python3 -c 'import json, sys, uuid; print(json.dumps({"text": open("data/sample-updates.txt", encoding="utf-8").read(), "format": "text",
    "report_date": sys.argv[1], "mode": "demo", "provider": "gemini", "request_key": str(uuid.uuid4())}))' "$1" |
    api -H 'Content-Type: application/json' --data-binary @- -o /dev/null http://127.0.0.1:8000/api/batches
}
release() { tar -czf "$work/$1.tar.gz" --exclude=.venv --exclude='.*_cache' --exclude=__pycache__ --exclude=.env --exclude='*.sqlite*' backend data deploy frontend/dist; }
current() { basename "$(readlink "$root/opt/reworks/current")"; }
expect() { [[ $2 == "$3" ]] || { echo "FAIL  $1: expected $3, got $2" >&2; exit 1; }; echo "ok    $1"; }

release r1; release r2
bash deploy/activate.sh "$work/r1.tar.gz"
add_sample 2026-01-05
expect "first release saves a batch" "$(batches)" 1
bash deploy/activate.sh "$work/r2.tar.gz"
expect "second release is live" "$(current)" r2
expect "data survives a redeploy" "$(batches)" 1
backup=$(ls "$root"/var/lib/reworks/backups/reworks-*.sqlite)
add_sample 2026-01-06

mkdir -p "$work/broken/backend"; tar -xzf "$work/r2.tar.gz" -C "$work/broken"
echo 'raise RuntimeError("broken release")' >>"$work/broken/backend/eod/api.py"
tar -czf "$work/r3.tar.gz" -C "$work/broken" backend data deploy frontend/dist
if bash deploy/activate.sh "$work/r3.tar.gz" 2>/dev/null; then echo "FAIL  a broken release was activated" >&2; exit 1; fi
expect "broken release is refused, r2 still live" "$(current)" r2
expect "r2 still serves after the refusal" "$(batches)" 2

bash deploy/rollback.sh
expect "rollback returns to r1" "$(current)" r1
expect "rollback keeps newer data" "$(batches)" 2
bash deploy/restore.sh "$backup"
curl -fsS --retry 30 --retry-delay 1 --retry-all-errors -o /dev/null http://127.0.0.1:8000/api/health 2>/dev/null
expect "restore returns to the backup" "$(batches)" 1
expect "the replaced database was kept" "$(find "$root/var/lib/reworks" -name '*.before-restore-*' | wc -l)" 1
echo "Rehearsal passed"
