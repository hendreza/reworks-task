#!/usr/bin/env bash
# On the server, as root: one-look health check. Exits non-zero if anything needs attention.
set -uo pipefail
# shellcheck source=/dev/null
. /etc/reworks/caddy.env
bad=0
check() { if "${@:2}" >/dev/null 2>&1; then echo "ok    $1"; else echo "FAIL  $1"; bad=1; fi; }
check "API answers on loopback" curl -fsS --max-time 5 http://127.0.0.1:8000/api/health
check "Caddy is running" systemctl is-active caddy
check "last backup succeeded" bash -c '! systemctl is-failed reworks-backup.service'
check "backup is under 26 hours old" bash -c '[[ $(find /var/lib/reworks/backups -name "reworks-*.sqlite" -mmin -1560) ]]'
check "certificate renewal is scheduled" systemctl is-active snap.certbot.renew.timer
# The certificate lasts about 160 hours. Under 48 hours left means renewal has been failing.
check "certificate has over 48 hours left" openssl x509 -in /etc/reworks/certs/fullchain.pem -noout -checkend 172800
check "HTTPS is trusted and asks for a password" bash -c "[[ \$(curl -s -o /dev/null -w '%{http_code}' https://$REWORKS_PUBLIC_IP/) == 401 ]]"
check "API port is not public" bash -c "! curl -s --max-time 5 http://$REWORKS_PUBLIC_IP:8000/api/health"
check "no password hash in the logs" bash -c '! journalctl -u caddy --no-pager | grep -qF "REWORKS_BASIC_HASH="'
check "no out-of-memory kills in 7 days" bash -c '! journalctl -k --since -7d | grep -qi "out of memory"'
check "disk is under 80% full" bash -c '(( $(df --output=pcent / | tail -1 | tr -dc 0-9) < 80 ))'
free -m
systemctl show reworks -p MemoryPeak -p NRestarts
exit $bad
