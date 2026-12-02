ALTER TABLE time_entries DROP CONSTRAINT time_entries_source_check;
ALTER TABLE time_entries ADD CONSTRAINT time_entries_source_check CHECK (
 (assignment_id IS NOT NULL AND activity_code IS NULL) OR
 (assignment_id IS NULL AND activity_code IS NOT NULL AND activity_code IN ('training','meetings','planning','reporting','others'))
);
