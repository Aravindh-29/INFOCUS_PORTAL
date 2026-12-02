ALTER TABLE time_entries ALTER COLUMN assignment_id DROP NOT NULL;
ALTER TABLE time_entries ADD COLUMN activity_code text;
ALTER TABLE time_entries ADD CONSTRAINT time_entries_source_check CHECK (
 (assignment_id IS NOT NULL AND activity_code IS NULL) OR
 (assignment_id IS NULL AND activity_code IS NOT NULL AND activity_code IN ('training','meetings','planning','reporting'))
);
CREATE UNIQUE INDEX time_entries_internal_unique ON time_entries(timesheet_id,activity_code,work_date) WHERE assignment_id IS NULL;
ALTER TABLE timesheet_approvals ALTER COLUMN assignment_id DROP NOT NULL;
CREATE UNIQUE INDEX timesheet_internal_approval_unique ON timesheet_approvals(timesheet_id) WHERE assignment_id IS NULL;

