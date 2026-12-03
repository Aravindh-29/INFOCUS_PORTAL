# Linux services

These systemd units use the same settings as the main deployment guide:

- `infocus-portal.service`: production web app on `127.0.0.1:3200`, including Azure directory sync.
- `infocus-worker.service`: automatic leave approval checks every minute.

Prerequisites: the `infocus` Linux account, application installed and built at `/opt/infocus/portal`, Node.js 24 at `/usr/local/bin/node`, configured `.env.local`, and completed database migrations. Both services read the existing `.env.local`; no passwords belong in these service files.

Run the following as the sudo-enabled `ubuntu` account. If currently in the `infocus` shell, run `exit` first to return to `ubuntu`.

## Install the service files

```bash
sudo install -o root -g root -m 644 '/opt/infocus/portal/hosting/linux services/infocus-portal.service' /etc/systemd/system/infocus-portal.service
sudo install -o root -g root -m 644 '/opt/infocus/portal/hosting/linux services/infocus-worker.service' /etc/systemd/system/infocus-worker.service
```

Copies both files into systemd's configuration directory with root ownership and read permissions. Quotes are required because `linux services` contains a space. These commands replace existing units with the same names; they do not affect other applications.

## Validate and load

```bash
sudo systemd-analyze verify /etc/systemd/system/infocus-portal.service /etc/systemd/system/infocus-worker.service
```

Checks the service definitions. Resolve reported errors before continuing.

```bash
sudo systemctl daemon-reload
```

Makes systemd reread the service definitions.

## Start automatically

```bash
sudo systemctl enable --now infocus-portal infocus-worker
```

Starts both services and enables startup after reboot. If they were already running and you changed their definitions, apply the changes with:

```bash
sudo systemctl restart infocus-portal infocus-worker
```

Restarting briefly interrupts portal requests and ends the current worker process before starting replacements.

## Verify

```bash
sudo systemctl status infocus-portal infocus-worker --no-pager
```

Shows status and recent logs. Both should report `active (running)`.

```bash
curl -I http://127.0.0.1:3200/login
```

Checks the internal web server. Expect HTTP 200 before SSO is enabled; a redirect is expected when Microsoft SSO is the entry point.

## Troubleshoot

```bash
sudo journalctl -u infocus-portal -u infocus-worker -n 100 --no-pager
```

Displays the latest service logs. The web service is private to this VM; Nginx exposes it through HTTPS. Keep ports 3200 and 5432 closed to public inbound traffic. A second application should have its own service names, Linux account, folder, port, and database.
