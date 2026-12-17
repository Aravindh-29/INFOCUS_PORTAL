ALTER TABLE audit_retention_policy
 ADD COLUMN last_retention_days integer CHECK (last_retention_days BETWEEN 1 AND 36500);

UPDATE audit_retention_policy SET last_retention_days = retention_days WHERE retention_days IS NOT NULL;
