# Updating the production portal

## Strategy for this VM

Use a controlled maintenance window: review and test a Git commit, stop writes, take a backup, fast-forward the existing checkout, install locked dependencies, apply pending migrations, build, and restart. This approach includes brief downtime; it avoids rebuilding `.next` underneath a running Next.js process. The second application stays running because every command targets only INFOCUS services.

Do not clone over the running application, run demo seeds, import schema.sql during upgrades, or run `npm audit fix` on the server. Keep existing migrations immutable: add a new numbered migration and update `database/schema.sql` in the same commit. Prefer additive migrations that remain compatible with the previous code. Destructive migrations need a separate reviewed recovery plan.

Before deploying: run build, relevant tests, migration tests on a disposable database, and dependency checks locally. Push the reviewed commit. Keep `.env.local` and `.env.entra.json` private and untracked. Verify the backup service is installed and a restore rehearsal has succeeded.

## 1. Record the current version and check the checkout

As `ubuntu`:

```bash
sudo -u infocus git -C /opt/infocus/portal status --short
sudo -u infocus git -C /opt/infocus/portal rev-parse HEAD
sudo -u infocus git -C /opt/infocus/portal branch --show-current
```

The first command should print no tracked/untracked changes requiring preservation. Save the full commit hash and branch name in your deployment notes. Resolve local changes before proceeding; never discard them blindly.

```bash
sudo -u infocus git -C /opt/infocus/portal fetch --prune origin
sudo -u infocus git -C /opt/infocus/portal log --oneline 'HEAD..@{upstream}'
```

Fetches updates without changing running code and lists the incoming commits. Review them, including new migrations and configuration requirements. If there is no upstream branch, configure the correct upstream before continuing.

## 2. Pause only the portal and take a recovery backup

```bash
sudo systemctl stop infocus-dbbackup.timer
sudo systemctl stop infocus-portal infocus-worker
sudo systemctl start infocus-dbbackup.service
```

Stops scheduled backup triggers and application writes, then takes a manual backup. Wait for success. Do not deploy after a failed backup. If abandoning this deployment, restart the unchanged application services and timer.

```bash
sudo journalctl -u infocus-dbbackup.service -n 30 --no-pager
sudo -u infocus ls -lt /var/backups/infocus
```

Record the newest successful archive filename. Preserve a deployment recovery copy outside automatic retention:

```bash
sudo install -d -o root -g root -m 700 /var/backups/infocus-releases/REPLACE_WITH_DEPLOYMENT_ID
sudo cp /var/backups/infocus/REPLACE_WITH_BACKUP_FILENAME.dump /var/backups/infocus-releases/REPLACE_WITH_DEPLOYMENT_ID/database.dump
sudo cp /opt/infocus/portal/.env.local /var/backups/infocus-releases/REPLACE_WITH_DEPLOYMENT_ID/.env.local
```

Replace both placeholders with the actual filename and a unique deployment ID such as a UTC timestamp plus old commit hash. The private directory protects these recovery files. If `.env.entra.json` exists, copy it into that same directory too. These deployment recovery copies are separate from the five rotating nightly archives; manage their retention and disk usage deliberately.

## 3. Update, migrate, and build

**For the V2 new view release**, replace the `git pull --ff-only` line below with these two commands in the same application checkout. They select the tested release by tag.

```bash
git fetch origin tag v2-new-view
git switch --detach v2-new-view
```

V2 adds migrations through 024. Audit cleanup defaults to off for a new policy. An existing retention period carries forward. Keep the deployment backup from step 2 so you can recover data if needed.

```bash
sudo -u infocus -H /bin/bash
cd /opt/infocus/portal
git pull --ff-only
npm ci
npm run db:migrate
npm run db:verify
npm run build
exit
```

Run one command at a time and stop on any failure. `git pull --ff-only` refuses divergent history. `npm ci` uses the lockfile. Migrations apply only pending files and reject edited applied migrations. Verification checks applied checksums; the build produces the new production assets. Existing accounts and data remain unless an explicitly reviewed migration changes them. Do not rerun bootstrap or seed scripts during routine updates.

## 4. Restart and verify

```bash
sudo systemctl start infocus-portal infocus-worker
sudo systemctl is-active infocus-portal infocus-worker
curl -I http://127.0.0.1:3200/login
curl -I https://portal.infocuscs.com/login
sudo journalctl -u infocus-portal -u infocus-worker -n 50 --no-pager
sudo systemctl start infocus-dbbackup.timer
```

Starts both services, checks local and public responses, inspects startup logs, and resumes the backup schedule. HTTP 200 or an expected SSO redirect is normal. Also verify real sign-in, roles, timesheet save, leave submission/approval, and Azure sync status before ending maintenance. Record the deployed commit and results. Routine updates do not require replacing Nginx or service definitions; install changed unit files and run daemon-reload only when those files change. Never replace Certbot's HTTPS configuration with the initial HTTP template.

## Rollback rules

If no migrations were applied, stop the portal services, switch the checkout to the recorded previous commit, reinstall with `npm ci`, rebuild, and start both services. Preserve environment files. A detached checkout must be returned to the intended deployment branch before the next update.

If migrations were applied, first determine whether the previous code is compatible with the new schema. Do not assume a Git rollback reverses database changes. The safe general recovery is to restore the pre-deployment archive into a NEW recovery database, verify it, point the previous code's `.env.local` to that database, rebuild, and restart. Preserve the failed database for investigation. This recovery loses changes made after the backup; obtain an explicit recovery decision before discarding any newer data. PostgreSQL role credentials must also exist on a replacement server.

Once usage or uptime requirements increase, move to versioned release directories with a shared private configuration location, staged builds and an atomic release switch. Database migrations must still be backward compatible for overlapping versions. On this 4 GB VM, build applications sequentially and monitor disk space and memory.
