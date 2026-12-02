# Application architecture

```mermaid
flowchart TD
    Static[Separately hosted static website] -->|Configured portal URL| Portal[Next.js portal]
    Portal --> Auth{Authentication mode}
    Auth -->|Local verification only| Local[Scrypt password + database session]
    Auth -->|Later tenant verification| Entra[Microsoft Entra OIDC]
    Local --> Session[HttpOnly opaque session cookie]
    Entra --> Session
    Session --> API[Server route handlers]
    API --> Permissions[Role + ownership + approval-scope checks]
    Permissions --> Services[PSP / timesheet / leave services]
    Services --> Transactions[PostgreSQL transactions and row locks]
    Transactions --> DB[(Isolated infocus_portal schema)]
    Transactions --> Audit[(Audit events + leave ledger)]
    DB --> UI[React views: Admin / HR / Employee]
```

The browser receives display data and uses same-origin JSON APIs. It never connects to PostgreSQL, receives password hashes, or decides its own role. Every endpoint resolves the server-side session again. UI visibility is a convenience; the server independently checks permissions.

The actual website, actual portal and temporary prototypes have separate sources, manifests, lockfiles and dependencies. The static website only needs a portal URL; it does not share authentication cookies or database access with the portal.

## Project time connection

```mermaid
flowchart LR
    C[Client company] --> P1[Project A]
    C --> P2[Project B]
    Admin[Admin assigns employee + dates + approver] --> A1[Assignment A]
    Admin --> A2[Assignment B]
    P1 --> A1
    P2 --> A2
    A1 --> Week[Employee weekly timesheet]
    A2 --> Week
    Week --> Validate[Check assigned projects, dates, hours and leave]
    Validate --> Submit[Submit week]
    Submit --> ReviewA[Approver A reviews only Project A hours]
    Submit --> ReviewB[Approver B reviews only Project B hours]
    ReviewA --> Done{Every project approved?}
    ReviewB --> Done
    Done -->|Yes| Approved[Week approved]
    Done -->|Still pending| Pending[Week remains submitted]
```

Returning any project's hours returns the week for correction. Resubmission creates a fresh set of project decisions; previous decisions remain in audit events. A pending submission can be withdrawn only before any project is approved. Version checks prevent one browser tab overwriting a newer change.

## Leave connection

```mermaid
flowchart LR
    E[Employee chooses type, dates and full/half day] --> Check[Apply configured working days/holidays; check overlaps and submitted hours]
    Check --> Lock[Lock employee row and check entitlement]
    Lock --> Pending[Create request and reserve balance]
    Hierarchy[Admin assigns Manager and HR Manager in Users and access] --> Pending
    Pending --> Decision{Assigned Manager decides}
    Decision -->|Approved| Ledger[Record used days in ledger]
    Decision -->|Declined| Released[Release reservation]
    Ledger --> Calendar[Show approved leave in calendar and timesheet checks]
    Ledger -->|Future cancellation| Restore[Record restoring ledger entry]
```

Balance is calculated as the company allowance for the leave type minus net used ledger units and pending reservations for the employee and year. Half-day integer units avoid fractional rounding errors. Hierarchy changes, review, cancellation and request creation lock the same employee row. New requests require an eligible Manager and HR Manager. The Manager is the leave approver, and the HR Manager is the HR contact. Approval is a single step, so two eligible users may be assigned to approve each other's leave. Saving changes reroutes pending requests. An approver cannot review their own request.

## Deployment boundaries

Deploy the portal as a Node.js server/container behind HTTPS, with PostgreSQL/RDS on private networking. Run migration jobs separately from the web runtime using schema-owner credentials. The web runtime should use restricted DB credentials. Secrets and trusted RDS certificates are environment-specific and stay outside source control. The local host is bound to loopback; exposing it publicly is not part of this setup.

The application uses one company holiday calendar. Working days, optional-day entry, daily/weekly hours, schedule and time zone are configured by Admin; defaults are Monday-Friday and Asia/Singapore. Multi-country calendars, leave accrual/carry-forward, retroactive corrections and notifications need agreed requirements before adding them. Entra role cache refresh is just-in-time at sign-in; background provisioning/sync is a separate future integration described in `ENTRA.md`.

## Configuration, reporting and automation

```mermaid
flowchart TD
    Admin[Admin Configuration] --> Policy[(Work policy and leave defaults)]
    Policy --> Validation[Timesheet and leave validation]
    Policy --> Worker[Supervised approval worker every minute]
    Requests[(Pending time and leave requests)] --> Worker
    Worker --> Checks[Wait threshold and business-rule checks]
    Checks --> Decisions[(Automatic decisions, leave ledger, audit)]
    Manager[Assigned approver] --> Manual[Manual decision]
    Manual --> Decisions
    Entries[(Project time entries and leave records)] --> Reports[HR and Admin report API]
    Reports --> UI[Filtered dashboard and paginated tables]
    Reports --> Excel[Authorised Excel workbook]
```

Configuration updates use optimistic version checks and audit before/after values. Every employee uses the current allowance defined on the leave type. Legacy individual entitlement rows are retained as history. Local user role/status changes revoke existing sessions; Entra roles are never edited by the local-role controls. The final active local administrator is protected against demotion/deactivation.

The approval worker takes a PostgreSQL advisory lock to prevent overlapping runs. Leave decisions use employee/request locks and a fresh pending-state check, matching manual approval lock ordering. Individual failures roll back to a savepoint and are deferred with an audit event. Automatic time approvals affect pending project decisions only, and a week becomes approved after every project is approved. Both automation switches remain off until Admin enables them.

Reporting is HR/Admin only and uses whitelisted sorting plus parameterised filters. Approved-hour summaries use each project's decision, so a partially approved week is represented correctly. Full Excel workbooks have role-dependent sheets and omit authentication secrets. Time/leave filters and audit caps are documented in the workbook and README.

## Notification persistence

PostgreSQL notification triggers run in the same transaction as business records, so rolled-back requests cannot leave an orphan alert. Unread items are selected by the authenticated recipient with an indexed read_at predicate and a total count. A protected PATCH resolves current target access and acknowledges only that recipient's record; normal views use the same recipient-scoped target acknowledgement. Opening an alert does not make an approval decision. Replaced or inaccessible targets produce a changed-request notice. Read events are persistent across devices, with the browser reflecting changes on the next 15-second poll/focus refresh. The notification payload contains routing metadata and a short description, excluding request reasons and authentication secrets.
