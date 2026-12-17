# Second portal deployment checklist · 17 December 2026

**Release decision: ready for staging. Production sign-off is pending.** This report covers the INFOCUS second portal served locally on port 3201. The original portal and public website are separate applications.

The first release candidate passed a clean locked install, a production build without local secrets, and 176 automated tests across 38 test files. The Node test runner counts nested tests in these totals. A synthetic administrator also opened all 16 sidebar destinations in a browser. A real Microsoft tenant, Exchange inbox and production host were unavailable for this review.

## V2 new view

The subsequent V2 run passed all 187 application tests across 40 files, including the date-filtered audit history and retention switch. A further six regression tests cover five historical Windows migration files whose line endings differ from Git. A clean production build passed with the locked dependencies. The dependency registry reported zero known advisories at verification time.

The tagged source includes 24 migrations. The first 14 have the same Git blob IDs as the previous release. An isolated upgrade applied the ten new migrations, retained its test employee and passed checksum verification. Repeating the migration run applied nothing. The production acceptance checks below still apply. [Tagged upgrade procedure](DEPLOYMENT_UPDATES.md)

## Verification results

| Check | Result | Evidence |
|---|---|---|
| Dependency install and build | Passed | A separate directory with a fresh `npm ci` built successfully with Next.js 16.4.6 and TypeScript. The application checkout also built successfully. |
| Dependency advisories | Passed for this lockfile on 17 Dec | Live `npm audit --include=dev --audit-level=low` reported zero advisories, including dev dependencies. The result applies to advisories known to the registry at the time of the check. [npm audit documentation](https://docs.npmjs.com/cli/v11/commands/npm-audit/) |
| Offline and unit suites | 71 passed | 17 files covering input validation, authentication policy, safe session return, calendars, report filters and Excel, chart totals, email templates, mail transport, backup retention and error handling. |
| PostgreSQL integration | 101 passed | 18 files run serially in a disposable local database, covering data ownership, staffing, hierarchy, leave, timesheets, WFH, reporting, audit events, notifications, mailbox state, Entra settings and session revocation. |
| HTTP integration | 4 passed | Three files exercised the production build on isolated port 33217. Synthetic Admin, HR and Employee accounts covered sign-in, anonymous rejection, role boundaries, password change, request origins, filtered workbooks and logout. |
| Browser navigation | 16 of 16 opened | Signed in with a disposable Admin, navigated every sidebar destination, checked the rendered report tables and chart sections, and found no browser console errors during the tour. The HTTP pass also opened employee, company and project details and retrieved project-member hours. |
| Database migration and upgrade checks | Passed locally | All 22 source migrations match the snapshot in order. Fresh installation and a second application of the migrations succeeded. The current preview schema has 22 matching checksums and 31 information-schema tables. A fixture missing migration 022 failed verification as expected. |
| Backup and restoration | Passed locally | A PostgreSQL custom-format backup was restored into another disposable database. All 30 base tables and 294 fixture rows matched. Backup-failure and retention tests also passed. |
| Developer data exclusion | Checked in release archive | The source archive uses an explicit list of application paths. App source, test code, lockfile, hosting templates and upgrade instructions are included. Runtime environment files, saved Entra secrets, local credential rosters, databases, logs and machine-specific builds are excluded. The workflow records created for this review were confined to disposable test databases. |

## Screen and workflow checklist

| Screen | Verification |
|---|---|
| Personal Staffing Page | Opened the signed-in page. Database tests covered staffing assignments, hierarchy and scoped details. |
| myTime → Dashboard | Rendered effort charts, calendar and project breakdown. Tests checked saved effort observations and summaries. |
| myTime → Fill timesheet | Rendered the timesheet editor. Tests covered saving entries, validation, dates and ownership. |
| myTime → Work from home | Rendered the employee request list. An employee submitted a synthetic request and an assigned reviewer approved it over HTTP. One approved day matched the table, summary and Excel export. |
| Leave management → Overview | Rendered balances and the leave calendar. Date tests covered holidays and non-working days. |
| Leave management → My requests | Opened request history. Database tests exercised leave submissions, balances and request lifecycle. |
| Approvals → Leave approvals | Opened the approval inbox. Database tests covered reviewer eligibility, competing decisions and reassignment. |
| Approvals → WFH approvals | Opened the assigned-request inbox. Tests covered first decision, rejection, cancellation, self-approval restrictions and duplicate decisions. |
| Workforce → Timesheet Reports | Recorded-time and WFH tables rendered. WFH Graphical displayed both chart sections. Tests checked grouping, filtered cards, projected days and exports across pages. The populated HTTP fixture returned 1,534 time entries. |
| Workforce → Leave reports | Rendered the leave table and chart sections. Tests checked date clipping, half-days, status grouping and workbook totals. The populated fixture returned 55 leave rows. |
| Workforce → Employee directory | Directory and profile loaded. Scoped employee leave and effort endpoints returned expected responses. |
| Workforce → Companies & projects | Directory, company detail, project team and member hours loaded. Admin and HR saw the company controls and created and edited companies. The Employee account had read-only company access. |
| Administration → Configuration | Rendered the configuration page. Local tests covered policies, automation, holidays and leave settings. |
| Administration → Users & access | Rendered the users list. Database tests covered local users, reviewer hierarchy and role restrictions. |
| Administration → Azure integration | Rendered the integration screen. Local tests covered secret masking and guarded reveal, sync, SSO enablement and tenant reset using test settings and simulated provider responses. |
| Administration → Audit history | Rendered recorded actions. Integration tests checked audit records and exclusion of credential values from tested events. |

## Authentication, routing and mail checklist

| Area | Result and coverage |
|---|---|
| API inventory | Reviewed all 21 API paths: local login, password, logout, workspace, admin, configuration, Azure, mailbox, email templates, notifications, overview, efforts, employee leave detail, leaves, timesheets, reports, report table, report export, project-member reports, WFH and WFH export. Reviewed the sign-in, callback, retry, login and change-password routes. |
| Identity and isolation | Checked server-side actor lookup, active account and roles, own-record reads, assigned reviewer decisions, scoped notification reads and Admin-only settings. Company creation and editing use the same Admin-or-HR rule in the API and on screen. |
| Sessions | Verified absolute expiration, credential-change revocation, logout, session return, and handling of 401 versus a provider outage. The default lifetime is 8 hours, configurable from 1–12. Directory freshness checks run independently. There is no separate idle timeout. |
| Request protection | Checked origin validation, request-size limits, parameter validation and safe local return targets. Local HTTP tests checked HttpOnly/SameSite cookies and response headers. Verify the Secure cookie on the public HTTPS deployment. |
| Entra | State, nonce, PKCE, one-use sign-in attempts, return handling, staged activation and SSO disabling local sign-in have source/test coverage. Production tenant consent, callback and Conditional Access require a live test. |
| Mail eligibility and confidentiality | Checked transactional outbox, event templates, employee/reviewer/client routing, distinct recipients and event categories. WFH additional contacts receive applicable WFH notices. A tested WFH workbook omitted private reasons and decision comments. Mail claims now recheck the current recipient and mailbox settings. |
| Delivery and worker | Microsoft Graph transport was tested with simulated responses, including retryable token failures, accepted submissions and ambiguous delivery handling. In the local preview, Entra was unconfigured, mailbox delivery was disabled, no sender was configured and no recent worker heartbeat was recorded. Inbox arrival and production worker scheduling remain open. |

## Changes made during verification

- Fresh installs require a unique, explicitly configured bootstrap administrator password of 12–200 characters. Bootstrap rejects missing and placeholder passwords. Reruns preserve an existing account. The hosting template defaults to a loopback listener and HTTPS sign-in.
- Public bootstrap login discards unrelated account identifiers before allocating database throttle records. Resetting the Azure tenancy now rechecks the requesting administrator and rejects an initial setup credential still marked for rotation.
- Database verification now checks the complete migration set in both directions and checks each file's checksum.
- Mail delivery rechecks the active recipient, address, category and mailbox settings when claiming a queued message. Token response decoding failures before sending go through the retry path.
- The WFH graphical report now includes employee and status charts derived from all filtered working days across pages.
- The company directory and company details now show Create company and Edit company to Admin and HR, matching the approved server-side policy.

## Production acceptance checklist

| Status | Owner check | Acceptance evidence |
|---|---|---|
| Passed | Company and project permissions | On the final build, 12 authenticated HTTP checks and 15 control checks across nine role/view combinations passed. Company names and registration changes persisted for Admin and HR. Employee writes returned 403. Only Admin could create and edit projects. |
| Open | Microsoft sign-in and directory sync | On the real HTTPS hostname, verify the registered callback, consent, an active Microsoft Admin and Employee login, disabled-user behavior and a successful sync. Confirm the intended local-login policy with SSO enabled. |
| Open | Exchange mail and worker | Start the supervised worker, check its heartbeat and use an approved test mailbox and recipient. Submit a test workflow, confirm the intended recipients, check the outbox result, and verify receipt in Exchange. Graph acceptance alone does not establish inbox delivery. |
| Open | Host and recovery | Check TLS and redirects, Secure cookies, proxy limits, private application/database ports, filesystem permissions and monitoring. Preserve `.env.local` and `.env.entra.json` when present. Rehearse an upgrade and recovery using the production backup before promotion. |
| Open | Reviewer routing and scale | Confirm production managers/HR reviewers and employee roles. Six of the ten local preview accounts currently have no eligible WFH reviewer. Use representative production volumes for response-time and export-memory checks. Table reports load all matching rows for client-side filtering. |

**Residual observations.** The CSP allows inline scripts/styles, local authentication uses identifier-based throttling, and an idle-session cutoff would need a separate policy. WFH notification links lead to the relevant date-filtered list. Table and Graphical modes have independent filter state. The browser tour used a desktop Admin session. Device/accessibility certification, production-scale load testing, live Microsoft delivery and a production infrastructure assessment were outside the verified results.

**Upgrade notes.** Migration 011 converts older timesheets to Saved and updates the approval workflow. Migrations 018 and 020 change reviewer routing for pending requests. Migration 022 retires additional-contact leave mail. Before upgrading an older database, review which of these are pending, preserve the original configuration and rehearse the upgrade on a restored copy. Existing integration state spans PostgreSQL, server-side Entra configuration and the Microsoft tenant. [Production update procedure](DEPLOYMENT_UPDATES.md) · [Mailbox setup](MAILBOX.md) · [Entra setup](ENTRA.md)
