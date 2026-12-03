#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "$0")/common.sh"
require_env
command -v node >/dev/null || { echo 'Run step 1 first.'; exit 1; }
[[ -d node_modules ]] || { echo 'Run step 1 first.'; exit 1; }
apt-get update
apt-get install -y postgresql postgresql-contrib postgresql-client
systemctl enable --now postgresql
pg_isready
node hosting/provision-database.mjs
as_app npm run db:migrate
as_app npm run db:verify
as_app npm run db:bootstrap
echo 'Step 2 complete. DATABASE_URL is saved in .env.local. Run step 3.'
