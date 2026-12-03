# Three-step Ubuntu hosting

Run from the cloned portal folder as your normal Ubuntu login. No Nginx or certificate is needed for this temporary IP test. The scripts use the checkout's current path and run the app as the user invoking sudo.

## 1. Install frameworks

```bash
sudo bash "hosting/step 1 install application frameworks.sh"
nano .env.local
```

Installs Node.js 24, npm, Git, compiler tools, and the locked application libraries. React and Next.js are installed by npm. Creates .env.local only if missing, with owner-only permissions.

Fill APP_URL (http://YOUR_PUBLIC_IP:3200), BOOTSTRAP_ADMIN_USERNAME, BOOTSTRAP_ADMIN_PASSWORD, DB_NAME, DB_USER and DB_PASSWORD in this ONE file. Keep HOST=0.0.0.0 and PORT=3200. If using an existing .env.local, copy the missing variable names from hosting/.env.example. Quote passwords containing # or spaces. Use a separate database and port for each application.

## 2. Install PostgreSQL and apply schema

```bash
sudo bash "hosting/step 2 install postgresql and schema.sh"
```

Installs PostgreSQL, creates the dedicated database account and database, writes the encoded DATABASE_URL automatically to .env.local, applies all migrations, verifies tables and creates the initial Admin. A masked database link is printed. No manual copying of the URL is needed.

Existing database passwords and Admin accounts are preserved. Use the existing database password on reruns. Changing BOOTSTRAP_ADMIN_PASSWORD later does not reset an existing Admin. The username is a configurable login alias for the fixed internal account admin@infocus.local. After creating the Admin you may blank the bootstrap password. Keep the username consistent across restarts. Do not commit .env.local to Git.

## 3. Build and create services

```bash
sudo bash "hosting/step 3 create application services.sh"
```

Builds the app and installs infocus-portal and infocus-worker systemd services. They start after VM reboot and restart after crashes. Port 3200 is for INFOCUS; SERV-IT can continue on 5000.

Allow TCP 3200 from YOUR IP in the AWS security group (and UFW if enabled), then open the APP_URL and log in. Do not expose PostgreSQL port 5432.

ALLOW_INSECURE_HTTP_LOGIN=true is an explicit testing option: HTTP sends credentials and sessions without encryption. Restrict access to your IP. With HTTPS later, set APP_URL to your HTTPS domain, ALLOW_INSECURE_HTTP_LOGIN=false and HOST=127.0.0.1, rerun step 3 and close public port 3200. Enabling SSO always disables local password login.

## Checks

```bash
sudo systemctl status infocus-portal infocus-worker --no-pager
sudo journalctl -u infocus-portal -u infocus-worker -n 50 --no-pager
sudo systemctl restart infocus-portal infocus-worker
```

Restart services after .env.local changes. Host or port changes require rerunning step 3. Step 3 stops existing INFOCUS services before rebuilding: if the build fails, correct the error and rerun it. This is a basic installer, not a zero-downtime update workflow. Back up your database before updates/migrations. Existing nginx and dbbackup service examples are optional advanced setup; they are not required for these steps. The old shell deployment scripts in scripts/ were replaced; runtime migration/bootstrap/worker helpers remain required.
