#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "$0")/common.sh"
apt-get update
apt-get install -y curl ca-certificates git build-essential
if ! command -v node >/dev/null || [[ $(node -p 'process.versions.node.split(".")[0]') != 24 ]]; then
 installer=$(mktemp)
 trap 'rm -f "$installer"' EXIT
 curl -fsSL https://deb.nodesource.com/setup_24.x -o "$installer"
 bash "$installer"
 apt-get install -y nodejs
fi
node --version
npm --version
git --version
chown -R "$APP_USER:$(id -gn "$APP_USER")" "$APP_DIR"
as_app npm ci
as_app npm audit --omit=dev
if [[ ! -f .env.local ]]; then
 install -m 600 -o "$APP_USER" -g "$(id -gn "$APP_USER")" hosting/.env.example .env.local
fi
echo 'Step 1 complete. Edit .env.local, then run step 2.'
