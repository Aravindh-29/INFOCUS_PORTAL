CREATE INDEX time_entries_assignment_date_idx ON time_entries(assignment_id,work_date)
 WHERE assignment_id IS NOT NULL;
