CREATE TABLE notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 recipient_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 event_key text NOT NULL,
 kind text NOT NULL,
 target_type text NOT NULL CHECK(target_type IN ('leave','time_approval','timesheet','profile','leave_balance')),
 target_id uuid NOT NULL,
 context_id uuid,
 title text NOT NULL,
 message text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 read_at timestamptz,
 UNIQUE(recipient_id,event_key)
);
CREATE INDEX notifications_unread ON notifications(recipient_id,created_at DESC,id) WHERE read_at IS NULL;

CREATE FUNCTION portal_notify_leave() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE employee_name text; type_name text;
BEGIN
 SELECT display_name INTO employee_name FROM employees WHERE id=NEW.employee_id;
 SELECT name INTO type_name FROM leave_types WHERE id=NEW.leave_type_id;
 IF TG_OP='INSERT' OR (NEW.status='Pending' AND NEW.approver_id IS DISTINCT FROM OLD.approver_id) THEN
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
  VALUES(NEW.approver_id,'leave-request:'||NEW.id||CASE WHEN TG_OP='UPDATE' THEN ':'||clock_timestamp()::text ELSE '' END,'approval','leave',NEW.id,'Leave approval requested',employee_name||' · '||type_name||' · '||NEW.starts_on||' – '||NEW.ends_on) ON CONFLICT DO NOTHING;
 END IF;
 IF TG_OP='UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
  IF NEW.status IN ('Approved','Declined') THEN
   INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
   VALUES(NEW.employee_id,'leave-decision:'||NEW.id||':'||NEW.status,'update','leave',NEW.id,'Leave request '||lower(NEW.status),type_name||' · '||NEW.starts_on||' – '||NEW.ends_on||CASE WHEN NEW.decision_source='Automatic' THEN ' · Automatic decision' ELSE '' END) ON CONFLICT DO NOTHING;
  ELSIF NEW.status='Cancelled' THEN
   INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
   VALUES(NEW.approver_id,'leave-cancelled:'||NEW.id,'update','leave',NEW.id,'Leave request cancelled',employee_name||' · '||NEW.starts_on||' – '||NEW.ends_on) ON CONFLICT DO NOTHING;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER notify_leave AFTER INSERT OR UPDATE ON leave_requests FOR EACH ROW EXECUTE FUNCTION portal_notify_leave();

CREATE FUNCTION portal_notify_time() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE employee_id uuid; employee_name text; week date; project_name text;
BEGIN
 SELECT t.employee_id,e.display_name,t.week_start INTO employee_id,employee_name,week FROM timesheets t JOIN employees e ON e.id=t.employee_id WHERE t.id=NEW.timesheet_id;
 SELECT p.name INTO project_name FROM project_assignments a JOIN projects p ON p.id=a.project_id WHERE a.id=NEW.assignment_id;
 project_name:=COALESCE(project_name,'Internal activities');
 IF TG_OP='INSERT' OR (NEW.status='Pending' AND NEW.approver_id IS DISTINCT FROM OLD.approver_id) THEN
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,context_id,title,message)
  VALUES(NEW.approver_id,'time-request:'||NEW.id||CASE WHEN TG_OP='UPDATE' THEN ':'||clock_timestamp()::text ELSE '' END,'approval','time_approval',NEW.id,NEW.timesheet_id,'Timesheet approval requested',employee_name||' · '||project_name||' · Week of '||week) ON CONFLICT DO NOTHING;
 END IF;
 IF TG_OP='UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('Approved','Returned') THEN
  INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,context_id,title,message)
  VALUES(employee_id,'time-decision:'||NEW.id||':'||NEW.status,'update','timesheet',NEW.timesheet_id,NEW.timesheet_id,'Project hours '||lower(NEW.status),project_name||' · Week of '||week||CASE WHEN NEW.decision_source='Automatic' THEN ' · Automatic decision' ELSE '' END) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER notify_time AFTER INSERT OR UPDATE ON timesheet_approvals FOR EACH ROW EXECUTE FUNCTION portal_notify_time();

CREATE FUNCTION portal_notify_staffing() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE project_name text;
BEGIN
 IF TG_TABLE_NAME='project_assignments' THEN
  IF TG_OP='UPDATE' AND (NEW.approver_id,NEW.starts_on,NEW.ends_on,NEW.allocation_percent) IS NOT DISTINCT FROM (OLD.approver_id,OLD.starts_on,OLD.ends_on,OLD.allocation_percent) THEN RETURN NEW; END IF;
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
CREATE TRIGGER notify_assignment AFTER INSERT OR UPDATE ON project_assignments FOR EACH ROW EXECUTE FUNCTION portal_notify_staffing();
CREATE TRIGGER notify_hierarchy AFTER INSERT OR UPDATE ON employee_hierarchy FOR EACH ROW EXECUTE FUNCTION portal_notify_staffing();
CREATE TRIGGER notify_entitlement AFTER INSERT OR UPDATE ON leave_entitlements FOR EACH ROW EXECUTE FUNCTION portal_notify_staffing();

-- Existing pending requests must be visible when notifications are enabled.
INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message,created_at)
 SELECT r.approver_id,'leave-request:'||r.id,'approval','leave',r.id,'Leave approval requested',e.display_name||' · '||l.name||' · '||r.starts_on||' – '||r.ends_on,r.created_at
 FROM leave_requests r JOIN employees e ON e.id=r.employee_id JOIN leave_types l ON l.id=r.leave_type_id WHERE r.status='Pending' ON CONFLICT DO NOTHING;
INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,context_id,title,message,created_at)
 SELECT a.approver_id,'time-request:'||a.id,'approval','time_approval',a.id,t.id,'Timesheet approval requested',e.display_name||' · '||COALESCE(p.name,'Internal activities')||' · Week of '||t.week_start,COALESCE(t.submitted_at,t.created_at)
 FROM timesheet_approvals a JOIN timesheets t ON t.id=a.timesheet_id JOIN employees e ON e.id=t.employee_id LEFT JOIN project_assignments pa ON pa.id=a.assignment_id LEFT JOIN projects p ON p.id=pa.project_id WHERE a.status='Pending' AND t.status='Submitted' ON CONFLICT DO NOTHING;
