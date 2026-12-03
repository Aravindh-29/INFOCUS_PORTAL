#!/usr/bin/env bash
set -euo pipefail
APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ $EUID -ne 0 ]]; then
 command -v sudo >/dev/null || { echo 'Installation requires administrator privileges. Run as root or ask your administrator for sudo access.'; exit 1; }
 exec sudo env "INFOCUS_APP_USER=${INFOCUS_APP_USER:-$(id -un)}" bash "$0" "$@"
fi
APP_USER="${INFOCUS_APP_USER:-${SUDO_USER:-infocus}}"
[[ "$APP_USER" != root ]] || APP_USER=infocus
[[ "$APP_USER" =~ ^[a-z_][a-z0-9_-]*[$]?$ ]] || { echo 'Invalid application service username.'; exit 1; }
if ! id "$APP_USER" >/dev/null 2>&1; then
 if [[ "$APP_USER" == infocus ]]; then
  useradd --system --create-home --home-dir /var/lib/infocus --shell /usr/sbin/nologin infocus
 else
  echo "User $APP_USER does not exist. Create the account or choose an existing INFOCUS_APP_USER."
  exit 1
 fi
fi
[[ $(id -u "$APP_USER") -ne 0 ]] || { echo 'The application must run under a non-root account.'; exit 1; }
echo "Application service user: $APP_USER"
cd "$APP_DIR"
as_app() { runuser -u "$APP_USER" -- "$@"; }
# Do not relax permissions on private parent directories such as /root.
as_app test -x "$APP_DIR" || { echo 'The service user cannot access this checkout. Place it under /opt and grant that user access, then rerun.'; exit 1; }
require_env() {
 [[ -f .env.local ]] || { echo 'Copy hosting/.env.example to .env.local and fill it first.'; exit 1; }
 chown "$APP_USER:$(id -gn "$APP_USER")" .env.local
 chmod 600 .env.local
}
