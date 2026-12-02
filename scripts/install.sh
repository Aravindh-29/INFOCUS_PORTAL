#!/usr/bin/env bash
# Install a prepared checkout. OS packages, database and .env.local are prerequisites.
set -Eeuo pipefail
source "$(dirname "$(realpath "$0")")/deploy-common.sh"
initialize
for tool in nginx systemd-analyze logrotate; do command -v "$tool" >/dev/null || die "Install prerequisite: $tool"; done
if systemctl is-active --quiet infocus-portal || systemctl is-active --quiet infocus-worker; then die 'Existing installation is running. Use update.sh instead.'; fi
if ss -ltnH 'sport = :3200' | grep -q .; then die 'Port 3200 is already occupied. Stop the conflicting process before installing.'; fi
trap 'echo "Installation stopped. Read the error above; no database reset was performed." >&2' ERR
as_owner npm ci
as_owner npm audit --audit-level=high
as_owner npm run build
# Preserve an existing database before applying any schema changes.
write_units
systemctl start infocus-dbbackup.service
as_owner npm run db:migrate
as_owner npm run db:verify
read -r -s -p 'Initial Admin password (existing Admin is preserved): ' BOOTSTRAP_ADMIN_PASSWORD
printf '\n'
export BOOTSTRAP_ADMIN_PASSWORD
sudo -H -u "$APP_OWNER" --preserve-env=BOOTSTRAP_ADMIN_PASSWORD -- npm run db:bootstrap
unset BOOTSTRAP_ADMIN_PASSWORD
configure_nginx
systemctl enable --now infocus-portal infocus-worker infocus-dbbackup.timer
wait_for_portal || die 'Services failed health checks. Inspect journalctl -u infocus-portal -u infocus-worker.'
printf 'INFOCUS installed on 127.0.0.1:3200. Horizon remains on its configured port (normally 5000).\nConfigure trusted HTTPS with Certbot before public login.\n'
