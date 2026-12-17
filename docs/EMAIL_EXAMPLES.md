# INFOCUS email examples

Prepared: 15 December 2026.

This document covers all **17 default email templates** and their main scenario variants in the current local implementation. Subjects and message bodies below are rendered using the application’s email renderer with fictional example data and the event wording used by the current code. No emails were sent to create this document.

## Example people and dates

| Person | Example role |
|---|---|
| Sai | Employee requesting leave or work from home |
| Ravi | Sai’s Manager |
| Meena | Sai’s HR Manager |
| Anil | Replacement leave Manager |
| Kavya | Replacement Manager for WFH requests |
| client.manager@example.com | External client contact, information copies only |

Leave examples use **16–17 December 2026**. WFH examples use **21–22 December 2026**. Outcomes and reassignment examples are separate possible scenarios, not events that all happen to the same request. Decision times explicitly labelled UTC are examples.

The sender is the mailbox configured under **Azure integration → Mailbox integration**. Links use [portal.infocuscs.com](https://portal.infocuscs.com) as the example portal address; the running application uses its configured `APP_URL`.

## How to read the examples

- Each email is addressed separately to its recipient. The examples do not imply CC or BCC delivery.
- Repeated roles are deduplicated: a person who is both Manager and HR Manager receives one copy for the event.
- Internal HTML emails include INFOCUS branding, an **Open in INFOCUS** button and the shared footer below. Client copies omit the portal button and use an information-only footer. This document shows messages as readable text.
- Names, dates, leave type, duration, roles and decision maker are replaced with the actual values.
- Private leave/WFH reasons and decision comments are viewed in the portal, not included in these default emails.
- Admin-saved custom templates can differ from these defaults. **Configuration → Email templates → Reset to default** restores the current default for a selected template.

Shared HTML footer:

> This is an automated portal notification. Sign in to view the latest status. Do not reply to this email.  

## Notification catalogue

| Template | When it is used | Recipients | Mailbox setting |
|---|---|---|---|
| `leave_received` | Pending leave submission confirmation | Employee | Leave notifications |
| `leave_action` | Pending leave / reviewer changes | Assigned Manager and HR Manager | Leave notifications |
| `leave_update` | Leave outcome / reviewer changes | Employee and relevant reviewers; removed reviewers receive reassignment information | Leave notifications |
| `wfh_received` | WFH submission confirmation | Employee | Other notifications |
| `wfh_action` | Pending WFH / reviewer changes | Assigned Manager and HR Manager | Other notifications |
| `wfh_update` | WFH outcome / reviewer changes | Employee and request reviewers; removed reviewers receive reassignment information | Other notifications |
| `wfh_client_update` | WFH submission, approval, rejection or cancellation | Employee’s client email contacts, information only | Other notifications |
| `project_assignment` | Assignment added or dates changed | Assigned employee | Staffing notifications |
| `project_removed` | Assignment removed | Affected employee | Staffing notifications |
| `project_updated` | Project renamed, activated, deactivated or removed | Employees whose assignment has not been explicitly removed | Staffing notifications |
| `hierarchy_updated` | Manager / HR hierarchy changed | Affected employee | Staffing notifications |
| `leave_allowance` | Company allowance / policy changed | All active employees; legacy individual events target the affected employee | Other notifications |
| `account_updated` | Account activated / roles changed | Affected active employee | Other notifications |
| `timesheet_reminder` | Incomplete working days exceed threshold | Affected employee | Timesheet reminders |
| `notification` | Other existing in-app event | That event’s recipient | Depends on source event; generally Other notifications |
| `mailbox_test` | Admin explicitly requests a test | Requesting administrator only | Explicit test action |

## Approval and delivery rules

**Leave:** either the assigned Manager or HR Manager may approve, reject or cancel a pending request. The first completed decision closes the review for both. Rejection and reviewer cancellation require a comment in the portal. The employee can also cancel their own pending leave or future approved leave before it starts; cancelling approved leave restores the balance. Immediate automatic approval sends the approved outcome instead of pending confirmation/action emails. Delayed automatic approval sends an outcome if the request remains eligible.

Leave outcome emails include eligible reviewers stored on the request and eligible Manager/HR contacts in the employee’s current hierarchy. These recipients are deduplicated. A current hierarchy contact who was not assigned to that completed request receives an information email linking to the portal home page.

**WFH:** the assigned Manager and HR Manager receive the request. The first approval approves it; the first rejection rejects it. The employee can cancel their own pending request or future approved request before it starts. WFH does not deduct leave or automatically fill timesheet hours.

**Additional managers:** receive separate information copies when a work from home request is submitted, approved, rejected or cancelled. The email includes the employee, dates, duration and status. Approval stays with the assigned Manager and HR Manager.

**Delivery:** mailbox integration, the relevant notification category and a running worker are needed for normal delivery. Internal recipients must be active with a valid email address. Client contacts must still be configured for an active employee. Approval emails that no longer need action are skipped before sending. Microsoft acceptance is not proof that a message reached the inbox. Already accepted messages are not automatically resent after a template change.

## Contents

- [Leave requests](#leave)
- [Work from home](#wfh)
- [Project assignments and project changes](#projects)
- [Reporting hierarchy](#hierarchy)
- [Leave allowances and policies](#allowance)
- [Account and access](#account)
- [Timesheet reminders](#reminder)
- [Other notifications](#other)
- [Mailbox connection test](#test)
- [Client information copies](#client-emails)

<a id="leave"></a>

## Leave requests

### 1. Submission confirmation to Sai

**Scenario:** Sai submits annual leave for 16–17 December. The request needs a review.

**To:** Sai  
**Template:** `leave_received`

**Subject:** Leave request 16 Dec 2026 to 17 Dec 2026

> Hello Sai,  
>
> Your leave request has been submitted and is waiting for approval.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 17 Dec 2026  
> Duration: 2 days  
> Status: Pending  
>
> You will receive another email when your Manager or HR Manager records a decision.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Leave+management&view=My+requests)  

### 2. Approval request to Ravi

**Scenario:** Sai submits the same request. Ravi is one of the assigned leave reviewers.

**To:** Ravi  
**Template:** `leave_action`

**Recipient / behaviour note:** Both reviewers can act. If one person holds both roles, that person receives one copy.

**Subject:** Leave request Pending - Sai - 16 Dec 2026 to 17 Dec 2026

> Hello Ravi,  
>
> Sai has submitted a leave request for your review.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 17 Dec 2026  
> Duration: 2 days  
> Status: Pending  
>
> Please review this request. Either the Manager or HR Manager may approve, reject or cancel it. The first decision is final.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Approvals&view=Leave+approvals)  

### 3. Approval request to Meena

**Scenario:** Sai submits the same request. Meena is one of the assigned leave reviewers.

**To:** Meena  
**Template:** `leave_action`

**Recipient / behaviour note:** Both reviewers can act. If one person holds both roles, that person receives one copy.

**Subject:** Leave request Pending - Sai - 16 Dec 2026 to 17 Dec 2026

> Hello Meena,  
>
> Sai has submitted a leave request for your review.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 17 Dec 2026  
> Duration: 2 days  
> Status: Pending  
>
> Please review this request. Either the Manager or HR Manager may approve, reject or cancel it. The first decision is final.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Approvals&view=Leave+approvals)  

### 4. Half-day leave confirmation

**Scenario:** Sai requests a half-day of annual leave on 16 December.

**To:** Sai  
**Template:** `leave_received`

**Recipient / behaviour note:** The email shows 0.5 days. The AM/PM choice and private reason are available inside the portal.

**Subject:** Leave request 16 Dec 2026 to 16 Dec 2026

> Hello Sai,  
>
> Your leave request has been submitted and is waiting for approval.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 16 Dec 2026  
> Duration: 0.5 days  
> Status: Pending  
>
> You will receive another email when your Manager or HR Manager records a decision.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Leave+management&view=My+requests)  

### 5. Leave approved — employee copy

**Scenario:** Meena approves before Ravi records a decision. The request is approved for both reviewers.

**To:** Sai  
**Template:** `leave_update`

**Recipient / behaviour note:** The assigned reviewers also receive the outcome.

**Subject:** Leave request Approved - Sai - 16 Dec 2026 to 17 Dec 2026

> Hello Sai,  
>
> Your leave request has been approved.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 17 Dec 2026  
> Duration: 2 days  
> Status: Approved  
> Decision by: Meena  
> Decision time: 15 Dec 2026 09:30 UTC  
>
> Please sign in to view the request details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Leave+management&view=My+requests)  

### 6. Leave approved — reviewer copy

**Scenario:** Meena approves before Ravi records a decision. The request is approved for both reviewers.

**To:** Ravi  
**Template:** `leave_update`

**Recipient / behaviour note:** Meena receives a separate, personalized copy with the same outcome.

**Subject:** Leave request Approved - Sai - 16 Dec 2026 to 17 Dec 2026

> Hello Ravi,  
>
> Sai's leave request has been approved.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 17 Dec 2026  
> Duration: 2 days  
> Status: Approved  
> Decision by: Meena  
> Decision time: 15 Dec 2026 09:30 UTC  
>
> Please sign in to view the request details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Approvals&view=Leave+approvals)  

### 7. Leave rejected — employee copy

**Scenario:** Ravi rejects the pending request and records a reason in the portal. Meena cannot later approve it.

**To:** Sai  
**Template:** `leave_update`

**Recipient / behaviour note:** The assigned reviewers also receive the outcome.

**Subject:** Leave request Rejected - Sai - 16 Dec 2026 to 17 Dec 2026

> Hello Sai,  
>
> Your leave request has been rejected.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 17 Dec 2026  
> Duration: 2 days  
> Status: Rejected  
> Decision by: Ravi  
> Decision time: 15 Dec 2026 09:30 UTC  
>
> Please sign in to view the request details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Leave+management&view=My+requests)  

### 8. Leave rejected — reviewer copy

**Scenario:** Ravi rejects the pending request and records a reason in the portal. Meena cannot later approve it.

**To:** Ravi  
**Template:** `leave_update`

**Recipient / behaviour note:** Meena receives a separate, personalized copy with the same outcome.

**Subject:** Leave request Rejected - Sai - 16 Dec 2026 to 17 Dec 2026

> Hello Ravi,  
>
> Sai's leave request has been rejected.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 17 Dec 2026  
> Duration: 2 days  
> Status: Rejected  
> Decision by: Ravi  
> Decision time: 15 Dec 2026 09:30 UTC  
>
> Please sign in to view the request details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Approvals&view=Leave+approvals)  

### 9. Pending leave cancelled by a reviewer — employee copy

**Scenario:** Meena cancels the pending request and records a reason. The request closes for both reviewers.

**To:** Sai  
**Template:** `leave_update`

**Recipient / behaviour note:** The assigned reviewers also receive the outcome.

**Subject:** Leave request Cancelled - Sai - 16 Dec 2026 to 17 Dec 2026

> Hello Sai,  
>
> Your leave request has been cancelled.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 17 Dec 2026  
> Duration: 2 days  
> Status: Cancelled  
> Decision by: Meena  
> Decision time: 15 Dec 2026 09:30 UTC  
>
> Please sign in to view the request details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Leave+management&view=My+requests)  

### 10. Pending leave cancelled by a reviewer — reviewer copy

**Scenario:** Meena cancels the pending request and records a reason. The request closes for both reviewers.

**To:** Ravi  
**Template:** `leave_update`

**Recipient / behaviour note:** Meena receives a separate, personalized copy with the same outcome.

**Subject:** Leave request Cancelled - Sai - 16 Dec 2026 to 17 Dec 2026

> Hello Ravi,  
>
> Sai's leave request has been cancelled.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 17 Dec 2026  
> Duration: 2 days  
> Status: Cancelled  
> Decision by: Meena  
> Decision time: 15 Dec 2026 09:30 UTC  
>
> Please sign in to view the request details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Approvals&view=Leave+approvals)  

### 11. Leave cancelled by Sai — employee copy

**Scenario:** Sai cancels his own pending request, or his approved request before it starts. Approved leave balance is restored.

**To:** Sai  
**Template:** `leave_update`

**Recipient / behaviour note:** The assigned reviewers also receive the outcome.

**Subject:** Leave request Cancelled - Sai - 16 Dec 2026 to 17 Dec 2026

> Hello Sai,  
>
> Your leave request has been cancelled.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 17 Dec 2026  
> Duration: 2 days  
> Status: Cancelled  
> Decision by: Sai  
> Decision time: 15 Dec 2026 09:30 UTC  
>
> Please sign in to view the request details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Leave+management&view=My+requests)  

### 12. Automatic leave approval — employee copy

**Scenario:** The leave type is configured for immediate approval or approval after a waiting period. No manual decision is needed.

**To:** Sai  
**Template:** `leave_update`

**Recipient / behaviour note:** The assigned reviewers also receive the outcome.

**Subject:** Leave request Approved - Sai - 16 Dec 2026 to 17 Dec 2026

> Hello Sai,  
>
> Your leave request has been approved.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 17 Dec 2026  
> Duration: 2 days  
> Status: Approved  
> Decision by: Automatic approval policy  
> Decision time: 15 Dec 2026 09:30 UTC  
>
> Please sign in to view the request details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Leave+management&view=My+requests)  

### 13. Automatic leave approval — reviewer copy

**Scenario:** The leave type is configured for immediate approval or approval after a waiting period. No manual decision is needed.

**To:** Ravi  
**Template:** `leave_update`

**Recipient / behaviour note:** Meena receives a separate, personalized copy with the same outcome.

**Subject:** Leave request Approved - Sai - 16 Dec 2026 to 17 Dec 2026

> Hello Ravi,  
>
> Sai's leave request has been approved.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 17 Dec 2026  
> Duration: 2 days  
> Status: Approved  
> Decision by: Automatic approval policy  
> Decision time: 15 Dec 2026 09:30 UTC  
>
> Please sign in to view the request details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Approvals&view=Leave+approvals)  

### 14. Reviewer change — employee copy

**Scenario:** An Admin replaces Ravi with Anil while the request is pending. Meena remains the HR reviewer.

**To:** Sai  
**Template:** `leave_update`

**Subject:** Leave request Pending - Sai - 16 Dec 2026 to 17 Dec 2026

> Hello Sai,  
>
> The reviewers assigned to your leave request have changed.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 17 Dec 2026  
> Duration: 2 days  
> Status: Pending  
>
> Your leave request is waiting for approval.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Leave+management&view=My+requests)  

### 15. Reviewer change — current reviewer copy

**Scenario:** The pending request is now assigned to Anil and Meena.

**To:** Anil  
**Template:** `leave_action`

**Recipient / behaviour note:** Meena also receives a personalized action email because she is a current reviewer.

**Subject:** Leave request Pending - Sai - 16 Dec 2026 to 17 Dec 2026

> Hello Anil,  
>
> The reviewers assigned to Sai's leave request have changed.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 17 Dec 2026  
> Duration: 2 days  
> Status: Pending  
>
> Please review this request. Either the Manager or HR Manager may approve, reject or cancel it. The first decision is final.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Approvals&view=Leave+approvals)  

### 16. Reviewer change — removed reviewer copy

**Scenario:** Ravi is no longer assigned to this pending request.

**To:** Ravi  
**Template:** `leave_update`

**Subject:** Leave request Pending - Sai - 16 Dec 2026 to 17 Dec 2026

> Hello Ravi,  
>
> The reviewers assigned to Sai's leave request have changed.  
>
> Employee: Sai  
> Leave type: Annual leave  
> Start date: 16 Dec 2026  
> End date: 17 Dec 2026  
> Duration: 2 days  
> Status: Pending  
>
> This request is no longer assigned to you. No action is required.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/)  
<a id="wfh"></a>

## Work from home

### 17. WFH submission confirmation

**Scenario:** Sai requests work from home for 21–22 December. His Manager is Ravi and his HR Manager is Meena.

**To:** Sai  
**Template:** `wfh_received`

**Subject:** Work from home request 21 Dec 2026 to 22 Dec 2026

> Hello Sai,  
>
> Your work from home request has been created and is waiting for approval.  
>
> Employee: Sai  
> Start date: 21 Dec 2026  
> End date: 22 Dec 2026  
> Duration: 2 days  
> Status: Pending  
>
> You will receive an email when a decision is recorded. You can view the current status in INFOCUS.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=myTime&view=Work+from+home)  

### 18. WFH approval request

**Scenario:** The request is sent to Ravi and Meena, the assigned Manager and HR Manager.

**To:** Ravi  
**Template:** `wfh_action`

**Recipient / behaviour note:** Meena receives the same email with her own name. One approval approves the whole request; one rejection rejects it.

**Subject:** Work from home request Pending - Sai - 21 Dec 2026 to 22 Dec 2026

> Hello Ravi,  
>
> Sai has submitted a work from home request for your review.  
>
> Employee: Sai  
> Start date: 21 Dec 2026  
> End date: 22 Dec 2026  
> Duration: 2 days  
> Status: Pending  
>
> Please sign in to approve or reject this request. The first approval or rejection from an assigned reviewer is final. A cancelled request no longer requires review.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Approvals&view=WFH+approvals)  

### 19. WFH approved — employee copy

**Scenario:** Meena records the first decision. All other reviewers see the completed result.

**To:** Sai  
**Template:** `wfh_update`

**Recipient / behaviour note:** The employee and both assigned reviewers receive personalized outcome emails.

**Subject:** Work from home request Approved - Sai - 21 Dec 2026 to 22 Dec 2026

> Hello Sai,  
>
> Your work from home request has been approved.  
>
> Employee: Sai  
> Start date: 21 Dec 2026  
> End date: 22 Dec 2026  
> Duration: 2 days  
> Status: Approved  
> Decision by: Meena  
> Decision time: 15 Dec 2026, 09:30 UTC  
>
> No further approval action is required. Please sign in to view the decision details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=myTime&view=Work+from+home)  

### 20. WFH approved — reviewer copy

**Scenario:** Meena records the first decision. All other reviewers see the completed result.

**To:** Ravi  
**Template:** `wfh_update`

**Recipient / behaviour note:** The employee and both assigned reviewers receive personalized outcome emails.

**Subject:** Work from home request Approved - Sai - 21 Dec 2026 to 22 Dec 2026

> Hello Ravi,  
>
> Sai's work from home request has been approved.  
>
> Employee: Sai  
> Start date: 21 Dec 2026  
> End date: 22 Dec 2026  
> Duration: 2 days  
> Status: Approved  
> Decision by: Meena  
> Decision time: 15 Dec 2026, 09:30 UTC  
>
> No further approval action is required. Please sign in to view the decision details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Approvals&view=WFH+approvals)  

### 21. WFH rejected — employee copy

**Scenario:** Ravi records the first decision. All other reviewers see the completed result.

**To:** Sai  
**Template:** `wfh_update`

**Recipient / behaviour note:** The employee and both assigned reviewers receive personalized outcome emails.

**Subject:** Work from home request Rejected - Sai - 21 Dec 2026 to 22 Dec 2026

> Hello Sai,  
>
> Your work from home request has been rejected.  
>
> Employee: Sai  
> Start date: 21 Dec 2026  
> End date: 22 Dec 2026  
> Duration: 2 days  
> Status: Rejected  
> Decision by: Ravi  
> Decision time: 15 Dec 2026, 09:30 UTC  
>
> No further approval action is required. Please sign in to view the decision details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=myTime&view=Work+from+home)  

### 22. WFH rejected — reviewer copy

**Scenario:** Ravi records the first decision. All other reviewers see the completed result.

**To:** Ravi  
**Template:** `wfh_update`

**Recipient / behaviour note:** The employee and both assigned reviewers receive personalized outcome emails.

**Subject:** Work from home request Rejected - Sai - 21 Dec 2026 to 22 Dec 2026

> Hello Ravi,  
>
> Sai's work from home request has been rejected.  
>
> Employee: Sai  
> Start date: 21 Dec 2026  
> End date: 22 Dec 2026  
> Duration: 2 days  
> Status: Rejected  
> Decision by: Ravi  
> Decision time: 15 Dec 2026, 09:30 UTC  
>
> No further approval action is required. Please sign in to view the decision details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Approvals&view=WFH+approvals)  

### 23. WFH cancelled — employee copy

**Scenario:** Sai cancels a pending request or an approved request before its start date.

**To:** Sai  
**Template:** `wfh_update`

**Recipient / behaviour note:** All current request reviewers receive the update. WFH reviewer actions are approve/reject; WFH cancellation is performed by the requesting employee. The current cancellation email does not include a decision timestamp.

**Subject:** Work from home request Cancelled - Sai - 21 Dec 2026 to 22 Dec 2026

> Hello Sai,  
>
> Your work from home request has been cancelled.  
>
> Employee: Sai  
> Start date: 21 Dec 2026  
> End date: 22 Dec 2026  
> Duration: 2 days  
> Status: Cancelled  
> Decision by: Sai  
>
> No approval action is required. Please sign in to view the current request status.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=myTime&view=Work+from+home)  

### 24. WFH cancelled — reviewer copy

**Scenario:** Sai cancels a pending request or an approved request before its start date.

**To:** Ravi  
**Template:** `wfh_update`

**Recipient / behaviour note:** All current request reviewers receive the update. WFH reviewer actions are approve/reject; WFH cancellation is performed by the requesting employee. The current cancellation email does not include a decision timestamp.

**Subject:** Work from home request Cancelled - Sai - 21 Dec 2026 to 22 Dec 2026

> Hello Ravi,  
>
> Sai's work from home request has been cancelled.  
>
> Employee: Sai  
> Start date: 21 Dec 2026  
> End date: 22 Dec 2026  
> Duration: 2 days  
> Status: Cancelled  
> Decision by: Sai  
>
> No approval action is required. Please sign in to view the current request status.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Approvals&view=WFH+approvals)  

### 25. WFH reviewer change — employee copy

**Scenario:** An Admin changes Sai’s Manager from Ravi to Kavya while a WFH request is pending.

**To:** Sai  
**Template:** `wfh_update`

**Subject:** Work from home request Pending - Sai - 21 Dec 2026 to 22 Dec 2026

> Hello Sai,  
>
> The reviewers for your work from home request have changed. The request is still waiting for approval.  
>
> Employee: Sai  
> Start date: 21 Dec 2026  
> End date: 22 Dec 2026  
> Duration: 2 days  
> Status: Pending  
>
> The first approval or rejection from an assigned reviewer is final. A cancelled request no longer requires review.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=myTime&view=Work+from+home)  

### 26. WFH reviewer change — current reviewer copy

**Scenario:** Kavya and Meena are now assigned to review the pending request.

**To:** Kavya  
**Template:** `wfh_action`

**Recipient / behaviour note:** Each reviewer on the current list receives a personalized copy.

**Subject:** Work from home request Pending - Sai - 21 Dec 2026 to 22 Dec 2026

> Hello Kavya,  
>
> The reviewers for Sai's work from home request have changed. The request is still waiting for approval.  
>
> Employee: Sai  
> Start date: 21 Dec 2026  
> End date: 22 Dec 2026  
> Duration: 2 days  
> Status: Pending  
>
> Please sign in to approve or reject this request. The first approval or rejection from an assigned reviewer is final. A cancelled request no longer requires review.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Approvals&view=WFH+approvals)  

### 27. WFH reviewer change — removed reviewer copy

**Scenario:** Ravi has been removed from the pending request reviewer list.

**To:** Ravi  
**Template:** `wfh_update`

**Subject:** Work from home request Pending - Sai - 21 Dec 2026 to 22 Dec 2026

> Hello Ravi,  
>
> The reviewers for Sai's work from home request have changed. This request is no longer assigned to you.  
>
> Employee: Sai  
> Start date: 21 Dec 2026  
> End date: 22 Dec 2026  
> Duration: 2 days  
> Status: Pending  
>
> No approval action is required from you.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/)  
<a id="projects"></a>

## Project assignments and project changes

### 28. Project assignment added

**Scenario:** An Admin assigns Sai to the Orion Workspace project.

**To:** Sai  
**Template:** `project_assignment`

**Subject:** Project assignment added

> Hello Sai,  
>
> You have been assigned to the following project.  
>
> Project: Orion Workspace (ORION)  
> Client: Example Client  
> Start date: 16 Dec 2026  
> End date: 31 Mar 2027  
>
> Please open your Personal Staffing Page to review the assignment details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=PSP&view=Personal+Staffing+Page)  

### 29. Project assignment dates changed

**Scenario:** An Admin changes the end date of Sai’s project assignment.

**To:** Sai  
**Template:** `project_assignment`

**Subject:** Project assignment updated

> Hello Sai,  
>
> Your project assignment has been updated.  
>
> Project: Orion Workspace (ORION)  
> Client: Example Client  
> Start date: 16 Dec 2026  
> End date: 30 Apr 2027  
>
> Please open your Personal Staffing Page to review the assignment details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=PSP&view=Personal+Staffing+Page)  

### 30. Project with no client or end date

**Scenario:** Sai is assigned to an internal project without a client or planned end date.

**To:** Sai  
**Template:** `project_assignment`

**Subject:** Project assignment added

> Hello Sai,  
>
> You have been assigned to the following project.  
>
> Project: Internal improvement (INT)  
> Client: Not assigned  
> Start date: 16 Dec 2026  
> End date: Not specified  
>
> Please open your Personal Staffing Page to review the assignment details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=PSP&view=Personal+Staffing+Page)  

### 31. Project assignment removed with an effective date

**Scenario:** An Admin ends Sai’s assignment effective 20 December.

**To:** Sai  
**Template:** `project_removed`

**Subject:** Project assignment removed

> Hello Sai,  
>
> Your assignment to Orion Workspace has been removed, effective 20 Dec 2026.  
>
> Please open your Personal Staffing Page to review your current assignments. Contact your Manager if you have any questions.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=PSP&view=Personal+Staffing+Page)  

### 32. Project assignment record removed

**Scenario:** An assignment record is removed through an operation that deletes that record.

**To:** Sai  
**Template:** `project_removed`

**Recipient / behaviour note:** This is the deletion-trigger variant. Normal end-of-assignment changes use the effective-date example above.

**Subject:** Project assignment removed

> Hello Sai,  
>
> Your assignment to Orion Workspace has been removed.  
>
> Please open your Personal Staffing Page to review your current assignments. Contact your Manager if you have any questions.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=PSP&view=Personal+Staffing+Page)  

### 33. Project renamed

**Scenario:** Orion is renamed to Orion Workspace.

**To:** Sai  
**Template:** `project_updated`

**Recipient / behaviour note:** Sent separately to employees whose assignment has no removal date. The recipient query does not exclude assignments solely because their start date is in the future or their end date has passed.

**Subject:** Project details updated

> Hello Sai,  
>
> The details of a project assigned to you have changed.  
>
> Project: Orion Workspace (ORION)  
> Previous name: Orion  
> Status: Active  
>
> Please open your Personal Staffing Page to review the latest project details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=PSP&view=Personal+Staffing+Page)  

### 34. Project activated

**Scenario:** Orion Workspace becomes active.

**To:** Sai  
**Template:** `project_updated`

**Recipient / behaviour note:** Sent separately to employees whose assignment has no removal date. The recipient query does not exclude assignments solely because their start date is in the future or their end date has passed.

**Subject:** Project details updated

> Hello Sai,  
>
> The details of a project assigned to you have changed.  
>
> Project: Orion Workspace (ORION)  
> Status: Active  
>
> Please open your Personal Staffing Page to review the latest project details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=PSP&view=Personal+Staffing+Page)  

### 35. Project deactivated

**Scenario:** Orion Workspace becomes inactive.

**To:** Sai  
**Template:** `project_updated`

**Recipient / behaviour note:** Sent separately to employees whose assignment has no removal date. The recipient query does not exclude assignments solely because their start date is in the future or their end date has passed.

**Subject:** Project details updated

> Hello Sai,  
>
> The details of a project assigned to you have changed.  
>
> Project: Orion Workspace (ORION)  
> Status: Inactive  
>
> Please open your Personal Staffing Page to review the latest project details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=PSP&view=Personal+Staffing+Page)  

### 36. Project removed

**Scenario:** Orion Workspace is removed effective 20 December.

**To:** Sai  
**Template:** `project_updated`

**Recipient / behaviour note:** Sent separately to employees whose assignment has no removal date. The recipient query does not exclude assignments solely because their start date is in the future or their end date has passed.

**Subject:** Project details updated

> Hello Sai,  
>
> The details of a project assigned to you have changed.  
>
> Project: Orion Workspace (ORION)  
> Status: Removed  
> Effective date: 20 Dec 2026  
>
> Please open your Personal Staffing Page to review the latest project details.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=PSP&view=Personal+Staffing+Page)  
<a id="hierarchy"></a>

## Reporting hierarchy

### 37. Reporting hierarchy updated

**Scenario:** An Admin assigns Ravi as Sai’s Manager and Meena as his HR Manager.

**To:** Sai  
**Template:** `hierarchy_updated`

**Recipient / behaviour note:** If Sai already has pending leave requests, the separate reviewer-change emails also apply. Pending WFH reviewer changes use the WFH examples.

**Subject:** Reporting relationships updated

> Hello Sai,  
>
> Your reporting hierarchy has been updated.  
>
> Manager: Ravi  
> HR Manager: Meena  
>
> Please review your reporting details in the portal. Either your Manager or HR Manager can decide a pending leave request.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=PSP&view=Personal+Staffing+Page)  
<a id="allowance"></a>

## Leave allowances and policies

### 38. Annual allowance changed

**Scenario:** An Admin changes the company annual leave allowance to 20 days.

**To:** Sai  
**Template:** `leave_allowance`

**Recipient / behaviour note:** This company policy email is sent separately to every active employee, including active Managers, HR and Admin users.

**Subject:** Leave policy updated

> Hello Sai,  
>
> The company leave policy has been updated.  
>
> Leave type: Annual leave  
> Annual allowance: 20 days  
> Status: Active  
>
> Please open Leave management to review your current allowance and balance. Contact HR if you have any questions.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Leave+management&view=Overview)  

### 39. Leave without a fixed allowance

**Scenario:** An Admin changes a leave type so it does not require a fixed allowance.

**To:** Sai  
**Template:** `leave_allowance`

**Recipient / behaviour note:** This company policy email is sent separately to every active employee, including active Managers, HR and Admin users.

**Subject:** Leave policy updated

> Hello Sai,  
>
> The company leave policy has been updated.  
>
> Leave type: Emergency leave  
> Annual allowance: No fixed allowance  
> Status: Active  
>
> Please open Leave management to review your current allowance and balance. Contact HR if you have any questions.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Leave+management&view=Overview)  

### 40. Leave type made inactive

**Scenario:** An Admin disables a leave type.

**To:** Sai  
**Template:** `leave_allowance`

**Recipient / behaviour note:** This company policy email is sent separately to every active employee, including active Managers, HR and Admin users.

**Subject:** Leave policy updated

> Hello Sai,  
>
> The company leave policy has been updated.  
>
> Leave type: Personal leave  
> Annual allowance: 5 days  
> Status: Inactive  
>
> Please open Leave management to review your current allowance and balance. Contact HR if you have any questions.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Leave+management&view=Overview)  

### 41. Individual allowance notification compatibility example

**Scenario:** An existing individual entitlement record is updated by a legacy integration or database operation.

**To:** Sai  
**Template:** `leave_allowance`

**Recipient / behaviour note:** Compatibility example only: the current portal uses company-wide leave-type allowances. This example does not imply that a separate per-user allowance editor exists.

**Subject:** Leave allowance updated

> Hello Sai,  
>
> Your leave entitlement for 2026 has been updated.  
>
> Please open Leave management to review your current leave allowance and balance.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Leave+management&view=Overview)  
<a id="account"></a>

## Account and access

### 42. Account activated

**Scenario:** An Admin changes Sai’s account from inactive to active.

**To:** Sai  
**Template:** `account_updated`

**Subject:** Your INFOCUS account is ready

> Hello Sai,  
>
> Your INFOCUS account has been activated. You can now sign in to the portal.  
>
> Current roles: Employee  
>
> Please sign in to review your account. Contact your administrator if you have any questions.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/)  

### 43. Access roles updated

**Scenario:** An Admin gives Sai Manager / Approver access while his account is active.

**To:** Sai  
**Template:** `account_updated`

**Recipient / behaviour note:** Inactive recipients are not sent this email. If activation and role changes happen together, one activation email lists the resulting roles.

**Subject:** Your INFOCUS access has been updated

> Hello Sai,  
>
> An administrator has updated your access to INFOCUS.  
>
> Current roles: Employee, Manager / Approver  
>
> Please sign in to review your account. Contact your administrator if you have any questions.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/)  
<a id="reminder"></a>

## Timesheet reminders

### 44. Incomplete timesheet reminder

**Scenario:** Sai has four incomplete working days in the last 30 days. The configured threshold is three.

**To:** Sai  
**Template:** `timesheet_reminder`

**Recipient / behaviour note:** More than three means four or more incomplete working days; the days need not be consecutive. Holidays, non-working days and approved leave affect the calculation. At most one reminder is queued per company-calendar day. A queued reminder is skipped if the timesheet is no longer overdue.

**Subject:** Please complete your timesheet

> Hello Sai,  
>
> Your timesheet has 4 incomplete working days in the last 30 days. The oldest incomplete day is 08 Dec 2026.  
>
> Please sign in and open myTime > Fill timesheet to complete your hours.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=myTime&view=Fill+timesheet)  
<a id="other"></a>

## Other notifications

### 45. Generic notification fallback

**Scenario:** An existing in-app event uses the generic email template instead of a dedicated template. The event supplies its own subject and message.

**To:** Sai  
**Template:** `notification`

**Recipient / behaviour note:** This is the default fallback example, not an extra automatic business event. Actual generic messages use the subject and message supplied by the triggering event. Saving a timesheet does not create an approval request.

**Subject:** New INFOCUS notification

> Hello Sai,  
>
> A new notification is available for you in INFOCUS. Please sign in to view the details.  
>
> Please sign in to INFOCUS to view this notification.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/)  
<a id="test"></a>

## Mailbox connection test

### 46. Mailbox connection test

**Scenario:** Meena is signed in with Admin access and selects Send test email in Mailbox integration.

**To:** Meena  
**Template:** `mailbox_test`

**Recipient / behaviour note:** Sent only to the signed-in administrator who requested the test. It is not sent to every employee.

**Subject:** Mailbox connection test

> Hello Meena,  
>
> This test email was requested from the INFOCUS administration page. Receiving this message confirms that the test email reached your mailbox.  
>
> No action is required. You can review the mailbox connection in Administration > Azure integration.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> [Open in INFOCUS](https://portal.infocuscs.com/?section=Administration&view=Azure+integration)  

## Review checklist

### Events that do not send a separate email

- Saving a timesheet does not send a timesheet approval or rejection email; timesheets are saved directly.
- Viewing or previewing an email template does not send an email.
- A second reviewer trying to decide an already completed request does not create another outcome email.
- Changing a leave type's name or automatic-approval waiting period alone does not trigger the company allowance email. Creating a leave type also does not trigger that update email.
- Deactivating an employee does not send an account email to that inactive employee. Account activation emails are triggered when an existing account changes to Active.
- The generic notification template is a fallback for events that already create notifications. It does not make every profile edit send an email.
- There is no automatic WFH approval email: WFH decisions are made by the assigned Manager or HR Manager.

The timesheet reminder looks at the previous 30 calendar days, excluding today, and counts incomplete working days within that period. The calculation also respects the employee's joining/creation date, when reminders were enabled, holidays and approved full/half-day leave. It is not a timer that sends an email exactly 72 hours after the last timesheet entry.

A mailbox connection test is an explicit administrator action. It can be requested while normal notification delivery is disabled, provided the sender and Azure connection are configured. The test still needs a valid, active recipient and the mail worker to process it.

### Checks to perform

| Check | Expected result |
|---|---|
| Submit leave requiring approval | Sai receives confirmation; Ravi and Meena each receive an action email. |
| Approve from either reviewer | One final approval; all participants receive the result; the other reviewer cannot override it. |
| Reject or cancel a pending leave request | One final result; no further approval action is permitted. |
| Change reviewers | Current reviewers receive action emails; removed reviewers are told no action is required. |
| WFH with Manager and HR Manager | Both receive the request; one approval or rejection is final. |
| Client information copies | Each additional manager receives work from home information on submission and when the status changes. |
| Check numeric formatting | Values such as 1 day, 0.5 days and 2 days; no long decimal tails. |
| Open an email button | The portal opens at the relevant request area; sign-in is required. |
| Compare with a customized template | Existing administrator changes remain unless Reset to default is used. |

## Implementation references

- [Email definitions and renderer](../src/domain/email-templates.ts)
- [Joint leave reviewers and leave email events](../database/migrations/018_leave_joint_approvals.sql)
- [Project, hierarchy, policy and access email events](../database/migrations/019_professional_notification_copy.sql)
- [WFH email events](../src/server/wfh.ts)
- [Mail worker, reminders and test email](../src/server/mailbox.ts)


<a id="client-emails"></a>

## Client information copies

An Admin adds `client.manager@example.com` and any other client email contacts to Sai’s hierarchy. Each address receives a separate copy. No account, approval permission, portal button or sign-in instruction is added. The greeting is “Hello Client” because the hierarchy stores an email address, not a contact name.

These examples use the same editable client template for all four lifecycle events. The dates, duration and status stay in the mandatory `{{details}}` block. The information-only footer remains present even when an administrator customizes the message.

### 47. Work from home — client submission copy

**Scenario:** Sai submits the request. It is waiting for a decision from Ravi or Meena.

**To:** client.manager@example.com and each additional configured client, in separate emails  
**Template:** `wfh_client_update`

**Subject:** Work from home request Pending - Sai - 21 Dec 2026 to 22 Dec 2026

> Hello Client,  
>
> Sai has submitted a work from home request. It is waiting for approval from the assigned Manager or HR Manager.  
>
> Employee: Sai  
> Start date: 21 Dec 2026  
> End date: 22 Dec 2026  
> Duration: 2 days  
> Status: Pending  
>
> We will send you an update when a decision is recorded. No action is required from you.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> This email is for information only. No approval or reply is required.  

### 48. Work from home — client approved copy

**Scenario:** Ravi or Meena records the first decision and the request is approved.

**To:** client.manager@example.com and each additional configured client, in separate emails  
**Template:** `wfh_client_update`

**Subject:** Work from home request Approved - Sai - 21 Dec 2026 to 22 Dec 2026

> Hello Client,  
>
> Sai's work from home request has been approved.  
>
> Employee: Sai  
> Start date: 21 Dec 2026  
> End date: 22 Dec 2026  
> Duration: 2 days  
> Status: Approved  
>
> This update is for your information. No action is required from you.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> This email is for information only. No approval or reply is required.  

### 49. Work from home — client rejected copy

**Scenario:** Ravi or Meena records the first decision and the request is rejected.

**To:** client.manager@example.com and each additional configured client, in separate emails  
**Template:** `wfh_client_update`

**Subject:** Work from home request Rejected - Sai - 21 Dec 2026 to 22 Dec 2026

> Hello Client,  
>
> Sai's work from home request has been rejected.  
>
> Employee: Sai  
> Start date: 21 Dec 2026  
> End date: 22 Dec 2026  
> Duration: 2 days  
> Status: Rejected  
>
> This update is for your information. No action is required from you.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> This email is for information only. No approval or reply is required.  

### 50. Work from home — client cancelled copy

**Scenario:** Sai cancels the request. For leave, a reviewer may also cancel while it is pending.

**To:** client.manager@example.com and each additional configured client, in separate emails  
**Template:** `wfh_client_update`

**Subject:** Work from home request Cancelled - Sai - 21 Dec 2026 to 22 Dec 2026

> Hello Client,  
>
> Sai's work from home request has been cancelled.  
>
> Employee: Sai  
> Start date: 21 Dec 2026  
> End date: 22 Dec 2026  
> Duration: 2 days  
> Status: Cancelled  
>
> This update is for your information. No action is required from you.  
>
> Thank you,  
> INFOCUS Consulting Services  
>
> This email is for information only. No approval or reply is required.  
