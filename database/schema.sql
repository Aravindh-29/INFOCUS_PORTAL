-- Fresh-install schema snapshot, assembled from migrations in order.
-- For application setup and upgrades, use npm run db:migrate.

-- Migration: 001_initial.sql
CREATE TABLE employees (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, entra_object_id uuid NOT NULL,
 display_name text NOT NULL, email text NOT NULL, auth_source text NOT NULL DEFAULT 'entra' CHECK(auth_source IN ('entra','local')), employee_number text, department text NOT NULL DEFAULT '',
 job_title text NOT NULL DEFAULT '', location text NOT NULL DEFAULT '', phone text NOT NULL DEFAULT '',
 emergency_contact text NOT NULL DEFAULT '', joined_on date, employment_status text NOT NULL DEFAULT 'Active'
 CHECK(employment_status IN ('Active','Inactive')), roles text[] NOT NULL DEFAULT '{}',
 access_verified_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,entra_object_id), CHECK(roles <@ ARRAY['Employee','Approver','HR','Admin']::text[])
);
CREATE INDEX employees_name_idx ON employees(lower(display_name));
CREATE TABLE local_credentials (
 employee_id uuid PRIMARY KEY REFERENCES employees(id), login_email text NOT NULL UNIQUE,
 password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE login_attempts (identifier text PRIMARY KEY, attempts integer NOT NULL DEFAULT 0, window_started_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE sessions (
 token_hash text PRIMARY KEY, employee_id uuid NOT NULL REFERENCES employees(id), expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_expiry_idx ON sessions(expires_at);
CREATE TABLE login_transactions (
 state_hash text PRIMARY KEY, browser_hash text NOT NULL, verifier text NOT NULL, nonce text NOT NULL,
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE companies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE, registration_number text NOT NULL DEFAULT '',
 active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE projects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id),
 code text NOT NULL UNIQUE, name text NOT NULL, description text NOT NULL DEFAULT '', active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE project_assignments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid NOT NULL REFERENCES employees(id),
 project_id uuid NOT NULL REFERENCES projects(id), approver_id uuid NOT NULL REFERENCES employees(id),
 starts_on date NOT NULL, ends_on date, allocation_percent numeric(5,2) NOT NULL CHECK(allocation_percent>0 AND allocation_percent<=100),
 created_at timestamptz NOT NULL DEFAULT now(), CHECK(ends_on IS NULL OR ends_on>=starts_on), CHECK(employee_id<>approver_id)
);
CREATE INDEX project_assignments_employee_idx ON project_assignments(employee_id,starts_on,ends_on);
CREATE TABLE employee_hierarchy (
 employee_id uuid PRIMARY KEY REFERENCES employees(id), manager_id uuid REFERENCES employees(id),
 leave_approver_id uuid REFERENCES employees(id), hr_partner_id uuid REFERENCES employees(id),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(employee_id IS DISTINCT FROM manager_id), CHECK(employee_id IS DISTINCT FROM leave_approver_id)
);
CREATE TABLE work_policies (
 id integer PRIMARY KEY CHECK(id=1), daily_minutes integer NOT NULL DEFAULT 480 CHECK(daily_minutes BETWEEN 60 AND 1440),
 max_daily_minutes integer NOT NULL DEFAULT 720 CHECK(max_daily_minutes BETWEEN daily_minutes AND 1440),
 max_weekly_minutes integer NOT NULL DEFAULT 2880 CHECK(max_weekly_minutes BETWEEN daily_minutes AND 10080),
 timezone text NOT NULL DEFAULT 'Asia/Singapore', updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO work_policies(id) VALUES(1);
CREATE TABLE holidays (
 day date PRIMARY KEY, name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE timesheets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid NOT NULL REFERENCES employees(id), week_start date NOT NULL,
 status text NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft','Submitted','Approved','Returned')),
 notes text NOT NULL DEFAULT '', version integer NOT NULL DEFAULT 1, submitted_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(employee_id,week_start), CHECK(extract(isodow FROM week_start)=1)
);
CREATE INDEX timesheets_status_idx ON timesheets(status,week_start);
CREATE TABLE time_entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), timesheet_id uuid NOT NULL REFERENCES timesheets(id) ON DELETE CASCADE,
 assignment_id uuid NOT NULL REFERENCES project_assignments(id), work_date date NOT NULL,
 minutes integer NOT NULL CHECK(minutes>0 AND minutes<=1440 AND minutes%15=0),
 work_location text NOT NULL CHECK(work_location IN ('Office','Home','Client office')),
 activity text NOT NULL DEFAULT 'Project delivery', UNIQUE(timesheet_id,assignment_id,work_date)
);
CREATE INDEX time_entries_date_idx ON time_entries(work_date,timesheet_id);
CREATE TABLE timesheet_approvals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), timesheet_id uuid NOT NULL REFERENCES timesheets(id) ON DELETE CASCADE,
 assignment_id uuid NOT NULL REFERENCES project_assignments(id), approver_id uuid NOT NULL REFERENCES employees(id),
 status text NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Approved','Returned')),
 comment text NOT NULL DEFAULT '', decided_at timestamptz, UNIQUE(timesheet_id,assignment_id)
);
CREATE INDEX timesheet_approver_idx ON timesheet_approvals(approver_id,status);
CREATE TABLE leave_types (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL,
 paid boolean NOT NULL DEFAULT true, active boolean NOT NULL DEFAULT true, requires_balance boolean NOT NULL DEFAULT true
);
INSERT INTO leave_types(code,name) VALUES('ANNUAL','Annual leave'),('SICK','Sick leave'),('PERSONAL','Personal leave');
INSERT INTO leave_types(code,name,paid,requires_balance) VALUES('UNPAID','Leave without pay',false,false);
CREATE TABLE leave_entitlements (
 employee_id uuid NOT NULL REFERENCES employees(id), leave_type_id uuid NOT NULL REFERENCES leave_types(id),
 year integer NOT NULL CHECK(year BETWEEN 2020 AND 2200), entitled_units integer NOT NULL DEFAULT 0 CHECK(entitled_units>=0),
 updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(employee_id,leave_type_id,year)
);
CREATE TABLE leave_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid NOT NULL REFERENCES employees(id),
 leave_type_id uuid NOT NULL REFERENCES leave_types(id), approver_id uuid NOT NULL REFERENCES employees(id),
 starts_on date NOT NULL, ends_on date NOT NULL, half_day boolean NOT NULL DEFAULT false,
 half_day_period text CHECK(half_day_period IN ('AM','PM')), requested_units integer NOT NULL CHECK(requested_units>0),
 reason text NOT NULL, status text NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Approved','Declined','Cancelled')),
 decision_comment text NOT NULL DEFAULT '', decided_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(ends_on>=starts_on), CHECK(employee_id<>approver_id),
 CHECK((half_day AND starts_on=ends_on AND half_day_period IS NOT NULL) OR (NOT half_day AND half_day_period IS NULL))
);
CREATE INDEX leave_requests_employee_idx ON leave_requests(employee_id,starts_on,ends_on);
CREATE INDEX leave_requests_approver_idx ON leave_requests(approver_id,status);
-- Units are half-days (1=half day, 2=one day); ledger entries are immutable events.
CREATE TABLE leave_ledger (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL REFERENCES leave_requests(id),
 employee_id uuid NOT NULL REFERENCES employees(id), leave_type_id uuid NOT NULL REFERENCES leave_types(id),
 year integer NOT NULL, units integer NOT NULL, event text NOT NULL CHECK(event IN ('Taken','Restored')),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(request_id,event)
);
CREATE TABLE audit_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor_id uuid REFERENCES employees(id),
 action text NOT NULL, entity_type text NOT NULL, entity_id text NOT NULL,
 details jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity_idx ON audit_events(entity_type,entity_id,created_at);
CREATE TABLE sync_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text NOT NULL CHECK(status IN ('Running','Succeeded','Failed')),
 processed integer NOT NULL DEFAULT 0, message text NOT NULL DEFAULT '', started_at timestamptz NOT NULL DEFAULT now(),
 finished_at timestamptz
);

-- Migration: 002_internal_efforts.sql
ALTER TABLE time_entries ALTER COLUMN assignment_id DROP NOT NULL;
ALTER TABLE time_entries ADD COLUMN activity_code text;
ALTER TABLE time_entries ADD CONSTRAINT time_entries_source_check CHECK (
 (assignment_id IS NOT NULL AND activity_code IS NULL) OR
 (assignment_id IS NULL AND activity_code IS NOT NULL AND activity_code IN ('training','meetings','planning','reporting'))
);
CREATE UNIQUE INDEX time_entries_internal_unique ON time_entries(timesheet_id,activity_code,work_date) WHERE assignment_id IS NULL;
ALTER TABLE timesheet_approvals ALTER COLUMN assignment_id DROP NOT NULL;
CREATE UNIQUE INDEX timesheet_internal_approval_unique ON timesheet_approvals(timesheet_id) WHERE assignment_id IS NULL;

-- Migration: 003_other_efforts.sql
ALTER TABLE time_entries DROP CONSTRAINT time_entries_source_check;
ALTER TABLE time_entries ADD CONSTRAINT time_entries_source_check CHECK (
 (assignment_id IS NOT NULL AND activity_code IS NULL) OR
 (assignment_id IS NULL AND activity_code IS NOT NULL AND activity_code IN ('training','meetings','planning','reporting','others'))
);

-- Migration: 004_portal_configuration.sql
ALTER TABLE work_policies
 ADD COLUMN work_start time NOT NULL DEFAULT '08:30',
 ADD COLUMN work_end time NOT NULL DEFAULT '18:00',
 ADD COLUMN working_days smallint[] NOT NULL DEFAULT ARRAY[1,2,3,4,5]::smallint[],
 ADD COLUMN weekend_entry_enabled boolean NOT NULL DEFAULT true,
 ADD COLUMN enforce_expected_hours boolean NOT NULL DEFAULT true,
 ADD COLUMN enforce_max_hours boolean NOT NULL DEFAULT true,
 ADD COLUMN auto_approve_time boolean NOT NULL DEFAULT false,
 ADD COLUMN auto_approve_leave boolean NOT NULL DEFAULT false,
 ADD COLUMN auto_approve_after_hours integer NOT NULL DEFAULT 72 CHECK(auto_approve_after_hours BETWEEN 1 AND 8760),
 ADD COLUMN allow_reopen_approved boolean NOT NULL DEFAULT true,
 ADD COLUMN default_location text NOT NULL DEFAULT 'Office' CHECK(default_location IN ('Office','Home','Client office')),
 ADD COLUMN default_landing_page text NOT NULL DEFAULT 'Dashboard' CHECK(default_landing_page IN ('Dashboard','Personal Staffing Page','Fill timesheet')),
 ADD COLUMN version integer NOT NULL DEFAULT 0,
 ADD CONSTRAINT policy_working_days CHECK(cardinality(working_days) BETWEEN 1 AND 7 AND working_days <@ ARRAY[0,1,2,3,4,5,6]::smallint[]),
 ADD CONSTRAINT policy_schedule CHECK(work_end>work_start);
ALTER TABLE leave_types ADD COLUMN default_days numeric(5,1) NOT NULL DEFAULT 0 CHECK(default_days BETWEEN 0 AND 366 AND default_days*2=trunc(default_days*2)), ADD COLUMN allow_half_day boolean NOT NULL DEFAULT true;
ALTER TABLE employees ADD COLUMN primary_skill text NOT NULL DEFAULT '',ADD COLUMN additional_skills text NOT NULL DEFAULT '',ADD COLUMN employment_type text NOT NULL DEFAULT 'Permanent',ADD COLUMN work_arrangement text NOT NULL DEFAULT 'Office';
ALTER TABLE timesheet_approvals ADD COLUMN decision_source text NOT NULL DEFAULT 'Manual' CHECK(decision_source IN ('Manual','Automatic'));
ALTER TABLE leave_requests ADD COLUMN decision_source text NOT NULL DEFAULT 'Manual' CHECK(decision_source IN ('Manual','Automatic'));
CREATE TABLE automation_runs(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,started_at timestamptz NOT NULL DEFAULT now(),finished_at timestamptz,processed integer NOT NULL DEFAULT 0,failed integer NOT NULL DEFAULT 0,message text NOT NULL DEFAULT '');
CREATE INDEX pending_timesheet_auto_idx ON timesheets(submitted_at) WHERE status='Submitted';
CREATE INDEX pending_leave_auto_idx ON leave_requests(created_at) WHERE status='Pending';

-- Migration: 005_notifications.sql
CREATE TABLE notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 recipient_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 event_key text NOT NULL,
 kind text NOT NULL,
 target_type text NOT NULL CHECK(target_type IN ('leave','time_approval','timesheet','profile','leave_balance')),
 target_id uuid NOT NULL,
 context_id uuid,
 title text NOT NULL,
 message text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 read_at timestamptz,
 UNIQUE(recipient_id,event_key)
);
CREATE INDEX notifications_unread ON notifications(recipient_id,created_at DESC,id) WHERE read_at IS NULL;

CREATE FUNCTION portal_notify_leave() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE employee_name text; type_name text;
BEGIN
 SELECT display_name INTO employee_name FROM employees WHERE id=NEW.employee_id;
 SELECT name INTO type_name FROM leave_types WHERE id=NEW.leave_type_id;
 IF TG_OP='INSERT' OR (NEW.status='Pending' AND NEW.approver_id IS DISTINCT FROM OLD.approver_id) THEN
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
  VALUES(NEW.approver_id,'leave-request:'||NEW.id||CASE WHEN TG_OP='UPDATE' THEN ':'||clock_timestamp()::text ELSE '' END,'approval','leave',NEW.id,'Leave approval requested',employee_name||' · '||type_name||' · '||NEW.starts_on||' – '||NEW.ends_on) ON CONFLICT DO NOTHING;
 END IF;
 IF TG_OP='UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
  IF NEW.status IN ('Approved','Declined') THEN
   INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
   VALUES(NEW.employee_id,'leave-decision:'||NEW.id||':'||NEW.status,'update','leave',NEW.id,'Leave request '||lower(NEW.status),type_name||' · '||NEW.starts_on||' – '||NEW.ends_on||CASE WHEN NEW.decision_source='Automatic' THEN ' · Automatic decision' ELSE '' END) ON CONFLICT DO NOTHING;
  ELSIF NEW.status='Cancelled' THEN
   INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
   VALUES(NEW.approver_id,'leave-cancelled:'||NEW.id,'update','leave',NEW.id,'Leave request cancelled',employee_name||' · '||NEW.starts_on||' – '||NEW.ends_on) ON CONFLICT DO NOTHING;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER notify_leave AFTER INSERT OR UPDATE ON leave_requests FOR EACH ROW EXECUTE FUNCTION portal_notify_leave();

CREATE FUNCTION portal_notify_time() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE employee_id uuid; employee_name text; week date; project_name text;
BEGIN
 SELECT t.employee_id,e.display_name,t.week_start INTO employee_id,employee_name,week FROM timesheets t JOIN employees e ON e.id=t.employee_id WHERE t.id=NEW.timesheet_id;
 SELECT p.name INTO project_name FROM project_assignments a JOIN projects p ON p.id=a.project_id WHERE a.id=NEW.assignment_id;
 project_name:=COALESCE(project_name,'Internal activities');
 IF TG_OP='INSERT' OR (NEW.status='Pending' AND NEW.approver_id IS DISTINCT FROM OLD.approver_id) THEN
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,context_id,title,message)
  VALUES(NEW.approver_id,'time-request:'||NEW.id||CASE WHEN TG_OP='UPDATE' THEN ':'||clock_timestamp()::text ELSE '' END,'approval','time_approval',NEW.id,NEW.timesheet_id,'Timesheet approval requested',employee_name||' · '||project_name||' · Week of '||week) ON CONFLICT DO NOTHING;
 END IF;
 IF TG_OP='UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('Approved','Returned') THEN
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,context_id,title,message)
  VALUES(employee_id,'time-decision:'||NEW.id||':'||NEW.status,'update','timesheet',NEW.timesheet_id,NEW.timesheet_id,'Project hours '||lower(NEW.status),project_name||' · Week of '||week||CASE WHEN NEW.decision_source='Automatic' THEN ' · Automatic decision' ELSE '' END) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER notify_time AFTER INSERT OR UPDATE ON timesheet_approvals FOR EACH ROW EXECUTE FUNCTION portal_notify_time();

CREATE FUNCTION portal_notify_staffing() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE project_name text;
BEGIN
 IF TG_TABLE_NAME='project_assignments' THEN
  IF TG_OP='UPDATE' AND (NEW.approver_id,NEW.starts_on,NEW.ends_on,NEW.allocation_percent) IS NOT DISTINCT FROM (OLD.approver_id,OLD.starts_on,OLD.ends_on,OLD.allocation_percent) THEN RETURN NEW; END IF;
  SELECT name INTO project_name FROM projects WHERE id=NEW.project_id;
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
  VALUES(NEW.employee_id,'assignment:'||NEW.id||':'||clock_timestamp()::text,'update','profile',NEW.employee_id,'Project assignment '||CASE WHEN TG_OP='INSERT' THEN 'added' ELSE 'updated' END,project_name||' · View your staffing details');
 ELSIF TG_TABLE_NAME='employee_hierarchy' THEN
  IF TG_OP='UPDATE' AND (NEW.manager_id,NEW.leave_approver_id,NEW.hr_partner_id) IS NOT DISTINCT FROM (OLD.manager_id,OLD.leave_approver_id,OLD.hr_partner_id) THEN RETURN NEW; END IF;
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
  VALUES(NEW.employee_id,'hierarchy:'||NEW.employee_id||':'||clock_timestamp()::text,'update','profile',NEW.employee_id,'Reporting relationships updated','View your manager, leave approver and HR partner in PSP.');
 ELSIF TG_TABLE_NAME='leave_entitlements' THEN
  IF TG_OP='UPDATE' AND NEW.entitled_units IS NOT DISTINCT FROM OLD.entitled_units THEN RETURN NEW; END IF;
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
  VALUES(NEW.employee_id,'entitlement:'||NEW.employee_id||':'||clock_timestamp()::text,'update','leave_balance',NEW.employee_id,'Leave allowance updated','Your leave entitlement for '||NEW.year||' has been updated.');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER notify_assignment AFTER INSERT OR UPDATE ON project_assignments FOR EACH ROW EXECUTE FUNCTION portal_notify_staffing();
CREATE TRIGGER notify_hierarchy AFTER INSERT OR UPDATE ON employee_hierarchy FOR EACH ROW EXECUTE FUNCTION portal_notify_staffing();
CREATE TRIGGER notify_entitlement AFTER INSERT OR UPDATE ON leave_entitlements FOR EACH ROW EXECUTE FUNCTION portal_notify_staffing();

-- Existing pending requests must be visible when notifications are enabled.
INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message,created_at)
 SELECT r.approver_id,'leave-request:'||r.id,'approval','leave',r.id,'Leave approval requested',e.display_name||' · '||l.name||' · '||r.starts_on||' – '||r.ends_on,r.created_at
 FROM leave_requests r JOIN employees e ON e.id=r.employee_id JOIN leave_types l ON l.id=r.leave_type_id WHERE r.status='Pending' ON CONFLICT DO NOTHING;
INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,context_id,title,message,created_at)
 SELECT a.approver_id,'time-request:'||a.id,'approval','time_approval',a.id,t.id,'Timesheet approval requested',e.display_name||' · '||COALESCE(p.name,'Internal activities')||' · Week of '||t.week_start,COALESCE(t.submitted_at,t.created_at)
 FROM timesheet_approvals a JOIN timesheets t ON t.id=a.timesheet_id JOIN employees e ON e.id=t.employee_id LEFT JOIN project_assignments pa ON pa.id=a.assignment_id LEFT JOIN projects p ON p.id=pa.project_id WHERE a.status='Pending' AND t.status='Submitted' ON CONFLICT DO NOTHING;

-- Migration: 006_flexible_effort.sql
ALTER TABLE employees ADD COLUMN data_origin text;
ALTER TABLE time_entries
 DROP CONSTRAINT time_entries_minutes_check,
 ADD CONSTRAINT time_entries_minutes_check CHECK(minutes BETWEEN 1 AND 1440);

ALTER TABLE work_policies
 ALTER COLUMN max_daily_minutes SET DEFAULT 1440,
 ALTER COLUMN max_weekly_minutes SET DEFAULT 10080,
 ALTER COLUMN enforce_expected_hours SET DEFAULT false,
 ALTER COLUMN enforce_max_hours SET DEFAULT false;

UPDATE work_policies
 SET max_daily_minutes=1440,max_weekly_minutes=10080,
     enforce_expected_hours=false,enforce_max_hours=false,weekend_entry_enabled=true,
     updated_at=now(),version=version+1
 WHERE id=1;

-- Migration: 007_project_management.sql
ALTER TABLE projects ALTER COLUMN company_id DROP NOT NULL;
ALTER TABLE projects ADD COLUMN location text NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN deleted_on date;
ALTER TABLE project_assignments ADD COLUMN removed_on date;
CREATE INDEX project_assignments_project_idx ON project_assignments(project_id);

-- Migration: 008_retire_project_allocation.sql
ALTER TABLE project_assignments RENAME COLUMN allocation_percent TO legacy_allocation_percent;
ALTER TABLE project_assignments ALTER COLUMN legacy_allocation_percent DROP NOT NULL;
COMMENT ON COLUMN project_assignments.legacy_allocation_percent IS 'Historical value. No longer used by the portal.';

CREATE OR REPLACE FUNCTION portal_notify_staffing() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE project_name text;
BEGIN
 IF TG_TABLE_NAME='project_assignments' THEN
  IF TG_OP='UPDATE' AND (NEW.approver_id,NEW.starts_on,NEW.ends_on) IS NOT DISTINCT FROM (OLD.approver_id,OLD.starts_on,OLD.ends_on) THEN RETURN NEW; END IF;
  SELECT name INTO project_name FROM projects WHERE id=NEW.project_id;
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
  VALUES(NEW.employee_id,'assignment:'||NEW.id||':'||clock_timestamp()::text,'update','profile',NEW.employee_id,'Project assignment '||CASE WHEN TG_OP='INSERT' THEN 'added' ELSE 'updated' END,project_name||' · View your staffing details');
 ELSIF TG_TABLE_NAME='employee_hierarchy' THEN
  IF TG_OP='UPDATE' AND (NEW.manager_id,NEW.leave_approver_id,NEW.hr_partner_id) IS NOT DISTINCT FROM (OLD.manager_id,OLD.leave_approver_id,OLD.hr_partner_id) THEN RETURN NEW; END IF;
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
  VALUES(NEW.employee_id,'hierarchy:'||NEW.employee_id||':'||clock_timestamp()::text,'update','profile',NEW.employee_id,'Reporting relationships updated','View your manager, leave approver and HR partner in PSP.');
 ELSIF TG_TABLE_NAME='leave_entitlements' THEN
  IF TG_OP='UPDATE' AND NEW.entitled_units IS NOT DISTINCT FROM OLD.entitled_units THEN RETURN NEW; END IF;
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
  VALUES(NEW.employee_id,'entitlement:'||NEW.employee_id||':'||clock_timestamp()::text,'update','leave_balance',NEW.employee_id,'Leave allowance updated','Your leave entitlement for '||NEW.year||' has been updated.');
 END IF;
 RETURN NEW;
END $$;

-- Migration: 009_project_approval_hierarchy.sql
ALTER TABLE projects ADD COLUMN time_approver_id uuid REFERENCES employees(id);

-- Migration: 010_report_project_entries.sql
CREATE INDEX time_entries_assignment_date_idx ON time_entries(assignment_id,work_date)
 WHERE assignment_id IS NOT NULL;

-- Migration: 011_save_timesheets_directly.sql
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

-- Migration: 012_leave_type_policies.sql
ALTER TABLE leave_types
 ADD COLUMN auto_approve boolean NOT NULL DEFAULT false,
 ADD COLUMN approval_wait_hours integer NOT NULL DEFAULT 72 CHECK(approval_wait_hours BETWEEN 0 AND 8760),
 ADD COLUMN removed_at timestamptz,
 ADD CONSTRAINT leave_types_removed_inactive CHECK(removed_at IS NULL OR NOT active);

-- Preserve the old waiting period for any additional leave types.
UPDATE leave_types
 SET auto_approve=p.auto_approve_leave AND leave_types.active,approval_wait_hours=p.auto_approve_after_hours
 FROM work_policies p WHERE p.id=1;

INSERT INTO leave_types(code,name,requires_balance) VALUES('EMERGENCY','Emergency leave',false)
 ON CONFLICT(code) DO NOTHING;

UPDATE leave_types
 SET auto_approve=true,
     approval_wait_hours=CASE WHEN code IN ('EMERGENCY','SICK') THEN 0 ELSE 72 END
 WHERE code IN ('EMERGENCY','SICK','ANNUAL','PERSONAL','PLANNED');

CREATE OR REPLACE FUNCTION portal_notify_leave() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE employee_name text; type_name text;
BEGIN
 SELECT display_name INTO employee_name FROM employees WHERE id=NEW.employee_id;
 SELECT name INTO type_name FROM leave_types WHERE id=NEW.leave_type_id;
 IF NEW.status='Pending' AND (TG_OP='INSERT' OR NEW.approver_id IS DISTINCT FROM OLD.approver_id) THEN
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
  VALUES(NEW.approver_id,'leave-request:'||NEW.id||CASE WHEN TG_OP='UPDATE' THEN ':'||clock_timestamp()::text ELSE '' END,'approval','leave',NEW.id,'Leave approval requested',employee_name||' · '||type_name||' · '||NEW.starts_on||' – '||NEW.ends_on) ON CONFLICT DO NOTHING;
 END IF;
 IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
  IF NEW.status IN ('Approved','Declined') THEN
   INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
   VALUES(NEW.employee_id,'leave-decision:'||NEW.id||':'||NEW.status,'update','leave',NEW.id,'Leave request '||lower(NEW.status),type_name||' · '||NEW.starts_on||' – '||NEW.ends_on||CASE WHEN NEW.decision_source='Automatic' THEN ' · Automatic decision' ELSE '' END) ON CONFLICT DO NOTHING;
  ELSIF NEW.status='Cancelled' THEN
   INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
   VALUES(NEW.approver_id,'leave-cancelled:'||NEW.id,'update','leave',NEW.id,'Leave request cancelled',employee_name||' · '||type_name||' · '||NEW.starts_on||' – '||NEW.ends_on) ON CONFLICT DO NOTHING;
  END IF;
 END IF;
 RETURN NEW;
END $$;

-- Migration: 013_mailbox.sql
CREATE TABLE mailbox_settings (
 id integer PRIMARY KEY CHECK(id=1), enabled boolean NOT NULL DEFAULT false,
 sender text NOT NULL DEFAULT '', leave_enabled boolean NOT NULL DEFAULT true,
 staffing_enabled boolean NOT NULL DEFAULT true, other_enabled boolean NOT NULL DEFAULT true,
 reminder_enabled boolean NOT NULL DEFAULT true, reminder_days integer NOT NULL DEFAULT 3 CHECK(reminder_days BETWEEN 1 AND 30),
 enabled_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(), worker_at timestamptz
);
INSERT INTO mailbox_settings(id) VALUES(1);
CREATE TABLE mail_outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), recipient_id uuid REFERENCES employees(id) ON DELETE SET NULL,
 event_key text NOT NULL, category text NOT NULL, subject text NOT NULL, body text NOT NULL,
 status text NOT NULL DEFAULT 'Queued' CHECK(status IN ('Queued','Sending','Accepted','Retry','Failed','Unknown','Skipped')),
 attempts integer NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 accepted_at timestamptz, last_error text NOT NULL DEFAULT '', UNIQUE(recipient_id,event_key)
);
CREATE INDEX mail_outbox_due ON mail_outbox(next_attempt_at) WHERE status IN ('Queued','Retry');
CREATE FUNCTION portal_queue_mail(recipient uuid,event text,category_name text,subject_text text,body_text text)
 RETURNS void LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
 INSERT INTO mail_outbox(recipient_id,event_key,category,subject,body)
 SELECT recipient,event,category_name,subject_text,body_text FROM mailbox_settings m
 JOIN employees e ON e.id=recipient AND e.employment_status='Active'
 WHERE m.id=1 AND m.enabled AND CASE category_name WHEN 'leave' THEN m.leave_enabled WHEN 'staffing' THEN m.staffing_enabled WHEN 'reminder' THEN m.reminder_enabled ELSE m.other_enabled END
 ON CONFLICT(recipient_id,event_key) DO NOTHING;
END $$;
CREATE FUNCTION portal_email_notification() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
 PERFORM portal_queue_mail(NEW.recipient_id,'notification:'||NEW.id,
 CASE WHEN NEW.target_type='leave' THEN 'leave' WHEN NEW.target_type='profile' THEN 'staffing' ELSE 'other' END,NEW.title,NEW.message);
 RETURN NEW;
END $$;
CREATE TRIGGER email_notification AFTER INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION portal_email_notification();
CREATE FUNCTION portal_email_leave() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE detail text; title text; person uuid; event text;
BEGIN
 SELECT e.display_name||' · '||l.name||' · '||NEW.starts_on||' – '||NEW.ends_on||' · '||(NEW.requested_units/2.0)||' days' INTO detail FROM employees e JOIN leave_types l ON l.id=NEW.leave_type_id WHERE e.id=NEW.employee_id;
 IF TG_OP='INSERT' THEN
  PERFORM portal_queue_mail(NEW.employee_id,'leave-receipt:'||NEW.id,'leave','Leave request received',detail||' · Status: '||NEW.status);
 END IF;
 IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
  title:='Leave request '||lower(NEW.status);event:='leave-watch:'||NEW.id||':'||NEW.status;
  IF NEW.status='Cancelled' THEN
   PERFORM portal_queue_mail(NEW.employee_id,'leave-self-cancel:'||NEW.id,'leave',title,detail);
  END IF;
  -- Approver already receives the existing request/cancellation notification.
  IF NEW.status IN ('Approved','Declined') THEN
   PERFORM portal_queue_mail(NEW.approver_id,event,'leave',title,detail||' · '||NEW.decision_source);
  END IF;
  SELECT hr_partner_id INTO person FROM employee_hierarchy WHERE employee_id=NEW.employee_id;
  IF person IS NOT NULL AND person<>NEW.employee_id AND person<>NEW.approver_id THEN
   PERFORM portal_queue_mail(person,event,'leave',title,detail);
  END IF;
 END IF;
 IF TG_OP='UPDATE' AND NEW.status='Pending' AND NEW.approver_id IS DISTINCT FROM OLD.approver_id THEN
  PERFORM portal_queue_mail(NEW.employee_id,'leave-rerouted:'||NEW.id||':'||clock_timestamp(),'leave','Leave approver updated',detail||' · Your request has been routed to your assigned approver.');
  PERFORM portal_queue_mail(OLD.approver_id,'leave-unassigned:'||NEW.id||':'||clock_timestamp(),'leave','Leave request reassigned',detail||' · No approval action is required from you.');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER email_leave AFTER INSERT OR UPDATE ON leave_requests FOR EACH ROW EXECUTE FUNCTION portal_email_leave();
CREATE FUNCTION portal_email_assignment_removed() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE title text;
BEGIN
 SELECT name INTO title FROM projects WHERE id=OLD.project_id;
 PERFORM portal_queue_mail(OLD.employee_id,'assignment-removed:'||OLD.id||':'||clock_timestamp(),'staffing','Project assignment removed',COALESCE(title,'Project')||' · Check your staffing details.');
 RETURN OLD;
END $$;
CREATE TRIGGER email_assignment_removed BEFORE DELETE ON project_assignments FOR EACH ROW EXECUTE FUNCTION portal_email_assignment_removed();
CREATE FUNCTION portal_email_employee() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
 IF NEW.employment_status='Active' AND OLD.employment_status IS DISTINCT FROM NEW.employment_status THEN
  PERFORM portal_queue_mail(NEW.id,'activated:'||NEW.id||':'||clock_timestamp(),'other','Your INFOCUS account is active','Your administrator has activated your account. Sign in to review your profile.');
 ELSIF NEW.roles IS DISTINCT FROM OLD.roles THEN
  PERFORM portal_queue_mail(NEW.id,'roles:'||NEW.id||':'||clock_timestamp(),'other','Your INFOCUS access roles changed','Sign in to review your current access roles.');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER email_employee AFTER UPDATE ON employees FOR EACH ROW EXECUTE FUNCTION portal_email_employee();
CREATE FUNCTION portal_email_allowance() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE person uuid;
BEGIN
 IF (NEW.default_days,NEW.active) IS DISTINCT FROM (OLD.default_days,OLD.active) THEN
  FOR person IN SELECT id FROM employees WHERE employment_status='Active' LOOP
   PERFORM portal_queue_mail(person,'allowance:'||NEW.id||':'||clock_timestamp(),'other','Leave policy updated',NEW.name||' · Allowance: '||NEW.default_days||' days · Active: '||NEW.active);
  END LOOP;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER email_allowance AFTER UPDATE ON leave_types FOR EACH ROW EXECUTE FUNCTION portal_email_allowance();

CREATE FUNCTION portal_email_assignment_change() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE project_name text;
BEGIN
 IF NEW.removed_on IS DISTINCT FROM OLD.removed_on AND NEW.removed_on IS NOT NULL THEN
  SELECT name INTO project_name FROM projects WHERE id=NEW.project_id;
  PERFORM portal_queue_mail(NEW.employee_id,'assignment-removed:'||NEW.id||':'||clock_timestamp(),'staffing','Project assignment removed',project_name||' · Effective '||NEW.removed_on);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER email_assignment_change AFTER UPDATE ON project_assignments FOR EACH ROW EXECUTE FUNCTION portal_email_assignment_change();
CREATE FUNCTION portal_email_project() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE person uuid;
BEGIN
 IF (NEW.active,NEW.deleted_on,NEW.name) IS DISTINCT FROM (OLD.active,OLD.deleted_on,OLD.name) THEN
  FOR person IN SELECT DISTINCT employee_id FROM project_assignments WHERE project_id=NEW.id AND removed_on IS NULL LOOP
   PERFORM portal_queue_mail(person,'project-change:'||NEW.id||':'||clock_timestamp(),'staffing','Your project details changed',NEW.name||' · Check your current project status in PSP.');
  END LOOP;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER email_project AFTER UPDATE ON projects FOR EACH ROW EXECUTE FUNCTION portal_email_project();

CREATE VIEW mailbox_missing_effort AS WITH settings AS (
 SELECT m.*,p.daily_minutes,p.working_days,p.timezone,(now() AT TIME ZONE p.timezone)::date AS today
 FROM mailbox_settings m CROSS JOIN work_policies p WHERE m.id=1 AND p.id=1 AND m.enabled AND m.reminder_enabled
 ), missing AS (
 SELECT e.id,s.today,count(*)::int AS days,min(d.day)::date AS oldest
 FROM settings s JOIN employees e ON e.employment_status='Active'
 CROSS JOIN LATERAL generate_series(greatest(s.today-30,COALESCE(e.joined_on,(e.created_at AT TIME ZONE s.timezone)::date),(s.enabled_at AT TIME ZONE s.timezone)::date)::timestamp,(s.today-1)::timestamp,interval '1 day') d(day)
 WHERE extract(dow FROM d.day)::smallint=ANY(s.working_days) AND NOT EXISTS(SELECT 1 FROM holidays h WHERE h.day=d.day::date)
 AND COALESCE((SELECT sum(te.minutes) FROM time_entries te JOIN timesheets t ON t.id=te.timesheet_id WHERE t.employee_id=e.id AND te.work_date=d.day::date),0)
 < s.daily_minutes * (1-COALESCE((SELECT max(CASE WHEN r.half_day THEN 0.5 ELSE 1 END) FROM leave_requests r WHERE r.employee_id=e.id AND r.status='Approved' AND d.day::date BETWEEN r.starts_on AND r.ends_on),0))
 GROUP BY e.id,s.today,s.reminder_days HAVING count(*)>s.reminder_days
 ) SELECT * FROM missing;

-- Migration: 014_password_change.sql
ALTER TABLE local_credentials ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;

-- Migration: 015_email_templates.sql
-- Template overrides are optional: the application supplies versioned default content.
CREATE TABLE email_templates (
 template_key text PRIMARY KEY, subject text NOT NULL CHECK(length(subject) BETWEEN 1 AND 180),
 body text NOT NULL CHECK(length(body) BETWEEN 20 AND 12000), version integer NOT NULL DEFAULT 1 CHECK(version>0),
 updated_by uuid REFERENCES employees(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE mail_outbox ADD COLUMN template_key text NOT NULL DEFAULT 'notification';
ALTER TABLE mail_outbox ADD COLUMN template_context jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE mail_outbox ADD COLUMN template_version integer;
ALTER TABLE mail_outbox ADD COLUMN rendered_html text;
ALTER TABLE mail_outbox ADD COLUMN rendered_text text;

CREATE FUNCTION portal_mail_quantity(value numeric) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE WHEN value IS NULL THEN 'No fixed allowance' ELSE trim_scale(round(value,2))::text END
$$;
CREATE FUNCTION portal_queue_templated_mail(recipient uuid,event text,category_name text,template_name text,context jsonb)
 RETURNS void LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
 INSERT INTO mail_outbox(recipient_id,event_key,category,subject,body,template_key,template_context)
 SELECT recipient,event,category_name,COALESCE(context->>'subject','INFOCUS notification'),
  COALESCE(context->>'message',CASE template_name
   WHEN 'wfh_received' THEN 'Your work from home request has been received and is waiting for approval.'
   WHEN 'wfh_action' THEN COALESCE(context->>'employee_name','An employee')||' has submitted a work from home request for your review.'
   WHEN 'wfh_update' THEN COALESCE(context->>'employee_name','An employee')||'''s work from home request is '||lower(COALESCE(context->>'status','updated'))||'.'
   ELSE 'A portal update is available.' END),template_name,
  context||jsonb_build_object('recipient_name',e.display_name)
 FROM mailbox_settings m JOIN employees e ON e.id=recipient AND e.employment_status='Active'
 WHERE m.id=1 AND m.enabled AND CASE category_name WHEN 'leave' THEN m.leave_enabled WHEN 'staffing' THEN m.staffing_enabled WHEN 'reminder' THEN m.reminder_enabled ELSE m.other_enabled END
 ON CONFLICT(recipient_id,event_key) DO NOTHING;
END $$;
CREATE OR REPLACE FUNCTION portal_queue_mail(recipient uuid,event text,category_name text,subject_text text,body_text text)
 RETURNS void LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE template_name text; path text;
BEGIN
 template_name:=CASE WHEN event LIKE 'assignment-removed:%' THEN 'project_removed'
  WHEN event LIKE 'project-change:%' THEN 'project_updated'
  WHEN event LIKE 'activated:%' OR event LIKE 'roles:%' THEN 'account_updated'
  WHEN event LIKE 'allowance:%' THEN 'leave_allowance'
  WHEN category_name='reminder' THEN 'timesheet_reminder' ELSE 'notification' END;
 path:=CASE WHEN category_name='reminder' THEN '/?section=myTime&view=Fill+timesheet'
  WHEN category_name='staffing' THEN '/?section=PSP&view=Personal+Staffing+Page'
  WHEN template_name='leave_allowance' THEN '/?section=Leave+management&view=Overview' ELSE '/' END;
 PERFORM portal_queue_templated_mail(recipient,event,category_name,template_name,
  jsonb_build_object('subject',subject_text,'message',body_text,'action_path',path));
END $$;

CREATE OR REPLACE FUNCTION portal_email_notification() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE template_name text; message_text text; path text; assignment_detail record; hierarchy_detail record;
BEGIN
 -- Request lifecycles own their email routing; in-app notifications must not send duplicates.
 IF NEW.target_type IN ('leave','wfh') THEN RETURN NEW; END IF;
 template_name:='notification';message_text:=NEW.message;path:='/';
 IF NEW.event_key LIKE 'assignment:%' THEN
  template_name:='project_assignment';path:='/?section=PSP&view=Personal+Staffing+Page';
  SELECT p.name,p.code,a.starts_on,a.ends_on INTO assignment_detail FROM project_assignments a JOIN projects p ON p.id=a.project_id WHERE a.id=split_part(NEW.event_key,':',2)::uuid;
  IF FOUND THEN message_text:=NEW.title||E'.\nProject: '||assignment_detail.name||' ('||assignment_detail.code||')'||E'\nStart date: '||to_char(assignment_detail.starts_on,'DD Mon YYYY')||E'\nEnd date: '||COALESCE(to_char(assignment_detail.ends_on,'DD Mon YYYY'),'Ongoing');END IF;
 ELSIF NEW.event_key LIKE 'hierarchy:%' THEN
  template_name:='hierarchy_updated';path:='/?section=PSP&view=Personal+Staffing+Page';
  SELECT m.display_name AS manager,a.display_name AS approver,h.display_name AS hr INTO hierarchy_detail FROM employee_hierarchy r LEFT JOIN employees m ON m.id=r.manager_id LEFT JOIN employees a ON a.id=r.leave_approver_id LEFT JOIN employees h ON h.id=r.hr_partner_id WHERE r.employee_id=NEW.recipient_id;
  IF FOUND THEN message_text:=E'Your reporting hierarchy has been updated.\nManager: '||COALESCE(hierarchy_detail.manager,'Not assigned')||E'\nLeave approver: '||COALESCE(hierarchy_detail.approver,'Not assigned')||E'\nHR partner: '||COALESCE(hierarchy_detail.hr,'Not assigned');END IF;
 ELSIF NEW.target_type='leave_balance' THEN template_name:='leave_allowance';path:='/?section=Leave+management&view=Overview';
 END IF;
 PERFORM portal_queue_templated_mail(NEW.recipient_id,'notification:'||NEW.id,
  CASE WHEN NEW.target_type='profile' THEN 'staffing' ELSE 'other' END,template_name,
  jsonb_build_object('subject',NEW.title,'message',message_text,'action_path',path));
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION portal_email_leave() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE ctx jsonb; person uuid; members uuid[]; event text; template_name text; action_text text; path text; employee_name text; type_name text; decision_name text; status_label text; message_text text;
BEGIN
 SELECT display_name INTO employee_name FROM employees WHERE id=NEW.employee_id;
 SELECT name INTO type_name FROM leave_types WHERE id=NEW.leave_type_id;
 SELECT display_name INTO decision_name FROM employees WHERE id=NEW.approver_id;
 status_label:=CASE WHEN NEW.status='Declined' THEN 'Rejected' ELSE NEW.status END;
 ctx:=jsonb_build_object('employee_name',employee_name,'leave_type',type_name,'start_date',NEW.starts_on::text,'end_date',NEW.ends_on::text,
  'days',portal_mail_quantity(NEW.requested_units/2.0),'status',status_label,'request_id',NEW.id,'subject','Leave request '||lower(status_label),
  'decision_by',CASE WHEN NEW.status IN ('Approved','Declined') THEN CASE WHEN NEW.decision_source='Automatic' THEN 'Automatic approval policy' ELSE decision_name END WHEN NEW.status='Cancelled' THEN employee_name ELSE NULL END,
  'decision_at',CASE WHEN NEW.decided_at IS NOT NULL AND NEW.status IN ('Approved','Declined') THEN to_char(NEW.decided_at AT TIME ZONE 'UTC','DD Mon YYYY HH24:MI')||' UTC' ELSE NULL END);
 SELECT ARRAY[NEW.employee_id,NEW.approver_id,h.manager_id,h.leave_approver_id,h.hr_partner_id] INTO members FROM employee_hierarchy h WHERE h.employee_id=NEW.employee_id;
 members:=COALESCE(members,ARRAY[NEW.employee_id,NEW.approver_id]);
 IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
  event:='leave-lifecycle:'||NEW.id||':'||NEW.status;
  FOR person IN SELECT DISTINCT unnest(members) LOOP
   IF person IS NULL THEN CONTINUE;END IF;
   template_name:='leave_update';action_text:='This update is for your information. Sign in to view the latest leave details.';
   path:=CASE WHEN person=NEW.employee_id THEN '/?section=Leave+management&view=My+requests' WHEN person=NEW.approver_id THEN '/?section=Approvals&view=Leave+approvals' ELSE '/?section=Workforce&view=Leave+reports' END;
   message_text:=employee_name||'''s leave request is '||lower(status_label)||'.';
   IF NEW.status='Pending' AND person=NEW.employee_id THEN template_name:='leave_received';message_text:='Your leave request has been received and is waiting for approval.';action_text:='You will receive an email when a decision is recorded.';
   ELSIF NEW.status='Pending' AND person=NEW.approver_id THEN template_name:='leave_action';message_text:=employee_name||' has submitted a leave request for your review.';action_text:='Please sign in and approve or reject this request.';
   ELSIF NEW.status='Pending' THEN message_text:=employee_name||' has submitted a leave request. The assigned approver will review it.';
   END IF;
   PERFORM portal_queue_templated_mail(person,event,'leave',template_name,ctx||jsonb_build_object('message',message_text,'action_text',action_text,'action_path',path));
  END LOOP;
 END IF;
 IF TG_OP='UPDATE' AND NEW.status='Pending' AND NEW.approver_id IS DISTINCT FROM OLD.approver_id THEN
  event:='leave-rerouted:'||NEW.id||':'||clock_timestamp();
  FOR person IN SELECT DISTINCT unnest(members||ARRAY[OLD.approver_id]) LOOP
   IF person IS NULL THEN CONTINUE;END IF;
   template_name:=CASE WHEN person=NEW.approver_id THEN 'leave_action' ELSE 'leave_update' END;
   action_text:=CASE WHEN person=NEW.approver_id THEN 'Please sign in and approve or reject this request.' WHEN person=OLD.approver_id THEN 'This request is no longer assigned to you. No approval action is required.' ELSE 'The request has been routed to the new assigned approver.' END;
   path:=CASE WHEN person=NEW.employee_id THEN '/?section=Leave+management&view=My+requests' WHEN person=NEW.approver_id THEN '/?section=Approvals&view=Leave+approvals' ELSE '/' END;
   PERFORM portal_queue_templated_mail(person,event,'leave',template_name,ctx||jsonb_build_object('message','The assigned approver for '||employee_name||'''s leave request has changed.','action_text',action_text,'action_path',path));
  END LOOP;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION portal_email_allowance() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE person uuid; allowance text;
BEGIN
 IF (NEW.default_days,NEW.active,NEW.requires_balance) IS DISTINCT FROM (OLD.default_days,OLD.active,OLD.requires_balance) THEN
  allowance:=CASE WHEN NEW.requires_balance THEN portal_mail_quantity(NEW.default_days)||' days' ELSE 'No fixed allowance' END;
  FOR person IN SELECT id FROM employees WHERE employment_status='Active' LOOP
   PERFORM portal_queue_mail(person,'allowance:'||NEW.id||':'||clock_timestamp(),'other','Leave policy updated',
    E'The company leave policy has been updated.\nLeave type: '||NEW.name||E'\nAnnual allowance: '||allowance||E'\nStatus: '||CASE WHEN NEW.active THEN 'Active' ELSE 'Inactive' END);
  END LOOP;
 END IF;
 RETURN NEW;
END $$;

-- Migration: 016_work_from_home.sql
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

-- Migration: 017_session_return.sql
ALTER TABLE login_transactions ADD COLUMN return_to text NOT NULL DEFAULT '/';

-- Migration: 018_leave_joint_approvals.sql
-- Keep assigned reviewers separate from the person who records the final decision.
-- Completed requests retain their original Manager; only pending requests are rerouted.
ALTER TABLE leave_requests
 ADD COLUMN hr_approver_id uuid REFERENCES employees(id),
 ADD COLUMN decided_by uuid REFERENCES employees(id),
 ADD CONSTRAINT leave_hr_not_self CHECK(hr_approver_id IS NULL OR hr_approver_id<>employee_id);
CREATE INDEX leave_requests_hr_approver_idx ON leave_requests(hr_approver_id,status);

UPDATE leave_requests r SET decided_by=COALESCE(
 (SELECT a.actor_id FROM audit_events a WHERE a.entity_type='leave' AND a.entity_id=r.id::text
  AND a.action='Leave'||r.status AND a.actor_id IS NOT NULL ORDER BY a.created_at DESC,a.id DESC LIMIT 1),
 CASE WHEN r.status='Cancelled' THEN r.employee_id ELSE r.approver_id END)
 WHERE r.status='Cancelled' OR (r.status IN ('Approved','Declined') AND r.decision_source='Manual');
-- A cancellation is an employee action even if the original approval was automatic.
UPDATE leave_requests r SET decision_source='Manual',decided_at=COALESCE(
 (SELECT a.created_at FROM audit_events a WHERE a.entity_type='leave' AND a.entity_id=r.id::text
  AND a.action='LeaveCancelled' ORDER BY a.created_at DESC,a.id DESC LIMIT 1),r.decided_at)
 WHERE r.status='Cancelled';

CREATE FUNCTION portal_leave_reviewers(employee uuid,manager uuid,hr_manager uuid)
 RETURNS TABLE(person uuid) LANGUAGE sql STABLE SET search_path FROM CURRENT AS $$
 SELECT e.id FROM employees e WHERE e.id<>employee AND e.employment_status='Active'
 AND ((e.id=manager AND e.roles && ARRAY['Approver','HR','Admin']::text[])
 OR (e.id=hr_manager AND 'HR'=ANY(e.roles)))
$$;

CREATE FUNCTION portal_leave_recipients(employee uuid,manager uuid,hr_manager uuid)
 RETURNS TABLE(person uuid) LANGUAGE sql STABLE SET search_path FROM CURRENT AS $$
 SELECT employee UNION SELECT person FROM portal_leave_reviewers(employee,manager,hr_manager)
 UNION SELECT reviewers.person FROM employee_hierarchy h
 CROSS JOIN LATERAL portal_leave_reviewers(employee,h.manager_id,h.hr_partner_id) reviewers
 WHERE h.employee_id=employee
$$;

CREATE OR REPLACE FUNCTION portal_notify_leave() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE employee_name text; type_name text; reviewers uuid[]; person uuid; event text; detail text;
BEGIN
 SELECT display_name INTO employee_name FROM employees WHERE id=NEW.employee_id;
 SELECT name INTO type_name FROM leave_types WHERE id=NEW.leave_type_id;
 SELECT ARRAY(SELECT r.person FROM portal_leave_reviewers(NEW.employee_id,NEW.approver_id,NEW.hr_approver_id) r) INTO reviewers;
 detail:=employee_name||' · '||type_name||' · '||to_char(NEW.starts_on,'DD Mon YYYY')||' – '||to_char(NEW.ends_on,'DD Mon YYYY');
 -- Retire action notices for a closed request or a reviewer removed from the assignment.
 UPDATE notifications SET read_at=COALESCE(read_at,now())
 WHERE target_type='leave' AND target_id=NEW.id AND kind='approval' AND read_at IS NULL
 AND (NEW.status<>'Pending' OR NOT(recipient_id=ANY(reviewers)));
 IF NEW.status='Pending' AND (TG_OP='INSERT' OR
  (NEW.approver_id,NEW.hr_approver_id) IS DISTINCT FROM (OLD.approver_id,OLD.hr_approver_id)) THEN
  event:='leave-request:'||NEW.id||CASE WHEN TG_OP='UPDATE' THEN ':'||clock_timestamp()::text ELSE '' END;
  FOREACH person IN ARRAY reviewers LOOP
   IF TG_OP='UPDATE' AND person=ANY(array_remove(ARRAY[OLD.approver_id,OLD.hr_approver_id],NULL)) THEN CONTINUE;END IF;
   INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
   VALUES(person,event,'approval','leave',NEW.id,'Leave approval requested',detail) ON CONFLICT DO NOTHING;
  END LOOP;
 END IF;
 IF (TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status) AND NEW.status IN ('Approved','Declined','Cancelled') THEN
  FOR person IN SELECT r.person FROM portal_leave_recipients(NEW.employee_id,NEW.approver_id,NEW.hr_approver_id) r
   JOIN employees e ON e.id=r.person AND e.employment_status='Active' LOOP
   INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
   VALUES(person,'leave-decision:'||NEW.id||':'||NEW.status,'update','leave',NEW.id,'Leave request '||lower(NEW.status),
    detail||CASE WHEN NEW.decision_source='Automatic' THEN ' · Automatic decision' ELSE '' END) ON CONFLICT DO NOTHING;
  END LOOP;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION portal_email_leave() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE ctx jsonb; person uuid; members uuid[]; reviewers uuid[]; event text; template_name text;
 action_text text; path text; employee_name text; type_name text; decision_name text; status_label text; message_text text;
BEGIN
 SELECT display_name INTO employee_name FROM employees WHERE id=NEW.employee_id;
 SELECT name INTO type_name FROM leave_types WHERE id=NEW.leave_type_id;
 SELECT display_name INTO decision_name FROM employees WHERE id=NEW.decided_by;
 SELECT ARRAY(SELECT r.person FROM portal_leave_reviewers(NEW.employee_id,NEW.approver_id,NEW.hr_approver_id) r) INTO reviewers;
 SELECT ARRAY(SELECT r.person FROM portal_leave_recipients(NEW.employee_id,NEW.approver_id,NEW.hr_approver_id) r) INTO members;
 -- Do not deliver an approval prompt once the request is closed or assigned elsewhere.
 UPDATE mail_outbox SET status='Skipped',last_error='The leave request is closed or is no longer assigned to this reviewer.',updated_at=now()
 WHERE template_key='leave_action' AND template_context->>'request_id'=NEW.id::text
 AND status IN ('Queued','Retry','Failed') AND (NEW.status<>'Pending' OR NOT(recipient_id=ANY(reviewers)));
 status_label:=CASE WHEN NEW.status='Declined' THEN 'Rejected' ELSE NEW.status END;
 ctx:=jsonb_build_object('employee_name',employee_name,'leave_type',type_name,'start_date',NEW.starts_on::text,'end_date',NEW.ends_on::text,
  'days',portal_mail_quantity(NEW.requested_units/2.0),'status',status_label,'request_id',NEW.id,'subject','Leave request '||lower(status_label),
  'decision_by',CASE WHEN NEW.status='Pending' THEN NULL WHEN NEW.decision_source='Automatic' THEN 'Automatic approval policy' ELSE decision_name END,
  'decision_at',CASE WHEN NEW.decided_at IS NOT NULL AND NEW.status<>'Pending' THEN to_char(NEW.decided_at AT TIME ZONE 'UTC','DD Mon YYYY HH24:MI')||' UTC' ELSE NULL END);
 IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
  event:='leave-lifecycle:'||NEW.id||':'||NEW.status;
  FOREACH person IN ARRAY members LOOP
   template_name:='leave_update';action_text:='Please sign in to view the request details.';
   path:=CASE WHEN person=NEW.employee_id THEN '/?section=Leave+management&view=My+requests' WHEN person=ANY(reviewers) THEN '/?section=Approvals&view=Leave+approvals' ELSE '/' END;
   message_text:=CASE WHEN person=NEW.employee_id THEN 'Your leave request has been ' ELSE employee_name||'''s leave request has been ' END||lower(status_label)||'.';
   IF NEW.status='Pending' AND person=NEW.employee_id THEN
    template_name:='leave_received';message_text:='Your leave request has been created and is waiting for approval.';
    action_text:='You will receive another email when your Manager or HR Manager records a decision.';
   ELSIF NEW.status='Pending' AND person=ANY(reviewers) THEN
    template_name:='leave_action';message_text:=employee_name||' has submitted a leave request for your review.';
    action_text:='Please review this request. Either the Manager or HR Manager may approve, reject or cancel it. The first decision is final.';
   ELSIF NEW.status='Pending' THEN CONTINUE;
   END IF;
   PERFORM portal_queue_templated_mail(person,event,'leave',template_name,ctx||jsonb_build_object('message',message_text,'action_text',action_text,'action_path',path));
  END LOOP;
 END IF;
 IF TG_OP='UPDATE' AND NEW.status='Pending' AND
  (NEW.approver_id,NEW.hr_approver_id) IS DISTINCT FROM (OLD.approver_id,OLD.hr_approver_id) THEN
  event:='leave-rerouted:'||NEW.id||':'||clock_timestamp();
  FOR person IN SELECT DISTINCT unnest(members||ARRAY[OLD.approver_id,OLD.hr_approver_id]) LOOP
   IF person IS NULL THEN CONTINUE;END IF;
   template_name:=CASE WHEN person=ANY(reviewers) THEN 'leave_action' ELSE 'leave_update' END;
   message_text:=CASE WHEN person=NEW.employee_id THEN 'The reviewers assigned to your leave request have changed.'
    ELSE 'The reviewers assigned to '||employee_name||'''s leave request have changed.' END;
   action_text:=CASE WHEN person=ANY(reviewers) THEN 'Please review this request. Either the Manager or HR Manager may approve, reject or cancel it. The first decision is final.'
    WHEN person=NEW.employee_id THEN 'Your leave request is waiting for approval.'
    ELSE 'This request is no longer assigned to you. No action is required.' END;
   path:=CASE WHEN person=NEW.employee_id THEN '/?section=Leave+management&view=My+requests' WHEN person=ANY(reviewers) THEN '/?section=Approvals&view=Leave+approvals' ELSE '/' END;
   PERFORM portal_queue_templated_mail(person,event,'leave',template_name,ctx||jsonb_build_object('message',message_text,'action_text',action_text,'action_path',path));
  END LOOP;
 END IF;
 RETURN NEW;
END $$;

-- Existing pending requests gain both eligible reviewers. Completed decisions are unchanged.
UPDATE leave_requests r SET approver_id=h.manager_id,hr_approver_id=h.hr_partner_id
FROM employee_hierarchy h JOIN employees m ON m.id=h.manager_id JOIN employees hr ON hr.id=h.hr_partner_id
WHERE r.employee_id=h.employee_id AND r.status='Pending' AND m.id<>h.employee_id AND hr.id<>h.employee_id
 AND m.employment_status='Active' AND m.roles && ARRAY['Approver','HR','Admin']::text[]
 AND hr.employment_status='Active' AND 'HR'=ANY(hr.roles)
 AND (r.approver_id,r.hr_approver_id) IS DISTINCT FROM (h.manager_id,h.hr_partner_id);

-- Older trigger versions left closed or reassigned approval prompts unread/queued.
UPDATE notifications n SET read_at=COALESCE(n.read_at,now()) FROM leave_requests r
WHERE n.target_type='leave' AND n.target_id=r.id AND n.kind='approval' AND n.read_at IS NULL
 AND (r.status<>'Pending' OR NOT EXISTS (
  SELECT 1 FROM portal_leave_reviewers(r.employee_id,r.approver_id,r.hr_approver_id) reviewer WHERE reviewer.person=n.recipient_id));
UPDATE mail_outbox q SET status='Skipped',last_error='The leave request is closed or is no longer assigned to this reviewer.',updated_at=now()
FROM leave_requests r WHERE q.template_key='leave_action' AND q.template_context->>'request_id'=r.id::text
 AND q.status IN ('Queued','Retry','Failed') AND (r.status<>'Pending' OR NOT EXISTS (
  SELECT 1 FROM portal_leave_reviewers(r.employee_id,r.approver_id,r.hr_approver_id) reviewer WHERE reviewer.person=q.recipient_id));

-- Migration: 019_professional_notification_copy.sql
-- Improve future notifications without changing saved administrator templates or sent mail.
CREATE OR REPLACE FUNCTION portal_email_notification() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE template_name text; message_text text; action_text text; path text; assignment_detail record; hierarchy_detail record;
BEGIN
 IF NEW.target_type IN ('leave','wfh') THEN RETURN NEW; END IF;
 template_name:='notification';message_text:=NEW.message;
 action_text:='Please sign in to view this update.';path:='/';
 IF NEW.event_key LIKE 'assignment:%' THEN
  template_name:='project_assignment';path:='/?section=PSP&view=Personal+Staffing+Page';
  SELECT p.name,p.code,c.name AS client_name,a.starts_on,a.ends_on INTO assignment_detail
   FROM project_assignments a JOIN projects p ON p.id=a.project_id LEFT JOIN companies c ON c.id=p.company_id
   WHERE a.id=split_part(NEW.event_key,':',2)::uuid;
  IF FOUND THEN
   message_text:=CASE WHEN NEW.title='Project assignment added' THEN 'You have been assigned to the following project.' ELSE 'Your project assignment has been updated.' END
    ||E'\n\nProject: '||assignment_detail.name||' ('||assignment_detail.code||')'
    ||E'\nClient: '||COALESCE(assignment_detail.client_name,'Not assigned')
    ||E'\nStart date: '||to_char(assignment_detail.starts_on,'DD Mon YYYY')
    ||E'\nEnd date: '||COALESCE(to_char(assignment_detail.ends_on,'DD Mon YYYY'),'Not specified');
  ELSE message_text:='Your project assignment has been updated.';END IF;
  action_text:='Please open your Personal Staffing Page to review the assignment details.';
 ELSIF NEW.event_key LIKE 'hierarchy:%' THEN
  template_name:='hierarchy_updated';path:='/?section=PSP&view=Personal+Staffing+Page';
  SELECT m.display_name AS manager,h.display_name AS hr INTO hierarchy_detail
   FROM employee_hierarchy r LEFT JOIN employees m ON m.id=r.manager_id LEFT JOIN employees h ON h.id=r.hr_partner_id
   WHERE r.employee_id=NEW.recipient_id;
  message_text:='Your reporting hierarchy has been updated.';
  IF FOUND THEN message_text:=message_text||E'\n\nManager: '||COALESCE(hierarchy_detail.manager,'Not assigned')
   ||E'\nHR Manager: '||COALESCE(hierarchy_detail.hr,'Not assigned');END IF;
  action_text:='Please review your reporting details in the portal. Either your Manager or HR Manager can decide a pending leave request.';
 ELSIF NEW.target_type='leave_balance' THEN
  template_name:='leave_allowance';path:='/?section=Leave+management&view=Overview';
  action_text:='Please open Leave management to review your current leave allowance and balance.';
 END IF;
 PERFORM portal_queue_templated_mail(NEW.recipient_id,'notification:'||NEW.id,
  CASE WHEN NEW.target_type='profile' THEN 'staffing' ELSE 'other' END,template_name,
  jsonb_build_object('subject',NEW.title,'message',message_text,'action_text',action_text,'action_path',path));
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION portal_email_assignment_removed() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE project_name text;
BEGIN
 SELECT name INTO project_name FROM projects WHERE id=OLD.project_id;
 PERFORM portal_queue_templated_mail(OLD.employee_id,'assignment-removed:'||OLD.id||':'||clock_timestamp(),'staffing','project_removed',
  jsonb_build_object('subject','Project assignment removed','message','Your assignment to '||COALESCE(project_name,'the project')||' has been removed.',
   'action_text','Please open your Personal Staffing Page to review your current assignments. Contact your Manager if you have any questions.',
   'action_path','/?section=PSP&view=Personal+Staffing+Page'));
 RETURN OLD;
END $$;

CREATE OR REPLACE FUNCTION portal_email_assignment_change() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE project_name text;
BEGIN
 IF NEW.removed_on IS DISTINCT FROM OLD.removed_on AND NEW.removed_on IS NOT NULL THEN
  SELECT name INTO project_name FROM projects WHERE id=NEW.project_id;
  PERFORM portal_queue_templated_mail(NEW.employee_id,'assignment-removed:'||NEW.id||':'||clock_timestamp(),'staffing','project_removed',
   jsonb_build_object('subject','Project assignment removed',
    'message','Your assignment to '||project_name||' has been removed, effective '||to_char(NEW.removed_on,'DD Mon YYYY')||'.',
    'action_text','Please open your Personal Staffing Page to review your current assignments. Contact your Manager if you have any questions.',
    'action_path','/?section=PSP&view=Personal+Staffing+Page'));
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION portal_email_project() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE person uuid; message_text text;
BEGIN
 IF (NEW.active,NEW.deleted_on,NEW.name) IS DISTINCT FROM (OLD.active,OLD.deleted_on,OLD.name) THEN
  message_text:='The details of a project assigned to you have changed.'||E'\n\nProject: '||NEW.name||' ('||NEW.code||')';
  IF NEW.name IS DISTINCT FROM OLD.name THEN message_text:=message_text||E'\nPrevious name: '||OLD.name;END IF;
  message_text:=message_text||E'\nStatus: '||CASE WHEN NEW.deleted_on IS NOT NULL THEN 'Removed' WHEN NEW.active THEN 'Active' ELSE 'Inactive' END;
  IF NEW.deleted_on IS NOT NULL THEN message_text:=message_text||E'\nEffective date: '||to_char(NEW.deleted_on,'DD Mon YYYY');END IF;
  FOR person IN SELECT DISTINCT employee_id FROM project_assignments WHERE project_id=NEW.id AND removed_on IS NULL LOOP
   PERFORM portal_queue_templated_mail(person,'project-change:'||NEW.id||':'||clock_timestamp(),'staffing','project_updated',
    jsonb_build_object('subject','Project details updated','message',message_text,
     'action_text','Please open your Personal Staffing Page to review the latest project details.',
     'action_path','/?section=PSP&view=Personal+Staffing+Page'));
  END LOOP;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION portal_email_employee() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE subject_text text; message_text text; role_names text;
BEGIN
 IF NEW.employment_status='Active' AND (OLD.employment_status IS DISTINCT FROM NEW.employment_status OR NEW.roles IS DISTINCT FROM OLD.roles) THEN
  SELECT string_agg(CASE role WHEN 'Approver' THEN 'Manager / Approver' ELSE role END,', ' ORDER BY ordinality)
   INTO role_names FROM unnest(NEW.roles) WITH ORDINALITY AS selected(role,ordinality);
  IF OLD.employment_status IS DISTINCT FROM NEW.employment_status THEN
   subject_text:='Your INFOCUS account is ready';message_text:='Your INFOCUS account has been activated. You can now sign in to the portal.';
  ELSE subject_text:='Your INFOCUS access has been updated';message_text:='An administrator has updated your access to INFOCUS.';END IF;
  PERFORM portal_queue_templated_mail(NEW.id,'account-update:'||NEW.id||':'||clock_timestamp(),'other','account_updated',
   jsonb_build_object('subject',subject_text,'message',message_text||E'\n\nCurrent roles: '||COALESCE(role_names,'No roles assigned'),
    'action_text','Please sign in to review your account. Contact your administrator if you have any questions.','action_path','/'));
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION portal_email_allowance() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE person uuid; allowance text;
BEGIN
 IF (NEW.default_days,NEW.active,NEW.requires_balance) IS DISTINCT FROM (OLD.default_days,OLD.active,OLD.requires_balance) THEN
  allowance:=CASE WHEN NEW.requires_balance THEN portal_mail_quantity(NEW.default_days)||CASE WHEN NEW.default_days=1 THEN ' day' ELSE ' days' END ELSE 'No fixed allowance' END;
  FOR person IN SELECT id FROM employees WHERE employment_status='Active' LOOP
   PERFORM portal_queue_templated_mail(person,'allowance:'||NEW.id||':'||clock_timestamp(),'other','leave_allowance',
    jsonb_build_object('subject','Leave policy updated',
     'message',E'The company leave policy has been updated.\n\nLeave type: '||NEW.name||E'\nAnnual allowance: '||allowance||E'\nStatus: '||CASE WHEN NEW.active THEN 'Active' ELSE 'Inactive' END,
     'action_text','Please open Leave management to review your current allowance and balance. Contact HR if you have any questions.',
     'action_path','/?section=Leave+management&view=Overview'));
  END LOOP;
 END IF;
 RETURN NEW;
END $$;

-- Migration: 020_client_contacts.sql
-- Client contacts receive information only. They are never application users or approvers.
CREATE TABLE employee_client_contacts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 email text NOT NULL CHECK(email=lower(btrim(email)) AND length(email)<=254 AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(employee_id,email)
);
ALTER TABLE mail_outbox ADD COLUMN client_contact_id uuid REFERENCES employee_client_contacts(id) ON DELETE SET NULL;
ALTER TABLE mail_outbox ADD COLUMN recipient_email text;
ALTER TABLE mail_outbox ADD CONSTRAINT mail_outbox_client_recipient CHECK(
 recipient_email IS NULL OR (recipient_id IS NULL AND recipient_email=lower(btrim(recipient_email))
 AND length(recipient_email)<=254 AND recipient_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 AND template_key IN ('leave_client_update','wfh_client_update'))
);
CREATE UNIQUE INDEX mail_outbox_client_event ON mail_outbox(event_key,lower(recipient_email)) WHERE recipient_email IS NOT NULL;

CREATE FUNCTION portal_wfh_reviewers(employee uuid) RETURNS TABLE(person uuid,reviewer_position smallint)
 LANGUAGE sql STABLE SET search_path FROM CURRENT AS $$
 SELECT reviewer.person,row_number() OVER(ORDER BY CASE WHEN reviewer.person=h.manager_id THEN 1 ELSE 2 END)::smallint
 FROM employee_hierarchy h CROSS JOIN LATERAL portal_leave_reviewers(employee,h.manager_id,h.hr_partner_id) reviewer
 WHERE h.employee_id=employee
$$;

CREATE FUNCTION portal_queue_client_mail(employee uuid,event text,category_name text,template_name text,context jsonb)
 RETURNS void LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE safe_context jsonb; request_employee uuid; internal_ids uuid[];
BEGIN
 -- Resolve the request server-side and accept only the two informational message types.
 IF template_name='leave_client_update' AND category_name='leave' THEN
  SELECT r.employee_id,ARRAY(SELECT person FROM portal_leave_recipients(r.employee_id,r.approver_id,r.hr_approver_id))
   INTO request_employee,internal_ids FROM leave_requests r WHERE r.id::text=context->>'request_id';
 ELSIF template_name='wfh_client_update' AND category_name='other' THEN
  SELECT r.employee_id,ARRAY(SELECT r.employee_id UNION SELECT a.approver_id FROM wfh_request_approvers a WHERE a.request_id=r.id
   UNION SELECT person FROM portal_wfh_reviewers(r.employee_id))
   INTO request_employee,internal_ids FROM wfh_requests r WHERE r.id::text=context->>'request_id';
 ELSE RAISE EXCEPTION 'Unsupported client notification type'; END IF;
 IF request_employee IS DISTINCT FROM employee THEN RETURN;END IF;
 -- Explicit allowlist: private leave type, reason, comments and decision identity never leave the portal.
 safe_context:=jsonb_build_object('employee_name',context->>'employee_name','start_date',context->>'start_date',
  'end_date',context->>'end_date','days',context->>'days','status',context->>'status','request_id',context->>'request_id',
  'message',context->>'message','recipient_name','Client',
  'action_text','This email is for your information only. The employee''s Manager or HR Manager will handle approvals in INFOCUS. No action is required from you.');
 INSERT INTO mail_outbox(client_contact_id,recipient_email,event_key,category,subject,body,template_key,template_context)
 SELECT contact.id,contact.email,event,category_name,'INFOCUS request update',COALESCE(safe_context->>'message','A request status has changed.'),template_name,safe_context
 FROM employee_client_contacts contact JOIN employees e ON e.id=contact.employee_id AND e.employment_status='Active'
 CROSS JOIN mailbox_settings m
 WHERE contact.employee_id=employee AND m.id=1 AND m.enabled
 AND CASE category_name WHEN 'leave' THEN m.leave_enabled ELSE m.other_enabled END
 AND NOT EXISTS(SELECT 1 FROM employees person WHERE person.id=ANY(internal_ids) AND person.employment_status='Active' AND lower(btrim(person.email))=contact.email)
 ON CONFLICT(event_key,lower(recipient_email)) WHERE recipient_email IS NOT NULL DO NOTHING;
END $$;

CREATE FUNCTION portal_email_leave_clients() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE employee_name text; label text;
BEGIN
 IF TG_OP='UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW;END IF;
 SELECT display_name INTO employee_name FROM employees WHERE id=NEW.employee_id;
 label:=CASE WHEN NEW.status='Declined' THEN 'Rejected' ELSE NEW.status END;
 PERFORM portal_queue_client_mail(NEW.employee_id,'leave-client:'||NEW.id||':'||NEW.status,'leave','leave_client_update',
  jsonb_build_object('employee_name',employee_name,'start_date',NEW.starts_on::text,'end_date',NEW.ends_on::text,
   'days',portal_mail_quantity(NEW.requested_units/2.0),'status',label,'request_id',NEW.id,
   'message',CASE WHEN NEW.status='Pending' THEN employee_name||' has submitted a leave request. It is waiting for approval.'
    ELSE employee_name||'''s leave request has been '||lower(label)||'.' END));
 RETURN NEW;
END $$;
CREATE TRIGGER email_leave_clients AFTER INSERT OR UPDATE ON leave_requests FOR EACH ROW EXECUTE FUNCTION portal_email_leave_clients();

-- Replace the former WFH-only reviewer list with the established Manager / HR hierarchy.
-- Completed requests retain their original reviewer snapshots and decision history.
DELETE FROM wfh_approvers;
INSERT INTO wfh_approvers(employee_id,approver_id,position)
 SELECT h.employee_id,r.person,r.reviewer_position FROM employee_hierarchy h CROSS JOIN LATERAL portal_wfh_reviewers(h.employee_id) r;
DELETE FROM wfh_request_approvers a USING wfh_requests r WHERE a.request_id=r.id AND r.status='Pending';
INSERT INTO wfh_request_approvers(request_id,approver_id,position)
 SELECT r.id,p.person,p.reviewer_position FROM wfh_requests r CROSS JOIN LATERAL portal_wfh_reviewers(r.employee_id) p WHERE r.status='Pending';
UPDATE notifications n SET read_at=now() FROM wfh_requests r
 WHERE n.target_type='wfh' AND n.target_id=r.id AND r.status='Pending' AND n.kind='approval' AND n.read_at IS NULL;
UPDATE mail_outbox m SET status='Skipped',last_error='WFH approval now uses the employee Manager and HR Manager.',updated_at=now()
 WHERE m.template_key='wfh_action' AND m.status IN ('Queued','Retry','Failed')
 AND EXISTS(SELECT 1 FROM wfh_requests r WHERE r.id::text=m.template_context->>'request_id' AND r.status='Pending');
INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
 SELECT a.approver_id,'wfh:'||r.id||':manager-hr-hierarchy','approval','wfh',r.id,'Work-from-home approval requested',
 e.display_name||' has a pending work from home request. Either the Manager or HR Manager may approve or reject it. The first decision is final.'
 FROM wfh_requests r JOIN wfh_request_approvers a ON a.request_id=r.id JOIN employees e ON e.id=r.employee_id WHERE r.status='Pending'
 ON CONFLICT(recipient_id,event_key) DO NOTHING;
SELECT portal_queue_templated_mail(a.approver_id,'wfh:'||r.id||':manager-hr-hierarchy','other','wfh_action',
 jsonb_build_object('employee_name',e.display_name,'start_date',r.starts_on::text,'end_date',r.ends_on::text,
  'days',cardinality(r.working_dates),'status',r.status,'request_id',r.id,
  'message',e.display_name||' has a pending work from home request for your review.',
  'action_text','Please sign in to approve or reject this request. Either the Manager or HR Manager may decide it. The first decision is final.',
  'action_path','/?section=Approvals&view=WFH+approvals'))
 FROM wfh_requests r JOIN wfh_request_approvers a ON a.request_id=r.id JOIN employees e ON e.id=r.employee_id WHERE r.status='Pending';
-- Pending requests without an eligible internal hierarchy remain pending, with no unauthorized reviewer.

-- Migration: 021_leave_submitted_wording.sql
-- Use submitted in future leave confirmations; preserve customized templates and sent messages.
CREATE OR REPLACE FUNCTION portal_email_leave() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE ctx jsonb; person uuid; members uuid[]; reviewers uuid[]; event text; template_name text;
 action_text text; path text; employee_name text; type_name text; decision_name text; status_label text; message_text text;
BEGIN
 SELECT display_name INTO employee_name FROM employees WHERE id=NEW.employee_id;
 SELECT name INTO type_name FROM leave_types WHERE id=NEW.leave_type_id;
 SELECT display_name INTO decision_name FROM employees WHERE id=NEW.decided_by;
 SELECT ARRAY(SELECT r.person FROM portal_leave_reviewers(NEW.employee_id,NEW.approver_id,NEW.hr_approver_id) r) INTO reviewers;
 SELECT ARRAY(SELECT r.person FROM portal_leave_recipients(NEW.employee_id,NEW.approver_id,NEW.hr_approver_id) r) INTO members;
 -- Do not deliver an approval prompt once the request is closed or assigned elsewhere.
 UPDATE mail_outbox SET status='Skipped',last_error='The leave request is closed or is no longer assigned to this reviewer.',updated_at=now()
 WHERE template_key='leave_action' AND template_context->>'request_id'=NEW.id::text
 AND status IN ('Queued','Retry','Failed') AND (NEW.status<>'Pending' OR NOT(recipient_id=ANY(reviewers)));
 status_label:=CASE WHEN NEW.status='Declined' THEN 'Rejected' ELSE NEW.status END;
 ctx:=jsonb_build_object('employee_name',employee_name,'leave_type',type_name,'start_date',NEW.starts_on::text,'end_date',NEW.ends_on::text,
  'days',portal_mail_quantity(NEW.requested_units/2.0),'status',status_label,'request_id',NEW.id,'subject','Leave request '||lower(status_label),
  'decision_by',CASE WHEN NEW.status='Pending' THEN NULL WHEN NEW.decision_source='Automatic' THEN 'Automatic approval policy' ELSE decision_name END,
  'decision_at',CASE WHEN NEW.decided_at IS NOT NULL AND NEW.status<>'Pending' THEN to_char(NEW.decided_at AT TIME ZONE 'UTC','DD Mon YYYY HH24:MI')||' UTC' ELSE NULL END);
 IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
  event:='leave-lifecycle:'||NEW.id||':'||NEW.status;
  FOREACH person IN ARRAY members LOOP
   template_name:='leave_update';action_text:='Please sign in to view the request details.';
   path:=CASE WHEN person=NEW.employee_id THEN '/?section=Leave+management&view=My+requests' WHEN person=ANY(reviewers) THEN '/?section=Approvals&view=Leave+approvals' ELSE '/' END;
   message_text:=CASE WHEN person=NEW.employee_id THEN 'Your leave request has been ' ELSE employee_name||'''s leave request has been ' END||lower(status_label)||'.';
   IF NEW.status='Pending' AND person=NEW.employee_id THEN
    template_name:='leave_received';message_text:='Your leave request has been submitted and is waiting for approval.';
    action_text:='You will receive another email when your Manager or HR Manager records a decision.';
   ELSIF NEW.status='Pending' AND person=ANY(reviewers) THEN
    template_name:='leave_action';message_text:=employee_name||' has submitted a leave request for your review.';
    action_text:='Please review this request. Either the Manager or HR Manager may approve, reject or cancel it. The first decision is final.';
   ELSIF NEW.status='Pending' THEN CONTINUE;
   END IF;
   PERFORM portal_queue_templated_mail(person,event,'leave',template_name,ctx||jsonb_build_object('message',message_text,'action_text',action_text,'action_path',path));
  END LOOP;
 END IF;
 IF TG_OP='UPDATE' AND NEW.status='Pending' AND
  (NEW.approver_id,NEW.hr_approver_id) IS DISTINCT FROM (OLD.approver_id,OLD.hr_approver_id) THEN
  event:='leave-rerouted:'||NEW.id||':'||clock_timestamp();
  FOR person IN SELECT DISTINCT unnest(members||ARRAY[OLD.approver_id,OLD.hr_approver_id]) LOOP
   IF person IS NULL THEN CONTINUE;END IF;
   template_name:=CASE WHEN person=ANY(reviewers) THEN 'leave_action' ELSE 'leave_update' END;
   message_text:=CASE WHEN person=NEW.employee_id THEN 'The reviewers assigned to your leave request have changed.'
    ELSE 'The reviewers assigned to '||employee_name||'''s leave request have changed.' END;
   action_text:=CASE WHEN person=ANY(reviewers) THEN 'Please review this request. Either the Manager or HR Manager may approve, reject or cancel it. The first decision is final.'
    WHEN person=NEW.employee_id THEN 'Your leave request is waiting for approval.'
    ELSE 'This request is no longer assigned to you. No action is required.' END;
   path:=CASE WHEN person=NEW.employee_id THEN '/?section=Leave+management&view=My+requests' WHEN person=ANY(reviewers) THEN '/?section=Approvals&view=Leave+approvals' ELSE '/' END;
   PERFORM portal_queue_templated_mail(person,event,'leave',template_name,ctx||jsonb_build_object('message',message_text,'action_text',action_text,'action_path',path));
  END LOOP;
 END IF;
 RETURN NEW;
END $$;

-- Upgrade an explicitly saved copy of the former default body only.
UPDATE email_templates SET body=replace(body,
 'Your leave request has been created and is waiting for approval.',
 'Your leave request has been submitted and is waiting for approval.'),
 version=version+1,updated_at=now()
WHERE template_key='leave_received'
 AND body=E'Hello {{recipient_name}},\n\nYour leave request has been created and is waiting for approval.\n\n{{details}}\n\n{{action_text}}\n\nThank you,\nINFOCUS Consulting Services';

-- Migration: 022_wfh_only_additional_manager_mail.sql
DROP TRIGGER email_leave_clients ON leave_requests;
DROP FUNCTION portal_email_leave_clients();

-- Keep previous delivery history and retire leave copies that may still be sent.
UPDATE mail_outbox
SET status='Skipped', last_error='Additional managers receive work from home updates only.', updated_at=now()
WHERE template_key='leave_client_update' AND status IN ('Queued','Retry','Failed');

CREATE OR REPLACE FUNCTION portal_queue_client_mail(employee uuid,event text,category_name text,template_name text,context jsonb)
 RETURNS void LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE safe_context jsonb; request_employee uuid; internal_ids uuid[];
BEGIN
 IF template_name IS DISTINCT FROM 'wfh_client_update' OR category_name IS DISTINCT FROM 'other' THEN
  RAISE EXCEPTION 'Additional managers receive work from home updates only';
 END IF;
 SELECT r.employee_id,ARRAY(SELECT r.employee_id UNION SELECT a.approver_id FROM wfh_request_approvers a WHERE a.request_id=r.id
  UNION SELECT person FROM portal_wfh_reviewers(r.employee_id))
  INTO request_employee,internal_ids FROM wfh_requests r WHERE r.id::text=context->>'request_id';
 IF request_employee IS DISTINCT FROM employee THEN RETURN; END IF;

 safe_context:=jsonb_build_object('employee_name',context->>'employee_name','start_date',context->>'start_date',
  'end_date',context->>'end_date','days',context->>'days','status',context->>'status','request_id',context->>'request_id',
  'message',context->>'message','recipient_name','Client');
 INSERT INTO mail_outbox(client_contact_id,recipient_email,event_key,category,subject,body,template_key,template_context)
 SELECT contact.id,contact.email,event,category_name,'INFOCUS request update',
  COALESCE(safe_context->>'message','A request status has changed.'),template_name,safe_context
 FROM employee_client_contacts contact JOIN employees e ON e.id=contact.employee_id AND e.employment_status='Active'
 CROSS JOIN mailbox_settings m
 WHERE contact.employee_id=employee AND m.id=1 AND m.enabled AND m.other_enabled
 AND NOT EXISTS(SELECT 1 FROM employees person WHERE person.id=ANY(internal_ids)
  AND person.employment_status='Active' AND lower(btrim(person.email))=contact.email)
 ON CONFLICT(event_key,lower(recipient_email)) WHERE recipient_email IS NOT NULL DO NOTHING;
END $$;

-- Migration: 023_audit_retention.sql
CREATE TABLE audit_retention_policy (
 id integer PRIMARY KEY CHECK (id = 1),
 retention_days integer CHECK (retention_days BETWEEN 1 AND 36500),
 version integer NOT NULL DEFAULT 1 CHECK (version > 0)
);
-- Existing audit history is retained until an administrator chooses a retention period.
INSERT INTO audit_retention_policy (id, retention_days) VALUES (1, NULL);
CREATE INDEX audit_events_created_at_id_idx ON audit_events (created_at, id);

-- Migration: 024_audit_retention_switch.sql
ALTER TABLE audit_retention_policy
 ADD COLUMN last_retention_days integer CHECK (last_retention_days BETWEEN 1 AND 36500);

UPDATE audit_retention_policy SET last_retention_days = retention_days WHERE retention_days IS NOT NULL;

-- Migration: 025_azure_secret_reveal.sql
CREATE TABLE azure_secret_reveal_attempts (
 session_hash text PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
 state_hash text NOT NULL UNIQUE, tenant_id uuid NOT NULL, client_id uuid NOT NULL,
 verifier text NOT NULL, nonce text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
);

CREATE TABLE azure_secret_reveal_grants (
 session_hash text PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
 tenant_id uuid NOT NULL, client_id uuid NOT NULL, object_id uuid NOT NULL,
 proof_hash text NOT NULL, expires_at timestamptz NOT NULL
);
