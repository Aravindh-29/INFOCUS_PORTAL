#!/usr/bin/env bash
set -Eeuo pipefail
source "$(dirname "$(realpath "$0")")/deploy-common.sh"
initialize
failed=0
for service in infocus-portal infocus-worker infocus-dbbackup.timer; do
  if systemctl is-active --quiet "$service"; then echo "OK $service"; else echo "FAIL $service"; failed=1; fi
done
if wait_for_portal; then echo 'OK HTTP on 127.0.0.1:3200'; else echo 'FAIL portal HTTP'; failed=1; fi
if as_owner npm run db:verify; then echo 'OK database migration checksums'; else failed=1; fi
if nginx -t; then echo 'OK Nginx'; else failed=1; fi
df -h "$APP_DIR" /var/backups/infocus
free -h
systemctl list-timers infocus-dbbackup.timer --all --no-pager
journalctl -u infocus-dbbackup.service -n 10 --no-pager
exit "$failed"
