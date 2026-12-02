#!/usr/bin/env bash
# INFOCUS adaptation of the Horizon deployment-script layout.
# Shared infrastructure (Node, PostgreSQL, Nginx) is never removed by these scripts.
set -Eeuo pipefail
umask 077
APP_DIR=/opt/infocus/portal
PORT=3200
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
require_root() { [[ $EUID -eq 0 ]] || die 'Run this script with sudo.'; }
as_owner() { sudo -H -u "$APP_OWNER" -- "$@"; }
initialize() {
  require_root
  [[ -d "$APP_DIR" && "$(realpath "$APP_DIR")" == "$APP_DIR" ]] || die "Expected real application directory $APP_DIR."
  [[ -f "$APP_DIR/package.json" && -f "$APP_DIR/.env.local" ]] || die 'Clone the portal and configure .env.local first; see scripts/README.md.'
  APP_OWNER="$(systemctl show infocus-portal --property=User --value 2>/dev/null || true)"
  APP_OWNER="${INFOCUS_APP_USER:-${APP_OWNER:-infocus}}"
  [[ "$APP_OWNER" =~ ^[a-z_][a-z0-9_-]*$ && "$APP_OWNER" != root ]] || die 'Choose a non-root Linux application account.'
  id "$APP_OWNER" >/dev/null || die "Create the $APP_OWNER account first."
  APP_GROUP="$(id -gn "$APP_OWNER")"
  for tool in node npm sudo systemctl flock curl pg_dump pg_restore git; do command -v "$tool" >/dev/null || die "Install prerequisite: $tool"; done
  NODE_BIN="$(command -v node)"
  [[ "$NODE_BIN" == /usr/local/bin/node || "$NODE_BIN" == /usr/bin/node ]] || die 'Use a system-wide Node installation.'
  node -e 'if(process.versions.node.split(".")[0]!=="24")process.exit(1)' || die 'INFOCUS requires Node.js 24. Do not replace a shared runtime without checking Horizon compatibility.'
  cd "$APP_DIR"
  as_owner test -r .env.local || die '.env.local is not readable by the application account.'
  as_owner test -w . || die 'Application directory is not writable by its service account.'
  chmod 600 .env.local
  if [[ -f .env.entra.json ]]; then chmod 600 .env.entra.json; fi
  exec 9>/var/lock/infocus-deploy.lock
  flock -n 9 || die 'Another INFOCUS deployment is running.'
}
write_units() {
  # Derive units from the tracked, reviewed templates. Only account and Node path vary.
  for name in infocus-portal infocus-worker; do
    sed -e "s/^User=infocus$/User=$APP_OWNER/" -e "s/^Group=infocus$/Group=$APP_GROUP/" \
      -e "s|/usr/local/bin/node|$NODE_BIN|g" "linux services/$name.service" > "/etc/systemd/system/$name.service"
    chmod 644 "/etc/systemd/system/$name.service"
  done
  install -d -o "$APP_OWNER" -g "$APP_GROUP" -m 700 /var/backups/infocus
  sed -e "s/^User=infocus$/User=$APP_OWNER/" -e "s/^Group=infocus$/Group=$APP_GROUP/" \
    -e "s|/usr/local/bin/node|$NODE_BIN|g" 'dbbackup service/infocus-dbbackup.service' > /etc/systemd/system/infocus-dbbackup.service
  install -m 644 'dbbackup service/infocus-dbbackup.timer' /etc/systemd/system/infocus-dbbackup.timer
  chmod 644 /etc/systemd/system/infocus-dbbackup.service
  sed -e "s/su infocus infocus/su $APP_OWNER $APP_GROUP/" \
    -e "s/create 0600 infocus infocus/create 0600 $APP_OWNER $APP_GROUP/" \
    'dbbackup service/infocus-dbbackup.logrotate' > /etc/logrotate.d/infocus-dbbackup
  chmod 644 /etc/logrotate.d/infocus-dbbackup
  systemd-analyze verify /etc/systemd/system/infocus-{portal,worker,dbbackup}.service /etc/systemd/system/infocus-dbbackup.timer
  systemctl daemon-reload
}
configure_nginx() {
  # Preserve Certbot changes and other applications' virtual hosts.
  if [[ ! -e /etc/nginx/sites-available/infocus-portal ]]; then
    install -m 644 nginx/infocus-portal.conf /etc/nginx/sites-available/infocus-portal
  fi
  if [[ ! -e /etc/nginx/sites-enabled/infocus-portal && ! -L /etc/nginx/sites-enabled/infocus-portal ]]; then
    ln -s /etc/nginx/sites-available/infocus-portal /etc/nginx/sites-enabled/infocus-portal
  fi
  nginx -t
  systemctl enable --now nginx
  systemctl reload nginx
}
wait_for_portal() {
  local code
  for attempt in {1..30}; do
    code="$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 3 "http://127.0.0.1:$PORT/login" || true)"
    if [[ "$code" =~ ^(200|302|303|307|308)$ ]] && systemctl is-active --quiet infocus-portal && systemctl is-active --quiet infocus-worker; then return 0; fi
    sleep 2
  done
  return 1
}
