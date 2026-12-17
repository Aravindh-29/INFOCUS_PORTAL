// Reuse the eligibility check in account setup, leave submission, and reports.
export const hierarchyPeople=`LEFT JOIN employees m ON m.id=h.manager_id
 LEFT JOIN employees hr ON hr.id=h.hr_partner_id`;

export const hierarchyReady=`COALESCE(
 m.employment_status='Active' AND m.roles && ARRAY['Approver','HR','Admin']::text[]
 AND m.id<>h.employee_id AND hr.employment_status='Active' AND 'HR'=ANY(hr.roles) AND hr.id<>h.employee_id,
 false)`;
