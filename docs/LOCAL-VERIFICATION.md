# Local completion verification

Verified against the local Infocus portal and PostgreSQL on 30 November 2026. Live Entra tenant verification is pending.

## Checks passed

- TypeScript check and production Next.js build.
- Four checksummed database migrations applied in the actual portal schema; public ticketing tables preserved.
- Domain and database workflow suite: 16 reported tests including the enclosing database test.
- Completion suite: 9 reported tests including the enclosing test (configuration, automation, defaults, reports/Excel, live observations, local account hashing).
- Dashboard observation tests: 2.
- Authenticated HTTP suite: 1 test exercising all three logins, CSRF/origin checks, role rejection, filtered/full Excel workbooks, logout and response headers.
- Production dependency audit: zero known vulnerabilities at the time of this run.
- Browser: Employee dashboard and actual PSP; Admin configuration save, users and report filters; HR overview, employee profile/assignments and leave approval inbox. Actual business requests were not approved or declined during this browser pass; workflow transitions are covered by isolated database tests.

The browser download-event wait did not complete, so full Excel downloads were independently checked through authenticated HTTP responses and workbook parsing for both HR and Admin. Every expected sheet was present and Admin-only sheets were absent for HR.

## Start a functional review

1. Open http://localhost:3200 and use the three accounts in the ignored .local-credentials.txt.
2. As Admin, review Administration > Configuration. Confirm the actual working week, hours, schedule and time zone. Leave automatic approvals off until the waiting policy is agreed.
3. In Administration > Configuration > Leave, set the annual days for each leave type and add company holidays. Annual allowances apply to everyone immediately.
4. Under Workforce create a client and project. Set assignment dates and choose a different person as project approver. Under Approval hierarchy set manager, leave approver and HR partner.
5. As Employee, expand the project list on Fill timesheet. Click Edit effort for a day, enter hours, then Save draft. Reopen and confirm persistence. Submit a complete week.
6. Sign in as the assigned approver (HR or Admin for the three-account setup). Review the assigned time approvals. Each project has its own decision. Reopened approved weeks require fresh approval.
7. Request leave as Employee. Check the pending balance reservation, review as the assigned leave approver, and confirm the resulting balance and request status.
8. Open Workforce > Reports as HR/Admin. Filter by period/employee/client/project/status; compare grouped totals and download either workbook.
9. If automatic approvals are desired, configure the switches and waiting period. The background worker checks due records every minute; the check-now button uses the same validation. Inspect automation history and audit events for outcomes.

## Running services

scripts/start-local.ps1 starts the web server and worker. The worker PID is in .approval-worker.pid. Logs are portal-start.log, portal-error.log, approval-worker.log and approval-worker-error.log. A source change requires rebuilding/restarting the production server; worker source changes require restarting that process. Deploy both as supervised services for production rather than relying on a desktop process remaining open.

## Pending go-live items

Tenant-specific Entra sign-in/app-role verification, company policy acceptance, removal/archival of labelled local verification records, HTTPS/private database/secrets/backup setup, monitoring and release acceptance. Directory background provisioning is not part of the current adapter; profile/role updates occur at verified sign-in. The detailed data-size limits and scope are in README.md.

## In-app notifications (1 December 2026)

Migration 005 adds recipient-scoped notifications with persistent read timestamps. Notification creation is transactional through triggers on leave/time decisions and staffing/entitlement changes, including automatic approvals. Existing pending requests are backfilled. The bell polls every 15 seconds and on focus; its scrollable list pages through unread items. Opening the bell alone does not acknowledge them. Opening a request through the bell or its normal detail page acknowledges the corresponding record for that recipient only.

Verification: the new notification suite passes 7 reported tests (including its parent), existing workflow/domain suite passes 17, completion suite passes 9, and authenticated HTTP checks pass. Browser HR verification used the existing Ramu leave request for 22 December: it survived refresh, opened directly from the bell, displayed ramu@infocus.local beneath Ramu's name, cleared the notification, and remained Pending. No approval/decline was performed. Compact popover geometry stays inside the viewport. Screenshots are in TEMP VIEWS/previews/notification-bell-unread.jpg and leave-approval-email.jpg.
