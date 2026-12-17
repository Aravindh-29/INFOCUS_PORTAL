CREATE TABLE wfh_approvers (
 employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 approver_id uuid NOT NULL REFERENCES employees(id),
 position smallint NOT NULL CHECK(position BETWEEN 1 AND 3),
 PRIMARY KEY(employee_id,approver_id), UNIQUE(employee_id,position),
 CHECK(employee_id<>approver_id)
);
-- Existing, eligible Manager/HR contacts become the initial WFH reviewers.
INSERT INTO wfh_approvers(employee_id,approver_id,position)
SELECT employee_id,approver_id,row_number() OVER(PARTITION BY employee_id ORDER BY priority)::smallint
FROM (SELECT h.employee_id,p.id AS approver_id,min(v.priority) AS priority
 FROM employee_hierarchy h CROSS JOIN LATERAL (VALUES(h.manager_id,1),(h.hr_partner_id,2)) v(id,priority)
 JOIN employees p ON p.id=v.id AND p.employment_status='Active' AND p.roles && ARRAY['Approver','HR','Admin']::text[]
 WHERE p.id<>h.employee_id GROUP BY h.employee_id,p.id) contacts;
CREATE TABLE wfh_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 employee_id uuid NOT NULL REFERENCES employees(id),
 starts_on date NOT NULL, ends_on date NOT NULL CHECK(ends_on>=starts_on),
 working_dates date[] NOT NULL CHECK(cardinality(working_dates)>0),
 reason text NOT NULL,
 status text NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Approved','Rejected','Cancelled')),
 decided_by uuid REFERENCES employees(id), decided_at timestamptz,
 decision_comment text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(status NOT IN ('Approved','Rejected') OR (decided_by IS NOT NULL AND decided_at IS NOT NULL))
);
CREATE INDEX wfh_employee_dates ON wfh_requests(employee_id,starts_on,ends_on);
CREATE TABLE wfh_request_approvers (
 request_id uuid NOT NULL REFERENCES wfh_requests(id) ON DELETE CASCADE,
 approver_id uuid NOT NULL REFERENCES employees(id),
 position smallint NOT NULL CHECK(position BETWEEN 1 AND 3),
 PRIMARY KEY(request_id,approver_id), UNIQUE(request_id,position)
);
CREATE INDEX wfh_reviewer_requests ON wfh_request_approvers(approver_id,request_id);
ALTER TABLE notifications DROP CONSTRAINT notifications_target_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_target_type_check
 CHECK(target_type IN ('leave','time_approval','timesheet','profile','leave_balance','wfh'));
