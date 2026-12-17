# Requests, reporting and email templates

## Updating an existing installation

Back up the database using your existing backup procedure. Stop the portal and worker before updating code/build output. Install the locked dependencies (`npm ci`), apply migrations (`npm run db:migrate`), verify (`npm run db:verify`), and build (`npm run build`). Start the portal and worker after all steps succeed. Migration 022 limits additional manager emails to work from home and skips previously queued leave copies.

## Leave approval

The employee's assigned Manager and HR Manager both receive the leave approval request. Either can approve, reject or cancel a **pending** request. The first completed decision closes the request for both reviewers; a later decision cannot replace it. Rejection and reviewer cancellation require a comment. An unrelated Admin or HR user cannot make a decision just because of their role, and employees cannot review their own requests.

The portal records who actually made the decision. Automatic approvals are identified as automatic. Pending requests move to the newly assigned Manager and HR Manager when an Admin changes the hierarchy; completed requests keep their original reviewer and decision records. Employees retain the option to cancel their own pending leave or future approved leave before it starts. Cancelling approved leave restores its deducted balance.

The employee receives a submission confirmation, both reviewers receive an action email, and all distinct participants receive the outcome. When the Manager and HR Manager are the same person, that person receives one email for each event. Existing automatic-approval leave policies continue to apply.

## Work from home

An Admin opens **Users & access → Define hierarchy** and assigns a Manager and HR Manager. These internal users receive approval emails for both leave and WFH requests. **Additional manager emails** receive optional WFH information copies.

On upgrade, pending WFH requests move to the employee's eligible Manager/HR hierarchy; completed decisions retain their original reviewer history. New requests require an eligible internal hierarchy. Changing the Manager/HR hierarchy reroutes pending requests, without changing completed decisions.

Every active employee can open **myTime → Work from home**, choose today/future dates and submit a full-day request. Company non-working days and holidays do not count. Requests cannot overlap pending/approved leave or another pending/approved WFH request. WFH does not deduct leave or create timesheet hours.

Reviewers open **Approvals → WFH approvals**. The first approval approves the entire request; the first rejection rejects it immediately and requires a comment. Once decided, later reviews cannot override it. Employees can cancel pending requests or future approved requests before their start date. Request reasons and decision comments stay inside the authenticated portal.

**Timesheet Reports → Work from home** provides HR/Admin totals and Excel export. Approved WFH days count the stored working dates within the selected report period. Recorded Home days/hours come from timesheets, through today, and are reported separately. Rejected/cancelled requests do not increase approved totals. A status filter applies to requests, not recorded Home time. Full workbook exports also contain WFH summary and request sheets. For WFH exports covering over 10,000 requests, narrow the date/employee filters.

## Employee leave details and time reports

HR and Admin can open **Employee directory → View profile → Leave details** to select a year and see the employee's entitlement, used, pending and available days plus paginated request history. It is read-only. Leave quantities use whole/half-day units.

Time reports support **All work / Project work / Non-project work**, the existing activity categories, and Office/Home/Client office locations. Non-project selection clears incompatible project/client filters. The filters apply consistently to totals, charts, details and exports. Hours display two decimal places.

## Email templates

Admins open **Configuration → Email templates** to edit a notification's subject and plain-text message. The sender formats it into an escaped, Outlook-compatible HTML email. Use the listed `{{placeholders}}`; keep `{{details}}` in request templates so dates, quantity and status remain visible. Preview does not send email. Save is audited and checks the template version. Reset restores the default for that event.

Leave messages reach the employee and distinct configured Manager/leave approver/HR contacts. Both assigned leave reviewers receive action instructions while a request is pending. WFH messages reach the employee and assigned Manager/HR reviewers. WFH uses the Mailbox integration **Other notifications** setting. Mailbox integration, the relevant category and recipients must be enabled/active; the worker must run to send queued mail.

Admins may add up to ten additional manager addresses in **Define hierarchy**. Each receives a separate information email when the employee submits a work from home request and when the status changes. Their emails contain the employee, dates, duration and status. The **Additional manager — work from home update** template always includes an information-only footer. Duplicate addresses are normalized, and a removed address's unsent mail is skipped.

Default leave and WFH subjects include the request dates. Each message greets the recipient by name, explains the event in simple words, shows the request details and states what to do next. Day counts use values such as `1 day`, `0.5 days` and `2 days`. Project, hierarchy, access, allowance and reminder messages include the relevant details rather than a list of disconnected values. Administrator-customized templates are preserved; use **Reset to default** to replace a customized template with the new default.

The first rendering is saved with an outbox message, so retries keep the same content. Previously accepted messages are not resent. Graph acceptance is not proof of inbox delivery; verify a controlled test message in Outlook. Private leave/WFH reasons and comments are not emailed.

## Authentication

See [Entra setup](ENTRA.md#session-lifetime-and-account-checks). `SESSION_HOURS` remains a bounded absolute session lifetime. `ACCESS_MAX_AGE_SECONDS` is a background directory-verification interval, not a forced interactive sign-in interval. Temporary Microsoft verification failures ask the user to retry without silently granting access. Real session expiry returns the user to sign-in and restores their page/filter context; writes are never automatically replayed.

## Regression checks

Use an isolated `infocus_portal_test` schema configured in `.env.test.local`; never run database fixtures against the live portal schema. Apply its migrations before testing:

```bash
node --env-file=.env.test.local scripts/migrate.mjs
node --env-file=.env.test.local --experimental-strip-types --test --test-concurrency=1 tests/workflows.test.ts tests/wfh.test.ts tests/report-profile.test.ts tests/session-access.test.ts
node --env-file=.env.test.local --experimental-strip-types --test --test-concurrency=1 tests/leave-joint-review.test.ts tests/leave-joint-migration.test.mjs tests/mailbox-db.test.mjs tests/notification-copy.test.mjs tests/notifications.test.ts tests/completion.test.ts
node --env-file=.env.test.local --experimental-strip-types --test --test-concurrency=1 tests/hierarchy-client-contacts.test.ts tests/client-contact-migration.test.mjs tests/client-mail-delivery.test.mjs
node --experimental-strip-types --test tests/client-contacts.test.ts
node --experimental-strip-types --test tests/email-templates.test.ts tests/email-template-access.test.ts tests/mail-transport.test.ts tests/auth-recovery.test.ts tests/entra-verification.test.ts tests/effort-report-filters.test.ts
npm run typecheck
npm run build
```

These tests mock Microsoft responses and do not prove live tenant/mailbox configuration. Validate Microsoft sign-in and a controlled mailbox delivery with your tenant before rollout.
