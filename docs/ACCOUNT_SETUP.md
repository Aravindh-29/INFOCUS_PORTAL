# Setup Admin and Azure tenancy

## First installation

After configuring `.env.local` and installing dependencies, run these commands in the application folder:

```bash
npm run db:migrate
npm run db:verify
npm run db:bootstrap
npm run build
```

Migrations create the tables. Bootstrap creates the local setup Admin separately. In `.env.local`, `BOOTSTRAP_ADMIN_USERNAME` controls its login alias (default `admin`, case-insensitive). Its internal account remains `admin@infocus.local`.

Set `BOOTSTRAP_ADMIN_PASSWORD` to a unique password of 12–200 characters for a new account. You may clear this variable after creating the account. Existing passwords, status and roles are never reset by rerunning bootstrap or migrations.

Use `AUTH_MODE=bootstrap` and HTTPS for the setup login on a public server. Localhost is supported for local testing. Enabling Microsoft SSO disables local password login, including the setup Admin.

## Change a local password

Open the account menu and select **Change password**. Enter the current password, new password and matching confirmation. All sessions for that account are signed out after a successful change. Sign in again with the new password. Microsoft account passwords are managed by your organisation in Microsoft.

## Reset the local setup Admin password in the portal

Sign in with any active INFOCUS Admin account. In **Administration → Users & access**, select **View / Edit** for `admin@infocus.local` and choose **Reset password**. Enter the new password twice and save. Resetting signs out the local setup Admin's sessions and records the administrator who performed the reset in audit history. If you reset your own password, sign in again.

## Recover a forgotten local setup Admin password on Ubuntu

Sign in to the application server with SSH. From the portal directory, run the recovery script as the service account that can read `.env.local`.

```bash
bash hosting/reset_local_admin_password.sh
```

Enter and confirm the new password at the hidden prompts. Recovery updates the active local `admin@infocus.local` account, signs out its sessions, clears its password attempt limits, and records the recovery in audit history. The new password takes effect immediately. When Microsoft SSO is enabled, continue signing in through Microsoft.

## Change Azure tenancy

This is a destructive reset, not an ordinary credential update. For a secret rotation in the same tenant, update the secret in Directory sync instead.

1. Back up the database and ensure the active local setup Admin password is known. Bootstrap does not reset an existing password.
2. Ensure `.env.local` has `AUTH_MODE=bootstrap` and the correct HTTPS `APP_URL`. Restart services if those values change.
3. Open **Administration → Azure integration → Directory sync → Change tenancy**.
4. Read the counts and deletion notice. Enter the **local setup Admin password**, type **CHANGE TENANT**, and select **Confirm change tenancy**.
5. Everyone is signed out. Sign in as the local setup Admin, then save the new tenant ID, application ID and secret in Directory sync.
6. Sync the new directory. Activate the imported employees, assign portal roles and hierarchy, test Microsoft sign-in, then enable SSO. Configure mailbox sending separately before enabling it again.

The reset keeps only the local setup Admin. It removes all other users, including Microsoft administrators. It clears **all** timesheets, leave requests, leave balances, project assignments, hierarchy, notifications and email delivery history, including any belonging to the setup Admin. It preserves companies, project definitions, company configuration and audit history. Project approvers are cleared. The setup Admin password is preserved.

SSO, directory sync and mailbox sending are disabled. Sessions and unfinished sign-ins are revoked. A disconnected marker prevents old Azure environment credentials from reconnecting automatically. Saving a new connection replaces that marker. Reset is refused while a directory sync or mail delivery job is running.

## Updating an existing installation

Back up the existing database before migrating. Pull the code, run `npm ci` and `npm audit`, then apply `npm run db:migrate` and `npm run db:verify` before starting the new build. This release includes migrations `013_mailbox.sql` and `014_password_change.sql`; run the migration command rather than editing existing tables manually. Migrations preserve existing accounts and do not change their passwords.

Build and restart the portal and worker using your deployment procedure. A clean dependency audit means no known advisories were reported for that installed lockfile at check time; it is not a guarantee against future vulnerabilities.
