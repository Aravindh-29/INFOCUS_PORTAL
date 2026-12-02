DROP TRIGGER IF EXISTS notify_time ON timesheet_approvals;
DROP FUNCTION IF EXISTS portal_notify_time();

ALTER TABLE timesheets DROP CONSTRAINT timesheets_status_check;
UPDATE timesheets SET status='Saved',version=version+1 WHERE status<>'Saved';
ALTER TABLE timesheets ALTER COLUMN status SET DEFAULT 'Saved';
ALTER TABLE timesheets ADD CONSTRAINT timesheets_status_check CHECK(status='Saved');
DROP INDEX IF EXISTS timesheets_status_idx;

ALTER TABLE project_assignments ALTER COLUMN approver_id DROP NOT NULL;
UPDATE work_policies SET auto_approve_time=false,enforce_expected_hours=false,allow_reopen_approved=false;
UPDATE notifications SET read_at=now() WHERE target_type IN ('time_approval','timesheet') AND read_at IS NULL;
