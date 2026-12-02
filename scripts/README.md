# INFOCUS Linux deployment scripts

Adapted from the PureStorage Horizon script structure for this Next.js/PostgreSQL application. Existing migration, bootstrap, and Windows helper scripts remain in this folder. No Horizon sample data, dumps, dependencies, or credentials were copied.

## Fixed application ports

| Application | Internal HTTP port | Service | Database |
| --- | --- | --- | --- |
| INFOCUS Portal | **3200**, loopback only | `infocus-portal`, `infocus-worker` | `infocus` / `infocus_app` |
| PureStorage Horizon / SERV-IT | **5000**, its existing default | `servit` | `psh_db` / `psh_user` |

Nginx shares public ports 80/443 and selects the application by domain. INFOCUS uses `portal.infocuscs.com`. Configure a different domain for Horizon. These scripts do not change Horizon's configuration; if its `SERVIT_PORT` was overridden, check that separately. INFOCUS has a single Next.js web process, not separate frontend and backend ports. Keep 3200, 5000 and 5432 closed to public access.

## Prerequisites

- Ubuntu with systemd; run deployment scripts with `sudo`.
- System-wide Node.js **24**, npm, Git, PostgreSQL server/client, Nginx, curl, `flock` (util-linux), logrotate and build tools. Scripts check prerequisites; they do not upgrade the shared runtime or provision OS packages.
- Actual portal Git checkout at **`/opt/infocus/portal`**, with a configured upstream branch.
- Dedicated portal database/account already created. Configure `.env.local` using the main README, including `APP_URL=https://portal.infocuscs.com`. Scripts preserve `.env.local` and `.env.entra.json`.
- Default Linux account `infocus`, with ownership of the checkout and environment files. An existing service account is reused. For a new Ubuntu-account installation, explicitly pass `INFOCUS_APP_USER=ubuntu` and ensure that account already owns and can access the checkout. Do not switch the service user of a working installation without correcting permissions deliberately.
- The database backup client must support the database server version.

If you cloned elsewhere, prepare the canonical `/opt/infocus/portal` checkout first. Do not overwrite an existing deployment directory. See the main README for all prerequisite commands.

## Install a prepared fresh checkout

```bash
sudo bash /opt/infocus/portal/scripts/install.sh
```

Installs locked dependencies, audits high/critical known vulnerabilities, builds, installs service/backup definitions, takes a backup of the configured database, applies migrations, verifies checksums, prompts for the setup Admin password, enables INFOCUS Nginx routing, and starts the services. An existing Admin password is preserved. A running deployment is rejected: use update.sh for updates.

For a new installation explicitly using the Ubuntu account:

```bash
sudo INFOCUS_APP_USER=ubuntu bash /opt/infocus/portal/scripts/install.sh
```

Uses `ubuntu` in generated services and backup permissions. A dedicated `infocus` account remains preferable for separation from administrator access.

Existing Nginx/Certbot configuration is preserved. A missing site is created from `nginx/infocus-portal.conf`. Obtain trusted HTTPS using the instructions in `nginx/README.md`; the installer does not automatically accept certificate terms or configure DNS/firewalls.

## Update from GitHub

```bash
sudo bash /opt/infocus/portal/scripts/update.sh
```

Run this **before manually pulling changes**. It fetches the configured upstream, checks for a clean fast-forwardable checkout, records the current commit, preserves private configuration, stops only INFOCUS writes, takes a database backup, fast-forwards Git, installs dependencies, audits, builds, applies pending migrations, installs current units, and verifies service startup. A deployment lock prevents overlapping script executions. There is a maintenance window while installing/building/migrating.

Recovery data is stored in `/var/backups/infocus-releases/<timestamp>-<pid>/`; it is independent of the five rotating nightly archives and needs deliberate retention management. Failed updates leave portal services stopped rather than automatically running old code against potentially changed database tables. The backup timer is resumed if it was previously active. Follow `docs/DEPLOYMENT_UPDATES.md` for recovery; never assume Git rollback reverses migrations.

If these deployment scripts themselves have changed substantially, review the incoming changes before execution. The currently installed updater orchestrates the update, while updated service templates are installed from the new commit. Updates do not reset accounts or run demo seeds.

## Health check

```bash
sudo bash /opt/infocus/portal/scripts/healthcheck.sh
```

Checks INFOCUS services, internal HTTP response, migration checksums, Nginx syntax, disk space, RAM, backup schedule and recent backup logs. Returns a failure exit code for failed service, HTTP, migration or Nginx checks. Also test public HTTPS, Microsoft login and actual application workflows manually.

## Remove service registration safely

```bash
sudo bash /opt/infocus/portal/scripts/uninstall.sh
```

Requires typing `REMOVE INFOCUS`. Stops and unregisters only INFOCUS services/timer and disables its Nginx site. Preserves code, database, roles, private environment, backups, certificates, and shared Node/PostgreSQL/Nginx installations. Unlike Horizon's original full-machine uninstall script, it does not purge shared packages or database storage. The backup log rotation configuration remains to manage retained logs.

## Backup and schema rules

Nightly timer: **03:00 Asia/Singapore**, five successful archives in `/var/backups/infocus`. See `dbbackup service/README.md` for installation details, retention, off-server recovery, and restore rehearsal.

For schema updates, add a new numbered SQL migration, update the schema snapshot, and test on a disposable database. Never change an already applied migration. Build/test locally before pushing. `npm audit --audit-level=high` blocks high/critical advisories; it is not a guarantee of security or a substitute for code review. Keep both applications' deployments separate and run builds sequentially on a small VM.
