ALTER TABLE project_assignments RENAME COLUMN allocation_percent TO legacy_allocation_percent;
ALTER TABLE project_assignments ALTER COLUMN legacy_allocation_percent DROP NOT NULL;
COMMENT ON COLUMN project_assignments.legacy_allocation_percent IS 'Historical value. No longer used by the portal.';

CREATE OR REPLACE FUNCTION portal_notify_staffing() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE project_name text;
BEGIN
 IF TG_TABLE_NAME='project_assignments' THEN
  IF TG_OP='UPDATE' AND (NEW.approver_id,NEW.starts_on,NEW.ends_on) IS NOT DISTINCT FROM (OLD.approver_id,OLD.starts_on,OLD.ends_on) THEN RETURN NEW; END IF;
  SELECT name INTO project_name FROM projects WHERE id=NEW.project_id;
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
  VALUES(NEW.employee_id,'assignment:'||NEW.id||':'||clock_timestamp()::text,'update','profile',NEW.employee_id,'Project assignment '||CASE WHEN TG_OP='INSERT' THEN 'added' ELSE 'updated' END,project_name||' · View your staffing details');
 ELSIF TG_TABLE_NAME='employee_hierarchy' THEN
  IF TG_OP='UPDATE' AND (NEW.manager_id,NEW.leave_approver_id,NEW.hr_partner_id) IS NOT DISTINCT FROM (OLD.manager_id,OLD.leave_approver_id,OLD.hr_partner_id) THEN RETURN NEW; END IF;
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
  VALUES(NEW.employee_id,'hierarchy:'||NEW.employee_id||':'||clock_timestamp()::text,'update','profile',NEW.employee_id,'Reporting relationships updated','View your manager, leave approver and HR partner in PSP.');
 ELSIF TG_TABLE_NAME='leave_entitlements' THEN
  IF TG_OP='UPDATE' AND NEW.entitled_units IS NOT DISTINCT FROM OLD.entitled_units THEN RETURN NEW; END IF;
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
  VALUES(NEW.employee_id,'entitlement:'||NEW.employee_id||':'||clock_timestamp()::text,'update','leave_balance',NEW.employee_id,'Leave allowance updated','Your leave entitlement for '||NEW.year||' has been updated.');
 END IF;
 RETURN NEW;
END $$;
