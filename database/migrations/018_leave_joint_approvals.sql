-- Keep assigned reviewers separate from the person who records the final decision.
-- Completed requests retain their original Manager; only pending requests are rerouted.
ALTER TABLE leave_requests
 ADD COLUMN hr_approver_id uuid REFERENCES employees(id),
 ADD COLUMN decided_by uuid REFERENCES employees(id),
 ADD CONSTRAINT leave_hr_not_self CHECK(hr_approver_id IS NULL OR hr_approver_id<>employee_id);
CREATE INDEX leave_requests_hr_approver_idx ON leave_requests(hr_approver_id,status);

UPDATE leave_requests r SET decided_by=COALESCE(
 (SELECT a.actor_id FROM audit_events a WHERE a.entity_type='leave' AND a.entity_id=r.id::text
  AND a.action='Leave'||r.status AND a.actor_id IS NOT NULL ORDER BY a.created_at DESC,a.id DESC LIMIT 1),
 CASE WHEN r.status='Cancelled' THEN r.employee_id ELSE r.approver_id END)
 WHERE r.status='Cancelled' OR (r.status IN ('Approved','Declined') AND r.decision_source='Manual');
-- A cancellation is an employee action even if the original approval was automatic.
UPDATE leave_requests r SET decision_source='Manual',decided_at=COALESCE(
 (SELECT a.created_at FROM audit_events a WHERE a.entity_type='leave' AND a.entity_id=r.id::text
  AND a.action='LeaveCancelled' ORDER BY a.created_at DESC,a.id DESC LIMIT 1),r.decided_at)
 WHERE r.status='Cancelled';

CREATE FUNCTION portal_leave_reviewers(employee uuid,manager uuid,hr_manager uuid)
 RETURNS TABLE(person uuid) LANGUAGE sql STABLE SET search_path FROM CURRENT AS $$
 SELECT e.id FROM employees e WHERE e.id<>employee AND e.employment_status='Active'
 AND ((e.id=manager AND e.roles && ARRAY['Approver','HR','Admin']::text[])
 OR (e.id=hr_manager AND 'HR'=ANY(e.roles)))
$$;

CREATE FUNCTION portal_leave_recipients(employee uuid,manager uuid,hr_manager uuid)
 RETURNS TABLE(person uuid) LANGUAGE sql STABLE SET search_path FROM CURRENT AS $$
 SELECT employee UNION SELECT person FROM portal_leave_reviewers(employee,manager,hr_manager)
 UNION SELECT reviewers.person FROM employee_hierarchy h
 CROSS JOIN LATERAL portal_leave_reviewers(employee,h.manager_id,h.hr_partner_id) reviewers
 WHERE h.employee_id=employee
$$;

CREATE OR REPLACE FUNCTION portal_notify_leave() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE employee_name text; type_name text; reviewers uuid[]; person uuid; event text; detail text;
BEGIN
 SELECT display_name INTO employee_name FROM employees WHERE id=NEW.employee_id;
 SELECT name INTO type_name FROM leave_types WHERE id=NEW.leave_type_id;
 SELECT ARRAY(SELECT r.person FROM portal_leave_reviewers(NEW.employee_id,NEW.approver_id,NEW.hr_approver_id) r) INTO reviewers;
 detail:=employee_name||' · '||type_name||' · '||to_char(NEW.starts_on,'DD Mon YYYY')||' – '||to_char(NEW.ends_on,'DD Mon YYYY');
 -- Retire action notices for a closed request or a reviewer removed from the assignment.
 UPDATE notifications SET read_at=COALESCE(read_at,now())
 WHERE target_type='leave' AND target_id=NEW.id AND kind='approval' AND read_at IS NULL
 AND (NEW.status<>'Pending' OR NOT(recipient_id=ANY(reviewers)));
 IF NEW.status='Pending' AND (TG_OP='INSERT' OR
  (NEW.approver_id,NEW.hr_approver_id) IS DISTINCT FROM (OLD.approver_id,OLD.hr_approver_id)) THEN
  event:='leave-request:'||NEW.id||CASE WHEN TG_OP='UPDATE' THEN ':'||clock_timestamp()::text ELSE '' END;
  FOREACH person IN ARRAY reviewers LOOP
   IF TG_OP='UPDATE' AND person=ANY(array_remove(ARRAY[OLD.approver_id,OLD.hr_approver_id],NULL)) THEN CONTINUE;END IF;
   INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
   VALUES(person,event,'approval','leave',NEW.id,'Leave approval requested',detail) ON CONFLICT DO NOTHING;
  END LOOP;
 END IF;
 IF (TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status) AND NEW.status IN ('Approved','Declined','Cancelled') THEN
  FOR person IN SELECT r.person FROM portal_leave_recipients(NEW.employee_id,NEW.approver_id,NEW.hr_approver_id) r
   JOIN employees e ON e.id=r.person AND e.employment_status='Active' LOOP
   INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
   VALUES(person,'leave-decision:'||NEW.id||':'||NEW.status,'update','leave',NEW.id,'Leave request '||lower(NEW.status),
    detail||CASE WHEN NEW.decision_source='Automatic' THEN ' · Automatic decision' ELSE '' END) ON CONFLICT DO NOTHING;
  END LOOP;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION portal_email_leave() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE ctx jsonb; person uuid; members uuid[]; reviewers uuid[]; event text; template_name text;
 action_text text; path text; employee_name text; type_name text; decision_name text; status_label text; message_text text;
BEGIN
 SELECT display_name INTO employee_name FROM employees WHERE id=NEW.employee_id;
 SELECT name INTO type_name FROM leave_types WHERE id=NEW.leave_type_id;
 SELECT display_name INTO decision_name FROM employees WHERE id=NEW.decided_by;
 SELECT ARRAY(SELECT r.person FROM portal_leave_reviewers(NEW.employee_id,NEW.approver_id,NEW.hr_approver_id) r) INTO reviewers;
 SELECT ARRAY(SELECT r.person FROM portal_leave_recipients(NEW.employee_id,NEW.approver_id,NEW.hr_approver_id) r) INTO members;
 -- Do not deliver an approval prompt once the request is closed or assigned elsewhere.
 UPDATE mail_outbox SET status='Skipped',last_error='The leave request is closed or is no longer assigned to this reviewer.',updated_at=now()
 WHERE template_key='leave_action' AND template_context->>'request_id'=NEW.id::text
 AND status IN ('Queued','Retry','Failed') AND (NEW.status<>'Pending' OR NOT(recipient_id=ANY(reviewers)));
 status_label:=CASE WHEN NEW.status='Declined' THEN 'Rejected' ELSE NEW.status END;
 ctx:=jsonb_build_object('employee_name',employee_name,'leave_type',type_name,'start_date',NEW.starts_on::text,'end_date',NEW.ends_on::text,
  'days',portal_mail_quantity(NEW.requested_units/2.0),'status',status_label,'request_id',NEW.id,'subject','Leave request '||lower(status_label),
  'decision_by',CASE WHEN NEW.status='Pending' THEN NULL WHEN NEW.decision_source='Automatic' THEN 'Automatic approval policy' ELSE decision_name END,
  'decision_at',CASE WHEN NEW.decided_at IS NOT NULL AND NEW.status<>'Pending' THEN to_char(NEW.decided_at AT TIME ZONE 'UTC','DD Mon YYYY HH24:MI')||' UTC' ELSE NULL END);
 IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
  event:='leave-lifecycle:'||NEW.id||':'||NEW.status;
  FOREACH person IN ARRAY members LOOP
   template_name:='leave_update';action_text:='Please sign in to view the request details.';
   path:=CASE WHEN person=NEW.employee_id THEN '/?section=Leave+management&view=My+requests' WHEN person=ANY(reviewers) THEN '/?section=Approvals&view=Leave+approvals' ELSE '/' END;
   message_text:=CASE WHEN person=NEW.employee_id THEN 'Your leave request has been ' ELSE employee_name||'''s leave request has been ' END||lower(status_label)||'.';
   IF NEW.status='Pending' AND person=NEW.employee_id THEN
    template_name:='leave_received';message_text:='Your leave request has been created and is waiting for approval.';
    action_text:='You will receive another email when your Manager or HR Manager records a decision.';
   ELSIF NEW.status='Pending' AND person=ANY(reviewers) THEN
    template_name:='leave_action';message_text:=employee_name||' has submitted a leave request for your review.';
    action_text:='Please review this request. Either the Manager or HR Manager may approve, reject or cancel it. The first decision is final.';
   ELSIF NEW.status='Pending' THEN CONTINUE;
   END IF;
   PERFORM portal_queue_templated_mail(person,event,'leave',template_name,ctx||jsonb_build_object('message',message_text,'action_text',action_text,'action_path',path));
  END LOOP;
 END IF;
 IF TG_OP='UPDATE' AND NEW.status='Pending' AND
  (NEW.approver_id,NEW.hr_approver_id) IS DISTINCT FROM (OLD.approver_id,OLD.hr_approver_id) THEN
  event:='leave-rerouted:'||NEW.id||':'||clock_timestamp();
  FOR person IN SELECT DISTINCT unnest(members||ARRAY[OLD.approver_id,OLD.hr_approver_id]) LOOP
   IF person IS NULL THEN CONTINUE;END IF;
   template_name:=CASE WHEN person=ANY(reviewers) THEN 'leave_action' ELSE 'leave_update' END;
   message_text:=CASE WHEN person=NEW.employee_id THEN 'The reviewers assigned to your leave request have changed.'
    ELSE 'The reviewers assigned to '||employee_name||'''s leave request have changed.' END;
   action_text:=CASE WHEN person=ANY(reviewers) THEN 'Please review this request. Either the Manager or HR Manager may approve, reject or cancel it. The first decision is final.'
    WHEN person=NEW.employee_id THEN 'Your leave request is waiting for approval.'
    ELSE 'This request is no longer assigned to you. No action is required.' END;
   path:=CASE WHEN person=NEW.employee_id THEN '/?section=Leave+management&view=My+requests' WHEN person=ANY(reviewers) THEN '/?section=Approvals&view=Leave+approvals' ELSE '/' END;
   PERFORM portal_queue_templated_mail(person,event,'leave',template_name,ctx||jsonb_build_object('message',message_text,'action_text',action_text,'action_path',path));
  END LOOP;
 END IF;
 RETURN NEW;
END $$;

-- Existing pending requests gain both eligible reviewers. Completed decisions are unchanged.
UPDATE leave_requests r SET approver_id=h.manager_id,hr_approver_id=h.hr_partner_id
FROM employee_hierarchy h JOIN employees m ON m.id=h.manager_id JOIN employees hr ON hr.id=h.hr_partner_id
WHERE r.employee_id=h.employee_id AND r.status='Pending' AND m.id<>h.employee_id AND hr.id<>h.employee_id
 AND m.employment_status='Active' AND m.roles && ARRAY['Approver','HR','Admin']::text[]
 AND hr.employment_status='Active' AND 'HR'=ANY(hr.roles)
 AND (r.approver_id,r.hr_approver_id) IS DISTINCT FROM (h.manager_id,h.hr_partner_id);

-- Older trigger versions left closed or reassigned approval prompts unread/queued.
UPDATE notifications n SET read_at=COALESCE(n.read_at,now()) FROM leave_requests r
WHERE n.target_type='leave' AND n.target_id=r.id AND n.kind='approval' AND n.read_at IS NULL
 AND (r.status<>'Pending' OR NOT EXISTS (
  SELECT 1 FROM portal_leave_reviewers(r.employee_id,r.approver_id,r.hr_approver_id) reviewer WHERE reviewer.person=n.recipient_id));
UPDATE mail_outbox q SET status='Skipped',last_error='The leave request is closed or is no longer assigned to this reviewer.',updated_at=now()
FROM leave_requests r WHERE q.template_key='leave_action' AND q.template_context->>'request_id'=r.id::text
 AND q.status IN ('Queued','Retry','Failed') AND (r.status<>'Pending' OR NOT EXISTS (
  SELECT 1 FROM portal_leave_reviewers(r.employee_id,r.approver_id,r.hr_approver_id) reviewer WHERE reviewer.person=q.recipient_id));
