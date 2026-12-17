# Three-step Ubuntu hosting

Run from the cloned portal folder using any Linux login on Ubuntu/Debian. The default configuration binds the portal to loopback behind an HTTPS reverse proxy. The scripts use the checkout's current path; the username does not need to be `ubuntu`.

- Normal user: run with `bash` or `sudo bash`. The scripts request sudo privileges when needed and run the application as that user.
- Root login: run with `bash` without sudo. The scripts create a dedicated non-root `infocus` service account automatically.
- To choose another existing service account, use `sudo INFOCUS_APP_USER=myuser bash hosting/step_1_install_application_frameworks.sh`. Supply the same override for steps 2 and 3 and later reruns.

Installing packages, PostgreSQL and system services requires root or sudo privileges. Keep the checkout under `/opt`, accessible to the chosen service user, rather than inside `/root`. The application itself never runs as root. These scripts still require an Ubuntu/Debian system with apt and systemd; supporting any login does not mean supporting every Linux distribution.

## 1. Install frameworks

```bash
sudo bash "hosting/step_1_install_application_frameworks.sh"
nano .env.local
```

Installs Node.js 24, npm, Git, compiler tools, and the locked application libraries. React and Next.js are installed by npm. Creates .env.local only if missing, with owner-only permissions.

Set APP_URL to the public HTTPS origin, plus BOOTSTRAP_ADMIN_USERNAME, DB_NAME, DB_USER and DB_PASSWORD. A fresh install also requires a unique BOOTSTRAP_ADMIN_PASSWORD of 12–200 characters. For production, keep HOST=127.0.0.1, PORT=3200 and ALLOW_INSECURE_HTTP_LOGIN=false. If using an existing .env.local, copy the missing variable names from hosting/.env.example. Quote passwords containing # or spaces. Use a separate database and port for each application.

## 2. Install PostgreSQL and apply schema

```bash
sudo bash "hosting/step_2_install_postgresql_and_schema.sh"
```

Installs PostgreSQL, creates the dedicated database account and database, writes the encoded DATABASE_URL automatically to .env.local, applies all migrations, verifies tables and creates the initial Admin. A masked database link is printed. No manual copying of the URL is needed.

Existing database passwords and Admin accounts are preserved. Use the existing database password on reruns. Changing BOOTSTRAP_ADMIN_PASSWORD later does not reset an existing Admin. The username is a configurable login alias for the fixed internal account admin@infocus.local. After creating the Admin you may blank the bootstrap password. Keep the username consistent across restarts. Do not commit .env.local to Git.

To change a local account password later, open the account menu in the portal and choose **Change password**. Enter the current password and a new password of at least 12 characters, then confirm it. Saving signs out all existing sessions; sign in again with the new password. Microsoft account passwords are managed in Microsoft, not in this form. When SSO is enabled, local login remains disabled.

## 3. Build and create services

```bash
sudo bash "hosting/step_3_create_application_services.sh"
```

Builds the app and installs infocus-portal and infocus-worker systemd services. They start after VM reboot and restart after crashes. Port 3200 is for INFOCUS; SERV-IT can continue on 5000.

Configure the HTTPS reverse proxy to forward to the loopback application port. Open your HTTPS APP_URL and log in. Keep application and database ports private.

For a temporary IP-only test, explicitly configure the HTTP APP_URL, HOST=0.0.0.0 and ALLOW_INSECURE_HTTP_LOGIN=true, restrict the port to the tester’s IP, then restore the production values before rollout. Enabling SSO always disables local password login.

## Checks

```bash
sudo systemctl status infocus-portal infocus-worker --no-pager
sudo journalctl -u infocus-portal -u infocus-worker -n 50 --no-pager
sudo systemctl restart infocus-portal infocus-worker
```

Restart services after .env.local changes. Host or port changes require rerunning step 3. Step 3 stops existing INFOCUS services before rebuilding: if the build fails, correct the error and rerun it. This is a basic installer, not a zero-downtime update workflow. Back up your database before updates/migrations. Existing nginx and dbbackup_service examples are optional advanced setup; they are not required for these steps. The old shell deployment scripts in scripts/ were replaced; runtime migration/bootstrap/worker helpers remain required.
