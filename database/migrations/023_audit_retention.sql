CREATE TABLE audit_retention_policy (
 id integer PRIMARY KEY CHECK (id = 1),
 retention_days integer CHECK (retention_days BETWEEN 1 AND 36500),
 version integer NOT NULL DEFAULT 1 CHECK (version > 0)
);
-- Existing audit history is retained until an administrator chooses a retention period.
INSERT INTO audit_retention_policy (id, retention_days) VALUES (1, NULL);
CREATE INDEX audit_events_created_at_id_idx ON audit_events (created_at, id);
