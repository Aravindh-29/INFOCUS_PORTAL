# Simplified hosting

For the current three-step Ubuntu installation, use [hosting/README.md](hosting/README.md). Configure `.env.local` once, then run the numbered scripts. Older instructions below may refer to the retired shell installer; use the hosting guide for new deployments.

# INFOCUS Consulting Services — installation and deployment

This is the **Company Portal** application: PSP, timesheets, leave requests, approvals, reports, Azure directory sync and Microsoft SSO.

Run every npm command inside the **second portal application folder**, where `package.json` and `package-lock.json` are located. Do not run commands in the parent workspace, static website, or TEMP VIEWS folder. These instructions create a fresh portal database and one setup Admin; they do not import demo users or timesheets.

## Choose your setup

- [Three-step Linux hosting scripts](hosting/README.md)
- [Setup Admin, password changes and changing Azure tenancy](docs/ACCOUNT_SETUP.md)

- [Production updates and rollback strategy](docs/DEPLOYMENT_UPDATES.md)
- [Nightly database backup service (03:00 Singapore, five archives)](dbbackup_service/README.md)

- [Linux server: Ubuntu 24.04, public IP, Nginx and HTTPS](#linux-server)
- [Windows: install and run locally](#windows-setup)
- [Microsoft Entra directory sync and SSO](#directory-sync-and-microsoft-sso)
- [Operations, backups and troubleshooting](#operations)

The Linux instructions assume a **new Ubuntu 24.04 x64 server**, a sudo account, a public IP, and a domain pointing to that server. The Windows instructions assume **Windows 10/11 x64 and PowerShell**. Do not replace an existing Nginx site or database used by another application.

| Item | Value used in this guide |
| --- | --- |
| Node.js | 24.x; commands below use 24.18.0, the version used for local verification |
| Database | PostgreSQL 16, database `infocus`, schema `infocus_portal` |
| Linux app folder | `/opt/infocus/portal` |
| Linux service account | `infocus` |
| Node listening address | `127.0.0.1:3200` |
| Example public IP | `203.0.113.10` — replace with your actual public IP |
| Example domain | `infocuscs.com` — use only if its DNS is under your control |
| Setup username | `Admin` (also accepts `admin@infocus.local`) |
| Initial password | Value of `BOOTSTRAP_ADMIN_PASSWORD` (12–200 characters) |

A new setup Admin requires a unique `BOOTSTRAP_ADMIN_PASSWORD` of 12–200 characters. The database stores a salted password hash. Existing accounts keep their passwords, roles and status; running bootstrap again does not reset them.

## Linux server

### 1. Connect to the server

From your Windows computer, open PowerShell:

```powershell
ssh ubuntu@203.0.113.10
```

Replace `ubuntu` with your server's SSH username and replace the IP. If your provider supplied a key:

```powershell
ssh -i "C:\Keys\server.pem" ubuntu@203.0.113.10
```

All commands below, until the Windows section, run in **Bash on the Linux server**, unless marked otherwise.

### 2. Install Linux packages

```bash
sudo apt update
sudo apt install -y ca-certificates curl xz-utils build-essential nano nginx postgresql postgresql-contrib ufw snapd
sudo systemctl enable --now postgresql nginx
```

Install Node.js 24 from the official distribution. These commands are for x64; for an ARM server replace `linux-x64` with `linux-arm64`.

```bash
mkdir -p /tmp/infocus-node-install
cd /tmp/infocus-node-install
curl -fLO https://nodejs.org/download/release/v24.18.0/node-v24.18.0-linux-x64.tar.xz
curl -fLO https://nodejs.org/download/release/v24.18.0/SHASUMS256.txt
grep ' node-v24.18.0-linux-x64.tar.xz$' SHASUMS256.txt | sha256sum --check -
```

Continue only if the checksum says **OK**:

```bash
sudo tar -xJf node-v24.18.0-linux-x64.tar.xz -C /usr/local --strip-components=1
node --version
npm --version
```

Node must report `v24.x`. The package requires Node >=24 and <25. Use the committed lockfile with `npm ci`; do not upgrade dependencies as part of this setup.

### 3. Copy only the portal source

On Linux, create a dedicated account and folder:

```bash
sudo useradd --system --create-home --home-dir /opt/infocus --shell /usr/sbin/nologin infocus
sudo install -d -o infocus -g infocus /opt/infocus/portal
```

If the account already exists, reuse it instead of running `useradd` again.

On your **Windows computer**, open PowerShell in the actual portal folder and create a source archive:

```powershell
Set-Location 'C:\Users\aravi\OneDrive\Desktop\Infocus\INFOCUS_COMPANY_PORTAL\INFOCUS_COMPANY_PORTAL_SECOND VIEW'
$archive = Join-Path $env:TEMP 'infocus-portal-source.tar.gz'
tar.exe -czf $archive package.json package-lock.json next.config.ts tsconfig.json next-env.d.ts src public scripts database docs hosting tests .env.example README.md
if ($LASTEXITCODE -ne 0) { throw 'Source archive failed' }
scp $archive ubuntu@203.0.113.10:/tmp/infocus-portal-source.tar.gz
```

If SSH needs a key, add `-i "C:\Keys\server.pem"` to `scp`. This archive intentionally excludes `.env.local`, `.env.entra.json`, `node_modules`, `.next`, logs and the local database. A fresh server needs its own connection settings.

Back on **Linux**:

```bash
sudo tar -xzf /tmp/infocus-portal-source.tar.gz -C /opt/infocus/portal
sudo chown -R infocus:infocus /opt/infocus/portal
```

The archive must contain `package.json` directly at its root, not another parent directory.

### 4. Create the PostgreSQL database

Open the PostgreSQL console:

```bash
sudo -u postgres psql
```

Run these commands **inside psql**:

```sql
CREATE ROLE infocus_app LOGIN;
\password infocus_app
CREATE DATABASE infocus OWNER infocus_app;
\q
```

The password command asks twice. Save that database password; it is separate from the Admin login password. This dedicated database role owns only this portal database and is not a PostgreSQL superuser. On an existing deployment, reuse the database and skip creation.

### 5. Configure the application

```bash
sudo -u infocus cp /opt/infocus/portal/.env.example /opt/infocus/portal/.env.local
sudo -u infocus nano /opt/infocus/portal/.env.local
```

If `nano` is missing, install it with `sudo apt install -y nano`. Set the following values:

```dotenv
DATABASE_URL=postgresql://infocus_app:YOUR_URL_ENCODED_DB_PASSWORD@127.0.0.1:5432/infocus
DATABASE_SCHEMA=infocus_portal
DATABASE_SSL_CA_FILE=
APP_URL=https://infocuscs.com
AUTH_MODE=bootstrap
ENTRA_TENANT_ID=
ENTRA_CLIENT_ID=
ENTRA_CLIENT_SECRET=
ACCESS_MAX_AGE_SECONDS=900
SESSION_HOURS=8
```

Replace the password and domain. If the database password contains characters such as `@`, `#`, `%`, `/` or `:`, URL-encode it in `DATABASE_URL` (`@` becomes `%40`, for example). Do not encode the whole connection URL. Leave the SSL CA field empty for PostgreSQL on this same machine. For a remote database, use the database provider's trusted CA file and private connectivity.

`APP_URL` is the browser address, without `/auth/callback`. It must match the real public origin. `AUTH_MODE=bootstrap` allows only the setup Admin before SSO is enabled; public login requires HTTPS. The internal Node connection can remain plain HTTP on loopback.

```bash
sudo chmod 600 /opt/infocus/portal/.env.local
```

### 6. Install dependencies, migrate and create Admin

Open a shell as the service account:

```bash
sudo -u infocus -H /bin/bash
cd /opt/infocus/portal
npm ci
npm run db:migrate
```

Stop if any command fails. Create the setup account:

```bash
read -s -p "Setup Admin password: " BOOTSTRAP_ADMIN_PASSWORD
printf '\n'
export BOOTSTRAP_ADMIN_PASSWORD
npm run db:bootstrap
unset BOOTSTRAP_ADMIN_PASSWORD
```

Enter a unique initial password of 12–200 characters to create the setup Admin. Rerunning the command preserves the existing password, status, roles and hierarchy. It does not reset an existing account. You can also configure the initial password in `.env.local` and run `npm run db:bootstrap` directly.

Build the application:

```bash
npm run build
exit
```

Do not run the demo seed scripts on this deployment. Migrations create the tables and defaults; the bootstrap command creates the one administrator.

### 7. Run the web app and approval worker as services

Ready-to-install unit files and explained installation commands are available in [linux_services](hosting/linux_services/README.md). You can copy those files instead of creating them manually below.

Create the web service:

```bash
sudo tee /etc/systemd/system/infocus-portal.service > /dev/null <<'EOF'
[Unit]
Description=INFOCUS company portal
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
Type=simple
User=infocus
Group=infocus
WorkingDirectory=/opt/infocus/portal
Environment=NODE_ENV=production
ExecStart=/usr/local/bin/node --env-file=.env.local node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3200
Restart=on-failure
RestartSec=5
TimeoutStopSec=30
UMask=0077
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF
```

Create the automatic leave approval worker:

```bash
sudo tee /etc/systemd/system/infocus-worker.service > /dev/null <<'EOF'
[Unit]
Description=INFOCUS leave approval worker
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
Type=simple
User=infocus
Group=infocus
WorkingDirectory=/opt/infocus/portal
Environment=NODE_ENV=production
ExecStart=/usr/local/bin/node --env-file=.env.local --experimental-strip-types scripts/approval-worker.ts
Restart=on-failure
RestartSec=5
TimeoutStopSec=30
UMask=0077
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now infocus-portal infocus-worker
sudo systemctl status infocus-portal infocus-worker --no-pager
curl -I http://127.0.0.1:3200/login
```

Expect both services to be **active (running)**. Before SSO, `/login` normally returns HTTP 200. After SSO, a redirect is expected. The web app runs directory sync every five minutes. The worker checks automatic leave approvals, queued mail and audit retention every minute. Run one web instance and one worker for this deployment. The saved Azure connection is a server-local file.

Audit history is retained indefinitely by default. In **Audit history → Retention settings**, an administrator can switch automatic cleanup on or off and save the policy. Switching it off pauses deletion and remembers the last saved period. Enabling cleanup or changing the period removes up to 1,000 events older than the configured number of 24-hour days. The worker removes further expired events in batches of up to 1,000 per tick.

### 8. Point DNS and open the firewall

At your DNS provider, create an **A record** for `infocuscs.com` pointing to the server's actual public IP. If the domain already serves your static website, use a separate name such as `portal.infocuscs.com` and replace the domain everywhere in this guide. Do not point an existing live website away unintentionally.

Allow inbound TCP **80** and **443** in the cloud security group/firewall. Allow SSH **22** only from your administration IP where possible. Do not expose **3200** or **5432** publicly.

On a fresh Ubuntu host with standard SSH port 22:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
sudo ufw status
```

If SSH uses another port, allow that port before enabling UFW. Keep your current SSH session open while checking access.

### 9. Configure Nginx HTTP routing

A ready-to-install configuration for `portal.infocuscs.com`, with explained installation and HTTPS commands, is available in [nginx](nginx/README.md). Use it for a fresh setup; do not overwrite an existing Certbot-managed HTTPS configuration with the initial HTTP file.

Create this file on the **new server**. Replace the domain and example IP before saving:

```bash
sudo nano /etc/nginx/sites-available/infocus-portal
```

Full initial configuration:

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name infocuscs.com 203.0.113.10;

    client_max_body_size 1m;
    access_log /var/log/nginx/infocus-access.log;
    error_log /var/log/nginx/infocus-error.log;

    location / {
        proxy_pass http://127.0.0.1:3200;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
        proxy_buffering off;
    }
}
```

Enable only this new site; keep unrelated sites intact:

```bash
sudo ln -s /etc/nginx/sites-available/infocus-portal /etc/nginx/sites-enabled/infocus-portal
sudo nginx -t
sudo systemctl reload nginx
```

Skip the `ln -s` command if the link already exists. Continue only if `nginx -t` succeeds.

Open `http://203.0.113.10/login` from your computer to check public-IP routing. Seeing the login page confirms the route. **Do not log in over public HTTP.** With the configuration above, public login is intended at the HTTPS domain and origin checks will reject attempts from a different address.

### 10. Add HTTPS with Certbot

First check that `http://infocuscs.com/login` reaches this server. If DNS has an AAAA record, its IPv6 destination must also reach this server; remove an incorrect AAAA record before issuing the certificate.

For a fresh host without an existing Certbot installation:

```bash
sudo snap install core
sudo snap refresh core
sudo snap install --classic certbot
sudo /snap/bin/certbot --nginx -d infocuscs.com --redirect
```

Enter your certificate contact email and accept the Let's Encrypt terms. Certbot obtains a certificate and updates the Nginx site to serve HTTPS and redirect HTTP. If Certbot is already installed using another method, use that installation instead of installing a second copy.

```bash
sudo nginx -t
sudo systemctl reload nginx
sudo /snap/bin/certbot renew --dry-run
curl -I https://infocuscs.com/login
```

The renewal dry run should succeed. Snap schedules renewal automatically. The final Nginx configuration will include TLS certificate paths and the proxy settings from step 9. The following is a complete equivalent configuration for reference **after the certificate exists**; if Certbot named the certificate differently, use paths reported by `sudo /snap/bin/certbot certificates`:

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name infocuscs.com 203.0.113.10;
    return 301 https://infocuscs.com$request_uri;
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name infocuscs.com;

    ssl_certificate /etc/letsencrypt/live/infocuscs.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/infocuscs.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_session_cache shared:INFOCUS_SSL:10m;
    ssl_session_timeout 1d;

    client_max_body_size 1m;
    access_log /var/log/nginx/infocus-access.log;
    error_log /var/log/nginx/infocus-error.log;

    location / {
        proxy_pass http://127.0.0.1:3200;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
        proxy_buffering off;
    }
}
```

Do not append this as a second duplicate site. Normally keep the configuration generated by Certbot. If you replace it with the equivalent block, repeat `nginx -t`, reload, and the renewal dry run.

### 11. Log in and check the application

Open **https://infocuscs.com/login**:

| Field | Value |
| --- | --- |
| Username | `Admin` |
| Password | Your configured initial password of 12–200 characters |

Verify the Admin menu opens, then configure company policy and Azure integration. New deployment data is empty apart from database defaults and the setup Admin.

### If you have only a public IP and no domain yet

Use the public IP to check Nginx routing, but finish DNS and HTTPS before public login or SSO. This app does not permit bootstrap login over a public HTTP origin.

For temporary setup without public HTTP credentials, use an SSH tunnel:

1. Set the server's `APP_URL=http://localhost:3200` temporarily, keep `AUTH_MODE=bootstrap`, then restart both portal services.
2. On your computer, ensure local port 3200 is free. Run:

   ```powershell
   ssh -N -L 3200:127.0.0.1:3200 ubuntu@203.0.113.10
   ```

3. Keep that terminal open and browse `http://localhost:3200/login`. The connection to the remote server travels inside SSH.
4. When DNS and HTTPS are ready, restore `APP_URL=https://infocuscs.com`, restart services, and use the public domain. Update the Entra redirect URI before testing public SSO.

## Windows setup

### 1. Install Node.js 24

Open **PowerShell as Administrator**. Download and verify the official x64 installer:

```powershell
$nodeInstaller = Join-Path $env:TEMP 'node-v24.18.0-x64.msi'
$checksumFile = Join-Path $env:TEMP 'node-v24.18.0-SHASUMS256.txt'
Invoke-WebRequest 'https://nodejs.org/download/release/v24.18.0/node-v24.18.0-x64.msi' -OutFile $nodeInstaller
Invoke-WebRequest 'https://nodejs.org/download/release/v24.18.0/SHASUMS256.txt' -OutFile $checksumFile
$checksumLine = Get-Content $checksumFile | Where-Object { $_ -match ' node-v24\.18\.0-x64\.msi$' }
$expectedHash = ($checksumLine -split '\s+')[0]
if (-not $expectedHash -or (Get-FileHash $nodeInstaller -Algorithm SHA256).Hash -ne $expectedHash) { throw 'Node installer checksum mismatch' }
Start-Process msiexec.exe -ArgumentList ('/i "' + $nodeInstaller + '"') -Wait
```

Complete the Node installer with its default npm and PATH options. Close PowerShell, reopen it, and check:

```powershell
node --version
npm.cmd --version
```

Use `npm.cmd` in PowerShell to avoid execution-policy restrictions on `npm.ps1`.

### 2. Install PostgreSQL 16

If Windows Package Manager is available:

```powershell
winget install --id PostgreSQL.PostgreSQL.16 --exact --interactive --source winget
```

In the installer, include **PostgreSQL Server** and **Command Line Tools**, keep port **5432**, and set the `postgres` administrator password. Stack Builder add-ons are not needed. If `winget` is unavailable, use the official [PostgreSQL Windows installer](https://www.postgresql.org/download/windows/).

Check the service, then open psql (adjust the version folder if you installed another version):

```powershell
Get-Service *postgres*
& 'C:\Program Files\PostgreSQL\16\bin\psql.exe' -U postgres -h 127.0.0.1
```

Run inside psql:

```sql
CREATE ROLE infocus_app LOGIN;
\password infocus_app
CREATE DATABASE infocus OWNER infocus_app;
\q
```

Do not recreate the database if this is your existing portal installation.

### 3. Configure your portal folder

Copy the portal source to a folder such as `C:\Infocus\Portal`. It must contain `package.json`, `package-lock.json`, `src`, `public`, `scripts`, and `database`. Do not copy Linux node_modules into Windows or vice versa.

```powershell
Set-Location 'C:\Infocus\Portal'
Copy-Item .env.example .env.local
notepad .env.local
```

Only run `Copy-Item` on a fresh setup; do not overwrite an existing environment file. Set:

```dotenv
DATABASE_URL=postgresql://infocus_app:YOUR_URL_ENCODED_DB_PASSWORD@127.0.0.1:5432/infocus
DATABASE_SCHEMA=infocus_portal
DATABASE_SSL_CA_FILE=
APP_URL=http://localhost:3200
AUTH_MODE=bootstrap
ENTRA_TENANT_ID=
ENTRA_CLIENT_ID=
ENTRA_CLIENT_SECRET=
ACCESS_MAX_AGE_SECONDS=900
SESSION_HOURS=8
```

### 4. Install, migrate, and create Admin

```powershell
npm.cmd ci
npm.cmd run db:migrate
```

Stop if either command fails. Enter a unique initial password of 12–200 characters at the hidden prompt below.

```powershell
$setupSecret = Read-Host 'Setup Admin password' -AsSecureString
$env:BOOTSTRAP_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $setupSecret).Password
try {
    npm.cmd run db:bootstrap
    if ($LASTEXITCODE -ne 0) { throw 'Admin setup failed' }
} finally {
    Remove-Item Env:BOOTSTRAP_ADMIN_PASSWORD -ErrorAction SilentlyContinue
    $setupSecret.Dispose()
}
npm.cmd run build
```

### 5. Run the application and worker

In the first PowerShell terminal:

```powershell
Set-Location 'C:\Infocus\Portal'
npm.cmd start
```

In a second PowerShell terminal:

```powershell
Set-Location 'C:\Infocus\Portal'
npm.cmd run worker
```

Keep both terminals running. Open **http://localhost:3200/login** and sign in as **Admin** with the password supplied above. Press Ctrl+C in each terminal to stop them.

Alternatively, after a successful build, the supplied helper starts both processes in the background:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/start-local.ps1
```

Use either the two terminals or the helper, not both. The helper writes logs inside the portal folder; it does not create Windows services or restart the app after reboot. For an unattended public deployment, use the Linux systemd and Nginx instructions above.

For local development, replace `npm.cmd start` with `npm.cmd run dev`; keep the worker in a separate terminal.

## Directory sync and Microsoft SSO

The in-app **Administration → Azure integration → Guide** contains the same setup flow in simple steps.

1. In Microsoft Entra, register **INFOCUS Company Portal** as a **single-tenant** application.
2. Under **Authentication**, select the **Web** platform and add the correct redirect URI:

   | Environment | Web redirect URI |
   | --- | --- |
   | Local Windows or SSH tunnel | `http://localhost:3200/auth/callback` |
   | Public Linux domain | `https://infocuscs.com/auth/callback` |

   `APP_URL` must use the corresponding origin. Keep both registrations if both environments are still used. The actual domain must match exactly.

3. Copy the **Directory (tenant) ID** and **Application (client) ID** from the registration Overview.
4. Under **Certificates & secrets**, create a client secret and copy its **Value**, not Secret ID.
5. Under **API permissions → Microsoft Graph → Application permissions**, add **User.Read.All**. Grant admin consent. Verify the Type is **Application** and Status is **Granted**; Delegated is not sufficient for background sync.
6. In INFOCUS **Directory sync**, enter those three values and select **Save connection and sync**. Confirm **Succeeded** and the member count.
7. In **Users & access**, new synced users are **Inactive**, with Employee role and **Not defined** hierarchy. Activate users, assign their INFOCUS roles manually, and define their Manager and HR Manager. Entra app roles/group role mapping are not used.
8. In Entra **Enterprise applications → INFOCUS Company Portal → Properties**, set **Assignment required?** to **No** for this portal-managed access model.
9. Activate one synced Microsoft user as **Admin** in INFOCUS. In the **Microsoft SSO** tab, use **Test Microsoft sign-in** and verify that this person can enter as Admin. Keep the setup session open until this succeeds.
10. Enable **Use Microsoft SSO as the login entry point**. Every local password login is blocked, including setup Admin. Existing local sessions are invalidated. Continue using the tested Microsoft administrator.

The login page switches to Microsoft automatically. Password credentials remain stored but cannot be used while the SSO switch is enabled. A Microsoft administrator can deliberately switch it off; AUTH_MODE then controls local availability. Setting `AUTH_MODE=entra` also prevents local login regardless of the switch.

Azure connection details are stored in the server-only `.env.entra.json` in the portal folder. The running service must be able to create/replace that file. Keep it private and persistent across upgrades; do not put it in Git or a public download. Each separate deployment needs its own saved configuration. The secret is shown as dots and reused for sync and SSO.

## Operations

### Service status and logs on Linux

```bash
sudo systemctl status infocus-portal infocus-worker --no-pager
sudo journalctl -u infocus-portal -n 100 --no-pager
sudo journalctl -u infocus-worker -n 100 --no-pager
sudo tail -n 100 /var/log/nginx/infocus-error.log
```

After editing `.env.local`, restart the services:

```bash
sudo systemctl restart infocus-portal infocus-worker
```

Do not change the server clock to imitate sample dates. Ensure normal time synchronization with `timedatectl status`; Microsoft authentication depends on accurate time.

### Back up before upgrades

The database and saved Azure settings are separate. Preserve both, along with `.env.local` and any remote database CA file.

For the same-machine PostgreSQL setup:

```bash
sudo install -d -m 700 -o postgres -g postgres /var/backups/infocus
sudo -u postgres pg_dump -Fc -d infocus -f "/var/backups/infocus/infocus-$(date +%F-%H%M%S).dump"
sudo install -d -m 700 /var/backups/infocus-config
sudo cp -p /opt/infocus/portal/.env.local /var/backups/infocus-config/
# Run the next command only after the Azure connection file has been created.
sudo cp -p /opt/infocus/portal/.env.entra.json /var/backups/infocus-config/
```

Copy backups to private durable storage. Test restoring into a separate empty database before relying on them. Do not publish database backups or configuration files with the source archive.

### Update the application

Schedule downtime for this single-instance deployment. Back up first, stop the services, and replace only application source. Preserve `.env.local` and `.env.entra.json`. Then:

```bash
sudo systemctl stop infocus-portal infocus-worker
sudo -u infocus -H /bin/bash
cd /opt/infocus/portal
npm ci
npm run db:migrate
npm run build
exit
sudo systemctl start infocus-portal infocus-worker
```

Stop if migration or build fails; resolve it before starting the new release. Use forward migrations from `database/migrations`. Never execute the combined `database/schema.sql` snapshot over an existing database or modify an already-applied migration. Do not rerun demo seeds.

### Troubleshooting

| Problem | Check / fix |
| --- | --- |
| Nginx 502 Bad Gateway | Check the portal service and `curl -I http://127.0.0.1:3200/login`. Confirm the build succeeded and the proxy uses port 3200. |
| Public IP/domain cannot connect | Check cloud rules, UFW, DNS A/AAAA records, Nginx status and `sudo nginx -t`. |
| Request origin is not allowed | Open the exact origin in APP_URL. Do not mix domain, www, IP, HTTP and HTTPS. Restart after changing APP_URL. |
| Local sign-in is disabled | Check AUTH_MODE and SSO switch. Bootstrap requires HTTPS outside localhost. Once SSO is on, use your Microsoft Admin account. |
| Database connection refused / password failed | Check PostgreSQL service, connection URL, URL-encoded password and port. Keep the database private. |
| Migration permission denied | Use the role owning the dedicated portal database, or have the database administrator grant the needed schema permissions. |
| Graph 403 | Add User.Read.All as an Application permission, grant admin consent, then retry Sync now. |
| Microsoft redirect mismatch / AADSTS50011 | Match the Web redirect URI to the displayed callback and APP_URL exactly. |
| Microsoft login succeeds but access denied | Sync the same Microsoft account, activate it, and assign roles in INFOCUS. |
| Cannot save Azure settings | Confirm the portal working directory belongs to the service account and is writable. |
| Automatic leave decisions do not happen | Check the worker service and the enabled approval rules / waiting periods. |
| Automatic sync stops | Check the web service, last sync message, secret expiry and outbound Microsoft connectivity. |
| Certificate renewal fails | Check DNS, inbound port 80 and Certbot logs, then repeat the renewal dry run. |
| Port 3200 already in use | An app is already running. Inspect its process before stopping anything; do not start a duplicate. |

### Completion checklist

- Portal and worker run; Linux services are enabled after reboot.
- HTTPS domain loads without certificate errors.
- Setup Admin login works before SSO.
- Company policy is configured; no demo dataset was seeded.
- Directory sync succeeds and its next-run timer appears.
- A synced Active Admin can sign in with Microsoft.
- Enabling SSO blocks all local logins.
- Backups and certificate renewal checks succeed.

These are deployment instructions, not a claim that a remote server has already been deployed. The application build and local login were verified in the development environment. Validate the Linux server, DNS, certificate and tenant sign-in on your own deployment.

## Official references

- [Node.js 24.18.0 distribution and checksums](https://nodejs.org/download/release/v24.18.0/)
- [PostgreSQL Windows installation](https://www.postgresql.org/download/windows/)
- [NGINX proxy directives](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)
- [Certbot Nginx installation and HTTPS](https://certbot.eff.org/instructions?ws=nginx&os=snap)
- [Microsoft Entra application registration](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app)

For application-specific identity setup, see [docs/ENTRA.md](docs/ENTRA.md). Source code is under `src`, ordered database changes under `database/migrations`, and operational commands in `package.json`.
