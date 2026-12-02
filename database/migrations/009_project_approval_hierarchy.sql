ALTER TABLE projects ADD COLUMN time_approver_id uuid REFERENCES employees(id);
