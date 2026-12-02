#!/usr/bin/env bash
# Run BEFORE pulling: this script records the old commit and pulls under maintenance.
set -Eeuo pipefail
main() {
source "$(dirname "$(realpath "$0")")/deploy-common.sh"
initialize
[[ -z "$(as_owner git status --porcelain)" ]] || die 'Commit or preserve checkout changes before updating.'
as_owner git rev-parse --abbrev-ref '@{upstream}' >/dev/null || die 'Configure the deployment branch upstream first.'
as_owner git fetch --prune origin
as_owner git merge-base --is-ancestor HEAD '@{upstream}' || die 'Branch diverged. Resolve history before deploying.'
RECOVERY="/var/backups/infocus-releases/$(date -u +%Y%m%dT%H%M%SZ)-$$"
install -d -m 700 "$RECOVERY"
as_owner git rev-parse HEAD > "$RECOVERY/previous-commit.txt"
cp .env.local "$RECOVERY/.env.local"
if [[ -f .env.entra.json ]]; then cp .env.entra.json "$RECOVERY/.env.entra.json"; fi
TIMER_ACTIVE=0
if systemctl is-active --quiet infocus-dbbackup.timer; then TIMER_ACTIVE=1; fi
STAGE=preflight
failure() {
  local code=$?
  trap - ERR
  set +e
  systemctl stop infocus-portal infocus-worker
  if [[ $TIMER_ACTIVE == 1 ]]; then systemctl start infocus-dbbackup.timer; fi
  printf 'Update failed at %s. Portal/worker left stopped to avoid running incompatible code.\nRecovery files: %s\nNo automatic database rollback was attempted. See docs/DEPLOYMENT_UPDATES.md.\n' "$STAGE" "$RECOVERY" >&2
  exit "$code"
}
trap failure ERR
STAGE=backup
systemctl stop infocus-dbbackup.timer
systemctl stop infocus-portal infocus-worker
# systemctl waits if a scheduled backup is already executing.
systemctl start infocus-dbbackup.service
LATEST="$(find /var/backups/infocus -maxdepth 1 -type f -name 'infocus-*.dump' -printf '%f\n' | sort | tail -n 1)"
[[ -n "$LATEST" ]]
cp "/var/backups/infocus/$LATEST" "$RECOVERY/database.dump"
STAGE=checkout
as_owner git merge --ff-only '@{upstream}'
STAGE=dependencies
as_owner npm ci
as_owner npm audit --audit-level=high
STAGE=build
as_owner npm run build
STAGE=migrations
as_owner npm run db:migrate
as_owner npm run db:verify
STAGE=services
write_units
systemctl enable infocus-portal infocus-worker infocus-dbbackup.timer
systemctl start infocus-portal infocus-worker
wait_for_portal
systemctl start infocus-dbbackup.timer
trap - ERR
printf 'Update passed local health checks. Recovery: %s\nVerify public HTTPS login and business workflows before ending maintenance.\n' "$RECOVERY"
}
# Parse the complete update routine before Git can replace this script on disk.
main "$@"
