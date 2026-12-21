#!/usr/bin/env bash
# Certbot runs this after each successful issue or renewal; activate.sh runs it on every release.
set -euo pipefail
live=/etc/letsencrypt/live/reworks
certs=/etc/reworks/certs
# shellcheck source=/dev/null
. /etc/reworks/caddy.env
openssl x509 -in "$live/fullchain.pem" -noout -checkend 0 >/dev/null
openssl x509 -in "$live/fullchain.pem" -noout -checkip "$REWORKS_PUBLIC_IP" | grep -q 'does match'
install -d -m 0750 -g caddy "$certs"
for file in privkey.pem fullchain.pem; do
  install -m 0640 -g caddy "$live/$file" "$certs/$file.new"
  mv "$certs/$file.new" "$certs/$file"
done
install -m 0644 /opt/reworks/current/deploy/https.caddy /etc/caddy/enabled/https.caddy
systemctl daemon-reload
systemctl reload-or-restart caddy
