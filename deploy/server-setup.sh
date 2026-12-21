#!/usr/bin/env bash
# Prepare a new Ubuntu 24.04 server. Safe to run again.
# Usage: sudo bash server-setup.sh OPERATOR_CIDR
set -euo pipefail
operator_cidr=${1:?Usage: server-setup.sh OPERATOR_CIDR}
here=$(cd "$(dirname "$0")" && pwd)
export DEBIAN_FRONTEND=noninteractive

apt-get update
apt-get install -y python3-venv curl gnupg ufw snapd debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt >/etc/apt/sources.list.d/caddy-stable.list
chmod 0644 /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
apt-get update
apt-get install -y caddy
# IP-address certificates over webroot need Certbot 5.4 or newer; Ubuntu's own package is older.
snap install --classic certbot
version=$(/snap/bin/certbot --version | awk '{print $2}')
dpkg --compare-versions "$version" ge 5.4 || { echo "Certbot $version is too old; 5.4 or newer is required" >&2; exit 1; }

id reworks &>/dev/null || useradd --system --home-dir /var/lib/reworks --shell /usr/sbin/nologin reworks
install -d -m 0755 /opt/reworks /opt/reworks/releases /var/lib/reworks-acme /etc/caddy/enabled /etc/systemd/system/caddy.service.d
install -d -m 0700 -o reworks -g reworks /var/lib/reworks
install -d -m 0755 /etc/reworks
[[ -e /etc/reworks/app.env ]] || install -m 0640 -g reworks "$here/app.env.example" /etc/reworks/app.env
[[ -e /etc/reworks/caddy.env ]] || install -m 0600 "$here/caddy.env.example" /etc/reworks/caddy.env
# Caddy's packaged unit runs with --environ, which would print the password hash to the journal.
cat >/etc/systemd/system/caddy.service.d/reworks.conf <<'UNIT'
[Service]
EnvironmentFile=/etc/reworks/caddy.env
ExecStart=
ExecStart=/usr/bin/caddy run --config /etc/caddy/Caddyfile
UNIT

# Logs: everything goes to the journal, bounded here. No request logs are written.
install -d /etc/systemd/journald.conf.d /etc/letsencrypt
printf '[Journal]\nSystemMaxUse=200M\nMaxRetentionSec=14day\n' >/etc/systemd/journald.conf.d/reworks.conf
grep -qs '^max-log-backups' /etc/letsencrypt/cli.ini || echo 'max-log-backups = 14' >>/etc/letsencrypt/cli.ini

ufw allow 80/tcp
ufw allow 443/tcp
ufw allow from "$operator_cidr" to any port 22 proto tcp
ufw default deny incoming
ufw --force enable
systemctl daemon-reload
systemctl restart systemd-journald
echo "Done. Fill in /etc/reworks/app.env and /etc/reworks/caddy.env, then deploy a release."
