#!/usr/bin/env bash
# On the server, as root, once: get the trusted certificate for the public IP and set up renewal.
# Usage: sudo bash issue-cert.sh CONTACT_EMAIL
set -euo pipefail
email=${1:?Usage: issue-cert.sh CONTACT_EMAIL}
# shellcheck source=/dev/null
. /etc/reworks/caddy.env
certbot=/snap/bin/certbot
request=(certonly --non-interactive --agree-tos --email "$email" --cert-name reworks
  --preferred-profile shortlived --webroot --webroot-path /var/lib/reworks-acme --ip-address "$REWORKS_PUBLIC_IP")
"$certbot" "${request[@]}" --dry-run # Let's Encrypt staging. Stops here if the challenge fails.
"$certbot" "${request[@]}" --deploy-hook /usr/local/sbin/reworks-cert-hook
"$certbot" renew --cert-name reworks --dry-run --run-deploy-hooks
systemctl list-timers snap.certbot.renew.timer --no-pager
# No --insecure: this fails unless the chain and the IP address are publicly trusted.
curl -sS -o /dev/null -w 'HTTPS answered %{http_code} (401 is expected without a password)\n' "https://$REWORKS_PUBLIC_IP/"
