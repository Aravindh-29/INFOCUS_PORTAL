CREATE TABLE mailbox_settings (
 id integer PRIMARY KEY CHECK(id=1), enabled boolean NOT NULL DEFAULT false,
 sender text NOT NULL DEFAULT '', leave_enabled boolean NOT NULL DEFAULT true,
 staffing_enabled boolean NOT NULL DEFAULT true, other_enabled boolean NOT NULL DEFAULT true,
 reminder_enabled boolean NOT NULL DEFAULT true, reminder_days integer NOT NULL DEFAULT 3 CHECK(reminder_days BETWEEN 1 AND 30),
 enabled_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(), worker_at timestamptz
);
INSERT INTO mailbox_settings(id) VALUES(1);
CREATE TABLE mail_outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), recipient_id uuid REFERENCES employees(id) ON DELETE SET NULL,
 event_key text NOT NULL, category text NOT NULL, subject text NOT NULL, body text NOT NULL,
 status text NOT NULL DEFAULT 'Queued' CHECK(status IN ('Queued','Sending','Accepted','Retry','Failed','Unknown','Skipped')),
 attempts integer NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 accepted_at timestamptz, last_error text NOT NULL DEFAULT '', UNIQUE(recipient_id,event_key)
);
CREATE INDEX mail_outbox_due ON mail_outbox(next_attempt_at) WHERE status IN ('Queued','Retry');
CREATE FUNCTION portal_queue_mail(recipient uuid,event text,category_name text,subject_text text,body_text text)
 RETURNS void LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
 INSERT INTO mail_outbox(recipient_id,event_key,category,subject,body)
 SELECT recipient,event,category_name,subject_text,body_text FROM mailbox_settings m
 JOIN employees e ON e.id=recipient AND e.employment_status='Active'
 WHERE m.id=1 AND m.enabled AND CASE category_name WHEN 'leave' THEN m.leave_enabled WHEN 'staffing' THEN m.staffing_enabled WHEN 'reminder' THEN m.reminder_enabled ELSE m.other_enabled END
 ON CONFLICT(recipient_id,event_key) DO NOTHING;
END $$;
CREATE FUNCTION portal_email_notification() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
 PERFORM portal_queue_mail(NEW.recipient_id,'notification:'||NEW.id,
 CASE WHEN NEW.target_type='leave' THEN 'leave' WHEN NEW.target_type='profile' THEN 'staffing' ELSE 'other' END,NEW.title,NEW.message);
 RETURN NEW;
END $$;
CREATE TRIGGER email_notification AFTER INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION portal_email_notification();
CREATE FUNCTION portal_email_leave() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE detail text; title text; person uuid; event text;
BEGIN
 SELECT e.display_name||' · '||l.name||' · '||NEW.starts_on||' – '||NEW.ends_on||' · '||(NEW.requested_units/2.0)||' days' INTO detail FROM employees e JOIN leave_types l ON l.id=NEW.leave_type_id WHERE e.id=NEW.employee_id;
 IF TG_OP='INSERT' THEN
  PERFORM portal_queue_mail(NEW.employee_id,'leave-receipt:'||NEW.id,'leave','Leave request received',detail||' · Status: '||NEW.status);
 END IF;
 IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
  title:='Leave request '||lower(NEW.status);event:='leave-watch:'||NEW.id||':'||NEW.status;
  IF NEW.status='Cancelled' THEN
   PERFORM portal_queue_mail(NEW.employee_id,'leave-self-cancel:'||NEW.id,'leave',title,detail);
  END IF;
  -- Approver already receives the existing request/cancellation notification.
  IF NEW.status IN ('Approved','Declined') THEN
   PERFORM portal_queue_mail(NEW.approver_id,event,'leave',title,detail||' · '||NEW.decision_source);
  END IF;
  SELECT hr_partner_id INTO person FROM employee_hierarchy WHERE employee_id=NEW.employee_id;
  IF person IS NOT NULL AND person<>NEW.employee_id AND person<>NEW.approver_id THEN
   PERFORM portal_queue_mail(person,event,'leave',title,detail);
  END IF;
 END IF;
 IF TG_OP='UPDATE' AND NEW.status='Pending' AND NEW.approver_id IS DISTINCT FROM OLD.approver_id THEN
  PERFORM portal_queue_mail(NEW.employee_id,'leave-rerouted:'||NEW.id||':'||clock_timestamp(),'leave','Leave approver updated',detail||' · Your request has been routed to your assigned approver.');
  PERFORM portal_queue_mail(OLD.approver_id,'leave-unassigned:'||NEW.id||':'||clock_timestamp(),'leave','Leave request reassigned',detail||' · No approval action is required from you.');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER email_leave AFTER INSERT OR UPDATE ON leave_requests FOR EACH ROW EXECUTE FUNCTION portal_email_leave();
CREATE FUNCTION portal_email_assignment_removed() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE title text;
BEGIN
 SELECT name INTO title FROM projects WHERE id=OLD.project_id;
 PERFORM portal_queue_mail(OLD.employee_id,'assignment-removed:'||OLD.id||':'||clock_timestamp(),'staffing','Project assignment removed',COALESCE(title,'Project')||' · Check your staffing details.');
 RETURN OLD;
END $$;
CREATE TRIGGER email_assignment_removed BEFORE DELETE ON project_assignments FOR EACH ROW EXECUTE FUNCTION portal_email_assignment_removed();
CREATE FUNCTION portal_email_employee() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
 IF NEW.employment_status='Active' AND OLD.employment_status IS DISTINCT FROM NEW.employment_status THEN
  PERFORM portal_queue_mail(NEW.id,'activated:'||NEW.id||':'||clock_timestamp(),'other','Your INFOCUS account is active','Your administrator has activated your account. Sign in to review your profile.');
 ELSIF NEW.roles IS DISTINCT FROM OLD.roles THEN
  PERFORM portal_queue_mail(NEW.id,'roles:'||NEW.id||':'||clock_timestamp(),'other','Your INFOCUS access roles changed','Sign in to review your current access roles.');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER email_employee AFTER UPDATE ON employees FOR EACH ROW EXECUTE FUNCTION portal_email_employee();
CREATE FUNCTION portal_email_allowance() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE person uuid;
BEGIN
 IF (NEW.default_days,NEW.active) IS DISTINCT FROM (OLD.default_days,OLD.active) THEN
  FOR person IN SELECT id FROM employees WHERE employment_status='Active' LOOP
   PERFORM portal_queue_mail(person,'allowance:'||NEW.id||':'||clock_timestamp(),'other','Leave policy updated',NEW.name||' · Allowance: '||NEW.default_days||' days · Active: '||NEW.active);
  END LOOP;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER email_allowance AFTER UPDATE ON leave_types FOR EACH ROW EXECUTE FUNCTION portal_email_allowance();

CREATE FUNCTION portal_email_assignment_change() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE project_name text;
BEGIN
 IF NEW.removed_on IS DISTINCT FROM OLD.removed_on AND NEW.removed_on IS NOT NULL THEN
  SELECT name INTO project_name FROM projects WHERE id=NEW.project_id;
  PERFORM portal_queue_mail(NEW.employee_id,'assignment-removed:'||NEW.id||':'||clock_timestamp(),'staffing','Project assignment removed',project_name||' · Effective '||NEW.removed_on);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER email_assignment_change AFTER UPDATE ON project_assignments FOR EACH ROW EXECUTE FUNCTION portal_email_assignment_change();
CREATE FUNCTION portal_email_project() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE person uuid;
BEGIN
 IF (NEW.active,NEW.deleted_on,NEW.name) IS DISTINCT FROM (OLD.active,OLD.deleted_on,OLD.name) THEN
  FOR person IN SELECT DISTINCT employee_id FROM project_assignments WHERE project_id=NEW.id AND removed_on IS NULL LOOP
   PERFORM portal_queue_mail(person,'project-change:'||NEW.id||':'||clock_timestamp(),'staffing','Your project details changed',NEW.name||' · Check your current project status in PSP.');
  END LOOP;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER email_project AFTER UPDATE ON projects FOR EACH ROW EXECUTE FUNCTION portal_email_project();

CREATE VIEW mailbox_missing_effort AS WITH settings AS (
 SELECT m.*,p.daily_minutes,p.working_days,p.timezone,(now() AT TIME ZONE p.timezone)::date AS today
 FROM mailbox_settings m CROSS JOIN work_policies p WHERE m.id=1 AND p.id=1 AND m.enabled AND m.reminder_enabled
 ), missing AS (
 SELECT e.id,s.today,count(*)::int AS days,min(d.day)::date AS oldest
 FROM settings s JOIN employees e ON e.employment_status='Active'
 CROSS JOIN LATERAL generate_series(greatest(s.today-30,COALESCE(e.joined_on,(e.created_at AT TIME ZONE s.timezone)::date),(s.enabled_at AT TIME ZONE s.timezone)::date)::timestamp,(s.today-1)::timestamp,interval '1 day') d(day)
 WHERE extract(dow FROM d.day)::smallint=ANY(s.working_days) AND NOT EXISTS(SELECT 1 FROM holidays h WHERE h.day=d.day::date)
 AND COALESCE((SELECT sum(te.minutes) FROM time_entries te JOIN timesheets t ON t.id=te.timesheet_id WHERE t.employee_id=e.id AND te.work_date=d.day::date),0)
 < s.daily_minutes * (1-COALESCE((SELECT max(CASE WHEN r.half_day THEN 0.5 ELSE 1 END) FROM leave_requests r WHERE r.employee_id=e.id AND r.status='Approved' AND d.day::date BETWEEN r.starts_on AND r.ends_on),0))
 GROUP BY e.id,s.today,s.reminder_days HAVING count(*)>s.reminder_days
 ) SELECT * FROM missing;
