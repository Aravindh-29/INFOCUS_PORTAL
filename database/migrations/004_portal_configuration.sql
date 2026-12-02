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
