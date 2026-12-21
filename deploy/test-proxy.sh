#!/usr/bin/env bash
# Test the password, identity and HTTPS rules in Caddyfile and https.caddy on this machine.
# Needs caddy on PATH and backend/.venv. Only paths and ports differ from production; a throwaway
# certificate authority stands in for Let's Encrypt.
set -uo pipefail
cd "$(dirname "$0")/.."
repo=$PWD work=$(mktemp -d) failed=0
trap 'kill $caddy $api 2>/dev/null; wait; rm -rf "$work"' EXIT
free_port() { python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'; }
http=$(free_port) https=$(free_port) app=$(free_port) admin=$(free_port)
mkdir -p "$work"/{enabled,certs,acme/.well-known/acme-challenge}
export XDG_DATA_HOME=$work XDG_CONFIG_HOME=$work REWORKS_DB=$work/app.sqlite
export REWORKS_PUBLIC_IP=127.0.0.1 REWORKS_OWNER=real-owner REWORKS_BASIC_USER=manager REWORKS_BASIC_HASH
REWORKS_BASIC_HASH=$(caddy hash-password --algorithm bcrypt --plaintext test-password)

openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=test" -keyout "$work/ca.key" -out "$work/ca.pem" 2>/dev/null
certificate() {
  openssl req -newkey rsa:2048 -nodes -subj "/CN=$1" -keyout "$work/certs/privkey.pem" -out "$work/csr" 2>/dev/null
  openssl x509 -req -in "$work/csr" -CA "$work/ca.pem" -CAkey "$work/ca.key" -CAcreateserial -days 1 \
    -extfile <(echo "subjectAltName=IP:127.0.0.1") -out "$work/certs/fullchain.pem" 2>/dev/null
}
certificate first
local_paths() {
  sed -e "s|/var/lib/reworks-acme|$work/acme|; s|/etc/reworks/certs|$work/certs|g; s|/opt/reworks/current|$repo|" \
    -e "s|127.0.0.1:8000|127.0.0.1:$app|; s|^\tauto_https off|&\n\thttp_port $http\n\thttps_port $https\n\tadmin localhost:$admin|" "$1"
}
local_paths deploy/Caddyfile >"$work/Caddyfile"
local_paths deploy/https.caddy >"$work/enabled/https.caddy"
(cd backend && exec .venv/bin/python tests/mock_server.py "$app" 0) >"$work/api.log" 2>&1 & api=$!
caddy run --config "$work/Caddyfile" >"$work/caddy.log" 2>&1 & caddy=$!
for url in "127.0.0.1:$app/api/health" "127.0.0.1:$http/"; do
  curl -s --retry 30 --retry-delay 1 --retry-all-errors -o /dev/null "http://$url"
done

is() { if [[ $2 == "$3" ]]; then echo "ok    $1"; else failed=1; echo "FAIL  $1: expected $3, got $2"; fi; }
code() { curl -s -o /dev/null -m 20 --cacert "$work/ca.pem" -w '%{http_code}' "$@"; }
subject() { echo | openssl s_client -connect "127.0.0.1:$https" 2>/dev/null | openssl x509 -noout -subject; }
site=https://127.0.0.1:$https signed_in=(-u manager:test-password) forged=(-H 'X-Reworks-Owner: attacker')
new_batch=(-H 'Content-Type: application/json' -d '{"text":"private row","format":"text","report_date":"2026-01-05",
  "mode":"demo","provider":"gemini","request_key":"0b8f5a58-4a4c-4b57-9b0d-0d8a3c1e2f11"}')

for path in / /favicon.svg /api/batches /api/health; do is "$path needs a password" "$(code "$site$path")" 401; done
is "a forged identity is no substitute" "$(code -H 'X-Reworks-Owner: real-owner' "$site/api/batches")" 401
is "a wrong password is refused" "$(code -u manager:wrong "$site/api/batches")" 401
is "the page opens with the password" "$(code "${signed_in[@]}" "$site/")" 200
is "a write works with a forged identity" "$(code "${signed_in[@]}" "${forged[@]}" -H "Origin: $site" "${new_batch[@]}" "$site/api/batches")" 201
is "and is saved under the real owner" "$(python3 -c 'import sqlite3, sys
print(*{r[0] for r in sqlite3.connect(sys.argv[1]).execute("SELECT owner FROM batches")})' "$REWORKS_DB")" real-owner
is "another site cannot write" "$(code "${signed_in[@]}" -H 'Origin: https://evil.example' "${new_batch[@]}" "$site/api/batches")" 403
is "HTTP only redirects" "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "http://127.0.0.1:$http/api/batches")" "308 https://127.0.0.1/api/batches"
echo proof >"$work/acme/.well-known/acme-challenge/token"
is "certificate challenges are open" "$(curl -s "http://127.0.0.1:$http/.well-known/acme-challenge/token")" proof
is "other host names get nothing" "$(curl -s --cacert "$work/ca.pem" -H 'Host: other.example' -H 'X-Reworks-Owner: real-owner' "$site/api/batches" | wc -c)" 0
certificate renewed
caddy reload --config "$work/Caddyfile" --address "localhost:$admin" --force >/dev/null 2>&1
sleep 1
is "a reload serves the renewed certificate" "$(subject)" "subject=CN=renewed"
is "logs hold no updates or passwords" "$(cat "$work/caddy.log" "$work/api.log" | grep -ci 'private row\|test-password\|authorization')" 0
exit $failed
