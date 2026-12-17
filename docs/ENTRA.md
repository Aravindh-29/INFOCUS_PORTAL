# First deployment and Microsoft Entra setup

## Initial administrator

1. Configure the deployment environment with DATABASE_URL, APP_URL (for example https://infocuscs.com), and AUTH_MODE=bootstrap. Use HTTPS on a public domain.
2. Install dependencies and run npm run db:migrate from the portal directory.
3. Run the following in the Linux shell. Enter the intended setup password at the prompt:

```bash
read -s -p "Setup Admin password: " BOOTSTRAP_ADMIN_PASSWORD
printf '\n'
export BOOTSTRAP_ADMIN_PASSWORD
npm run db:bootstrap
unset BOOTSTRAP_ADMIN_PASSWORD
```

4. Build and start the portal. Sign in at /login with username Admin and the supplied password. The account email is admin@infocus.local. It starts Active with the Admin role and no hierarchy.

The bootstrap command only creates this account when absent. Re-running it preserves the existing password, status, roles and hierarchy. Passwords are stored as salted scrypt hashes. It does not import demo accounts or change other users. AUTH_MODE=bootstrap only allows this local Admin account; AUTH_MODE=local is limited to localhost development. AUTH_MODE=entra disables local login entirely.

## Directory sync and SSO

1. Register a single-tenant Web application. Copy the Web redirect URI displayed in Administration → Azure integration into Authentication in the app registration.
2. Add Microsoft Graph Application permission User.Read.All and grant admin consent. Create a client secret and copy its Value.
3. In INFOCUS Directory sync, enter the tenant ID, client ID and secret. Save connection and sync.
4. New enabled Member accounts arrive as Inactive Employees with no hierarchy. In Users & access, manually activate users, assign INFOCUS roles and define Manager and HR Manager. No Entra app roles or role groups are required.
5. In Enterprise applications → Properties set Assignment required to No. Activate a synced user and assign Admin in INFOCUS. Use Test Microsoft sign-in to verify this administrator before switching login modes.
6. Enable Use Microsoft SSO as the login entry point. The local login endpoint now refuses all accounts, the login page uses Microsoft, and existing local sessions are invalidated. Continue with the tested Microsoft administrator. The setup Admin remains in the database but cannot use local login while SSO is enabled. If an authenticated Microsoft administrator deliberately switches SSO off, the configured AUTH_MODE determines whether local login is available again.
7. The running portal checks the directory every five minutes. Keep the server running for automatic sync. Use Sync now for an immediate check.

## Session lifetime and account checks

`SESSION_HOURS` controls the absolute browser/server session lifetime (default eight hours, allowed one to twelve). Using the portal or signing in on another device does not extend an existing session beyond that limit.

`ACCESS_MAX_AGE_SECONDS` controls background Microsoft account verification (default 900 seconds). It no longer forces the user to sign in every 15 minutes. The server uses the existing `User.Read.All` application permission to check that the account still exists, is enabled and is a directory Member. Portal roles and activation continue to be managed by INFOCUS administrators and are checked on each request. A confirmed deleted/disabled account revokes its sessions. A Microsoft network or permission failure returns a temporary verification error without silently granting access or discarding the session.

When a session actually expires or is revoked, protected API calls return the user to sign-in once. The selected portal page and report filters are restored after sign-in. Failed save/approve requests are never automatically replayed. OIDC return destinations are bound to individual sign-in attempts and restricted to the portal root page; external URLs and authentication/API routes cannot be used as return targets. Apply migration 017 before starting this version.

## Public deployment

Set APP_URL=https://infocuscs.com and restart the portal. Register https://infocuscs.com/auth/callback as a Web redirect URI. Set DNS and HTTPS reverse proxy routing to the portal server. The callback must match the displayed URI exactly.

The saved connection is in the server-only, git-ignored .env.entra.json in the portal working directory. Keep it on persistent private storage accessible only to the service account. Each deployment needs its own saved connection. Renew the secret before expiry in Directory sync; SSO uses the same connection.

See the in-app Guide for detailed steps and common errors.
