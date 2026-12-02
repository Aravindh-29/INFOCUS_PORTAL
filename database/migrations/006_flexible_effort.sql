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
