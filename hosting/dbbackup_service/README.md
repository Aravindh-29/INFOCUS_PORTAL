# Nightly database backups

Schedule: **03:00 Asia/Singapore**, regardless of the VM's UTC clock. A missed run is performed when the timer becomes active again (`Persistent=true`). Allow up to one minute of scheduling tolerance. The VM must be running to take a backup.

Destination: `/var/backups/infocus`. Keep the five newest successful `.dump` archives. Old backups are deleted only after a new archive has been created and its table of contents checked. Failures leave previous successful backups available. A file lock prevents concurrent runs. This backs up the complete database identified by `.env.local`, including schema, migration history, users, and application data. It does not back up PostgreSQL server roles, application files, `.env.local`, or `.env.entra.json`.

Archive names and logs use UTC timestamps. The timer uses Singapore time. `pg_restore --list` is a basic archive check, not proof of a successful full restore: periodically restore into an isolated database.

## Install on the VM

First push these files to Git and pull them onto the VM. Run installation commands as `ubuntu` (the sudo-enabled account).

```bash
sudo apt install -y postgresql-client logrotate
```

Installs backup/restore tools and log rotation. `pg_dump --version` must be the same major version as the database server or a supported newer client; this VM currently uses PostgreSQL 18.

```bash
sudo install -d -o infocus -g infocus -m 700 /var/backups/infocus
```

Creates the private backup directory outside the Git checkout.

```bash
sudo install -o root -g root -m 644 '/opt/infocus/portal/hosting/dbbackup_service/infocus-dbbackup.service' /etc/systemd/system/infocus-dbbackup.service
sudo install -o root -g root -m 644 '/opt/infocus/portal/hosting/dbbackup_service/infocus-dbbackup.timer' /etc/systemd/system/infocus-dbbackup.timer
sudo install -o root -g root -m 644 '/opt/infocus/portal/hosting/dbbackup_service/infocus-dbbackup.logrotate' /etc/logrotate.d/infocus-dbbackup
```

Copies the service, schedule, and log rotation settings. No database passwords are embedded in these files; the script reads the application's private environment file. Log rotation keeps up to 14 rotated logs separately from the five database archives.

```bash
sudo systemd-analyze verify /etc/systemd/system/infocus-dbbackup.service /etc/systemd/system/infocus-dbbackup.timer
sudo systemd-analyze calendar '*-*-* 03:00:00 Asia/Singapore'
```

Validates service definitions and shows how systemd interprets the schedule. Resolve errors before continuing.

```bash
sudo systemctl daemon-reload
sudo systemctl start infocus-dbbackup.service
```

Loads the configuration and takes the first backup immediately. Wait for completion; a failed command means the backup needs investigation.

```bash
sudo journalctl -u infocus-dbbackup.service -n 50 --no-pager
sudo -u infocus ls -lh /var/backups/infocus
```

Checks the run logs and archive files. A successful oneshot service normally returns to `inactive (dead)` after completing; that is expected. Logs should show SUCCESS and COMPLETE.

```bash
sudo systemctl enable --now infocus-dbbackup.timer
sudo systemctl list-timers infocus-dbbackup.timer --all
```

Enables the nightly schedule and displays the next execution time (which may be displayed in the VM's UTC timezone).

```bash
sudo -u infocus tail -n 50 /var/backups/infocus/backup.log
```

Reads the persistent backup log. Failures also appear in the system journal. This setup does not send failure email alerts.

## Manual backup

```bash
sudo systemctl start infocus-dbbackup.service
```

Runs the same backup now. Manual runs also count toward the five retained backups; retention is five backups, not necessarily five days. Never run the script directly alongside the service, because the service provides the lock.

## Restore rehearsal

Use a separate database, not the running production database:

```bash
sudo -u postgres createdb -O infocus_app infocus_restore_check
```

Creates a rehearsal database. If it already exists, choose a new name rather than overwriting it.

```bash
sudo -u infocus -H /bin/bash
pg_restore -h 127.0.0.1 -U infocus_app -W -d infocus_restore_check --no-owner --no-acl --exit-on-error --single-transaction /var/backups/infocus/REPLACE_WITH_BACKUP_FILENAME.dump
exit
```

Runs the restore as the account that can read the archive, prompts for the database password, and returns to the Ubuntu shell. Replace the filename with an actual completed backup. Inspect the restored tables and migration history and test with a separate non-production app configuration before considering recovery verified. Do not point the production app at the rehearsal database.

## Recovery limits

Five local archives protect against some application mistakes. They do not protect against VM loss, disk failure, or compromise of the service account. Copy backups off the VM to private encrypted storage with independent retention. Also back up `.env.local` and `.env.entra.json` securely outside Git; they contain deployment and Azure credentials. Do not place backup archives under Nginx's public directories.
