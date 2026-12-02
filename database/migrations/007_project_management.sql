ALTER TABLE projects ALTER COLUMN company_id DROP NOT NULL;
ALTER TABLE projects ADD COLUMN location text NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN deleted_on date;
ALTER TABLE project_assignments ADD COLUMN removed_on date;
CREATE INDEX project_assignments_project_idx ON project_assignments(project_id);
