#!/usr/bin/env bash
set -euo pipefail
APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
[[ $EUID -eq 0 ]] || { echo 'Run with sudo bash.'; exit 1; }
APP_USER="${SUDO_USER:-}"
[[ -n "$APP_USER" && "$APP_USER" != root ]] || { echo 'Run sudo from your normal Ubuntu login.'; exit 1; }
cd "$APP_DIR"
as_app() { sudo -u "$APP_USER" -H -- "$@"; }
require_env() {
 [[ -f .env.local ]] || { echo 'Copy hosting/.env.example to .env.local and fill it first.'; exit 1; }
 chown "$APP_USER:$(id -gn "$APP_USER")" .env.local
 chmod 600 .env.local
}
