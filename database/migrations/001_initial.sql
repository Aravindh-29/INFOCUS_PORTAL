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
