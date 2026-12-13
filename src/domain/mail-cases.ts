export const mailCases=[
  [
    "Leave submitted",
    "Employee confirmation; assigned approver action request; assigned HR information"
  ],
  [
    "Leave approved or rejected",
    "Employee, assigned approver and assigned HR"
  ],
  [
    "Automatic leave approval",
    "Employee, assigned approver and assigned HR"
  ],
  [
    "Leave cancelled",
    "Employee, assigned approver and assigned HR"
  ],
  [
    "Pending leave reassigned",
    "New approver action request; previous approver and employee update"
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
