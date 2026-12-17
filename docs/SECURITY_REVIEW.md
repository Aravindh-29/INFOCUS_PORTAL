# Security review — 2 December 2026

## Scope

Targeted review of the INFOCUS Company Portal repository, installed dependencies, local production build and local API. This is not a penetration test or a guarantee that every vulnerability has been found. The static website, ticketing application, AWS host, DNS, Nginx installation and live Entra tenant were outside this review.

## Verified results

- `npm audit --json`: zero known advisories across production and development dependencies (295 dependencies reported).
- Production build and TypeScript compilation: passed.
- Request-body and login-policy regression tests: 8 passed.
- Domain and database authorization/workflow tests: 19 passed.
- Configuration, reporting, automation and access tests: 14 passed.
- Notification ownership and hierarchy tests: 9 passed.
- Live HTTP checks: 14 passed, covering nine unauthenticated API routes, origin rejection, invalid JSON content type, malformed JSON, oversized payload and frame protection.
- Database tests ran against `infocus_portal_test`, not the operational schema.
- Git ignore checks exclude environment files, saved Azure secrets, local credentials and private keys. No such secrets are tracked in the current repository index. This is not a historical repository secret scan.

## Fixed

Request size was checked only after JSON bodies were fully buffered. URL-encoded report filters had no application-level size limit. Both now use a shared streaming reader that enforces a 100,000-byte limit and cancels oversized streams. The checks cover absent or misleading Content-Length headers, multibyte UTF-8 and chunked input. JSON content types must match application/json exactly (parameters such as charset are allowed).

Run the regression checks with `npm run test:security`. Existing authorization tests also verify that employees cannot access other employees' records, alter company configuration, self-approve leave or acknowledge other users' notifications.

## Deployment requirements and limits

- Bootstrap now requires an explicit 12–200 character BOOTSTRAP_ADMIN_PASSWORD for a new account. On upgrades from earlier releases, change any setup password that still uses the former shared default. The bootstrap command does not rotate an already-created password. Enable and verify Microsoft SSO before general use; enabling SSO blocks all local logins and invalidates local sessions.
- HTTPS, restricted database access, private Entra configuration storage, host patches and backups must be verified on the deployed server. Local tests cannot establish their correctness remotely.
- Dependencies can acquire new advisories after this review; rerun npm audit before release and regularly thereafter.
- The full historical HTTP fixture suite assumes old demo accounts. It was not run against operational data; targeted read-only/rejection checks were used instead.
- Microsoft credential entry, MFA, tenant policy and the complete remote SSO exchange were not retested in this review.

## Second review: Azure and session hardening

Confirmed and fixed:

- Entra session freshness was based on the employee's most recent sign-in. A second sign-in could therefore revive another browser's stale session. Freshness now uses each session's own creation timestamp; invalid duration settings fall back to finite limits.
- A directory credential save and SSO toggle could race and overwrite the login mode. Both now share the same PostgreSQL advisory lock. An attempted toggle during sync returns a retryable 409. SSO changes are audited without credentials.
- The last-Admin check counted local accounts even when SSO prevented those accounts from signing in. It now requires another active administrator eligible under the actual login mode and configured tenant.
- Replacing a browser's local session cookie left its old server token valid. Issuing a session now revokes the prior browser session.
- Invalid SSO callbacks now reject missing or oversized state/browser values before performing Microsoft discovery.
- Tenant/client UUIDs are normalized, saved settings are validated, and failed atomic configuration writes clean up temporary secret files.

Validation for this pass: 65 automated tests passed (11 security policy/body tests, 9 Azure security tests, 19 domain/workflow tests, 14 completion tests, 9 notification tests and 3 dashboard tests). Production build and TypeScript compilation passed. A fresh npm audit again reported zero known advisories.

Azure tests use a temporary fake connection file, fake Microsoft Graph responses and the isolated test schema. They cover non-admin rejection, a required active Microsoft Admin, concurrent sync/toggle locking, local session revocation, the last usable administrator, refusal to send a Graph bearer token to an unexpected pagination host, and preservation of local role/activation decisions. They do not make changes to the live tenant or prove the tenant's MFA/Conditional Access policies.

The Azure client secret remains in a private server-side configuration file, not an encrypted vault. It is never returned by the settings API. Deployment must protect the file with OS permissions, encrypted storage/backups and a restricted service account. Server compromise is outside the protection supplied by hiding the secret in the UI.

Commands: `npm run test:security` and `npm run test:azure-security` (the latter requires `.env.test.local` with `DATABASE_SCHEMA=infocus_portal_test`).
