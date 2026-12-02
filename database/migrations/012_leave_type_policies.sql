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
