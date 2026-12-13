# Mailbox integration

Administration → Azure integration → Mailbox integration.

## Setup

1. Save the Azure connection in Directory sync. Mail uses the same tenant, client ID and protected server-side secret; no mailbox password is needed.
2. In Microsoft Entra app registrations, add Microsoft Graph **Application** permission **Mail.Send** and grant administrator consent. Ask your Exchange administrator to restrict the application's mailbox access to your selected sender.
3. Use an existing Exchange Online sender mailbox. Save its email address in the Mailbox integration tab, leaving automatic mail disabled initially.
4. Click **Send test email to me**. The recipient is the signed-in administrator's current profile email. Ensure it is a real mailbox, not a local test address.
5. Ensure the INFOCUS background worker is running. It processes up to 20 messages each tick (normally every minute). The tab shows the worker heartbeat and the latest 50 email outcomes.
6. After checking the test in your inbox, enable mail and the desired notification categories. No old in-app notifications are backfilled.

## Deployment

Apply migration 013 and rebuild before restarting both services:

```bash
npm run db:migrate
npm run build
sudo systemctl restart infocus-portal infocus-worker
```

For local development run the portal and `npm run worker` in separate terminals. Configure APP_URL to a URL recipients can reach. No live email is sent until configured (except an explicitly requested test email).

## Notification checklist

| Event | Recipients |
|---|---|
| Leave submitted | Employee confirmation; assigned approver action request; assigned HR information |
| Leave approved or rejected | Employee, assigned approver and assigned HR |
| Automatic leave approval | Employee, assigned approver and assigned HR |
| Leave cancelled | Employee, assigned approver and assigned HR |
| Pending leave reassigned | New approver action request; previous approver and employee update |
| Project assignment added / dates changed | Assigned employee |
| Project assignment removed | Assigned employee |
| Project renamed / activated / deactivated / deleted | Employees assigned to that project |
| Reporting hierarchy changed | Affected employee |
| Leave allowance / leave-type active status changed | Affected employee, or all active employees for a common policy change |
| Account activated / access roles changed | Affected active employee |
| More than 3 incomplete working days | Affected employee, at most once per company-calendar day |
| Other existing in-app notification | The notification recipient |
| Test email | Signed-in administrator only |

Emails contain event details and a portal link. Leave reasons and decision comments are not included. A user must sign in to act; emails never grant approval access. The existing hierarchy remains one assigned leave approver plus an HR information copy; this does not introduce a second approval stage. Duplicate HR/approver identities receive only one copy per event. Immediate automatic approval produces a submission receipt and an approval result for the employee.

## Reminder definition

Default threshold is more than 3 incomplete scheduled working days (4 or more), configurable from 1 to 30. It counts outstanding days, not necessarily consecutive days, within the previous 30 calendar days. Uses company timezone, working days and daily expected minutes. It excludes today, future days, holidays and full-day approved leave; half-day leave halves the expected hours. Counts from the later of onboarding/join date and latest mailbox enablement. Project, training and non-project saved minutes all count. Sends at most once per local calendar day while overdue; checks again before sending and skips reminders if hours have been filled. Newly enabling mail does not spam users with historical missing timesheets. All active users are eligible; no manager escalation is added.

## Delivery and failures

Database events enqueue transactionally with deduplication keys. Disabled categories don't enqueue mail; inactive recipients are skipped. Disabling global mail pauses queued automatic messages; re-enabling resumes them. Test messages are allowed while disabled and limited to one per minute globally. Reads/clears of bell notifications do not erase email jobs.

**Accepted** means Microsoft Graph returned 202, not guaranteed inbox delivery. Check Sent Items, spam filters and Exchange message trace if a recipient cannot find mail. Authentication and permission failures are visible in the log. Throttling and pre-send token network failures retry up to 5 attempts with backoff. A send timeout, server error or worker crash during sending is **Unknown**, requiring an administrator to check Sent Items before manually retrying to avoid duplicate mail. Manual retry is audited. Mail failure does not roll back a saved leave request or timesheet.

Reference: [Microsoft Graph sendMail](https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0).
