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

-- 014_password_change.sql
ALTER TABLE local_credentials ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;
