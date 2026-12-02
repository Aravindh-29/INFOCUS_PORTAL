#!/usr/bin/env bash
# Remove only INFOCUS service registrations and Nginx routing. Preserve all data.
set -Eeuo pipefail
[[ $EUID == 0 ]] || { echo 'Run with sudo.' >&2; exit 1; }
exec 9>/var/lock/infocus-deploy.lock
flock -n 9 || { echo 'Another INFOCUS deployment is running.' >&2; exit 1; }
echo 'This stops INFOCUS and removes its services and Nginx routing.'
echo 'Application code, database, users, credentials, certificates, backups and shared packages are preserved.'
read -r -p 'Type REMOVE INFOCUS to continue: ' answer
[[ "$answer" == 'REMOVE INFOCUS' ]] || exit 0
for unit in infocus-dbbackup.timer infocus-dbbackup.service infocus-worker.service infocus-portal.service; do
  if [[ -f "/etc/systemd/system/$unit" ]]; then
    systemctl stop "$unit"
    if [[ "$unit" != infocus-dbbackup.service ]]; then systemctl disable "$unit"; fi
    rm -- "/etc/systemd/system/$unit"
  fi
done
# Preserve the installed site, including Certbot edits, in a private recovery folder.
RECOVERY="/var/backups/infocus-releases/uninstall-$(date -u +%Y%m%dT%H%M%SZ)-$$"
install -d -m 700 "$RECOVERY"
if [[ -e /etc/nginx/sites-enabled/infocus-portal || -L /etc/nginx/sites-enabled/infocus-portal ]]; then
  mv /etc/nginx/sites-enabled/infocus-portal "$RECOVERY/enabled-site"
fi
if [[ -f /etc/nginx/sites-available/infocus-portal ]]; then cp /etc/nginx/sites-available/infocus-portal "$RECOVERY/nginx.conf"; fi
systemctl daemon-reload
nginx -t
systemctl reload nginx
echo "INFOCUS disabled. Recovery configuration: $RECOVERY. Horizon and shared software were not removed."
