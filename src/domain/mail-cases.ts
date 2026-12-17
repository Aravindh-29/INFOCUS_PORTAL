export const mailCases=[
  [
    "Work from home submitted",
    "Employee confirmation; approval emails to the assigned Manager and HR Manager; information copies to additional managers"
  ],
  [
    "Work from home approved / rejected / cancelled",
    "Employee and assigned Manager and HR Manager; information copies to additional managers"
  ],
  [
    "Leave submitted",
    "Employee confirmation; approval emails to the assigned Manager and HR Manager"
  ],
  [
    "Leave approved or rejected",
    "Employee and relevant Manager/HR reviewers; the first Manager or HR decision closes the review"
  ],
  [
    "Automatic leave approval",
    "Employee and relevant Manager/HR reviewers"
  ],
  [
    "Leave cancelled",
    "Employee and relevant Manager/HR reviewers"
  ],
  [
    "Pending leave reassigned",
    "Current Manager and HR reviewers receive an action request; previous reviewers, employee and hierarchy receive an update"
  ],
  [
    "Project assignment added / dates changed",
    "Assigned employee"
  ],
  [
    "Project assignment removed",
    "Assigned employee"
  ],
  [
    "Project renamed / activated / deactivated / deleted",
    "Employees assigned to that project"
  ],
  [
    "Reporting hierarchy changed",
    "Affected employee"
  ],
  [
    "Leave allowance / leave-type active status changed",
    "Affected employee, or all active employees for a common policy change"
  ],
  [
    "Account activated / access roles changed",
    "Affected active employee"
  ],
  [
    "More than 3 incomplete working days",
    "Affected employee, at most once per company-calendar day"
  ],
  [
    "Other existing in-app notification",
    "The notification recipient"
  ],
  [
    "Test email",
    "Signed-in administrator only"
  ]
] as const;
