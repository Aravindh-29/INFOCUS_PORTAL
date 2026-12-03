#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "$0")/common.sh"
require_env
node hosting/create-services.mjs validate "$APP_USER"
as_app npm run db:verify
as_app npm run db:bootstrap
systemctl stop infocus-portal infocus-worker 2>/dev/null || true
as_app npm run build
node hosting/create-services.mjs write "$APP_USER"
systemctl daemon-reload
systemctl enable --now infocus-portal infocus-worker
systemctl is-active infocus-portal infocus-worker
node hosting/create-services.mjs check "$APP_USER"
echo 'Logs: sudo journalctl -u infocus-portal -u infocus-worker -n 50 --no-pager'
