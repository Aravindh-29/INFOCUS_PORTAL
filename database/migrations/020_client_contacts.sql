-- Client contacts receive information only. They are never application users or approvers.
CREATE TABLE employee_client_contacts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
 email text NOT NULL CHECK(email=lower(btrim(email)) AND length(email)<=254 AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(employee_id,email)
);
ALTER TABLE mail_outbox ADD COLUMN client_contact_id uuid REFERENCES employee_client_contacts(id) ON DELETE SET NULL;
ALTER TABLE mail_outbox ADD COLUMN recipient_email text;
ALTER TABLE mail_outbox ADD CONSTRAINT mail_outbox_client_recipient CHECK(
 recipient_email IS NULL OR (recipient_id IS NULL AND recipient_email=lower(btrim(recipient_email))
 AND length(recipient_email)<=254 AND recipient_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 AND template_key IN ('leave_client_update','wfh_client_update'))
);
CREATE UNIQUE INDEX mail_outbox_client_event ON mail_outbox(event_key,lower(recipient_email)) WHERE recipient_email IS NOT NULL;

CREATE FUNCTION portal_wfh_reviewers(employee uuid) RETURNS TABLE(person uuid,reviewer_position smallint)
 LANGUAGE sql STABLE SET search_path FROM CURRENT AS $$
 SELECT reviewer.person,row_number() OVER(ORDER BY CASE WHEN reviewer.person=h.manager_id THEN 1 ELSE 2 END)::smallint
 FROM employee_hierarchy h CROSS JOIN LATERAL portal_leave_reviewers(employee,h.manager_id,h.hr_partner_id) reviewer
 WHERE h.employee_id=employee
$$;

CREATE FUNCTION portal_queue_client_mail(employee uuid,event text,category_name text,template_name text,context jsonb)
 RETURNS void LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE safe_context jsonb; request_employee uuid; internal_ids uuid[];
BEGIN
 -- Resolve the request server-side and accept only the two informational message types.
 IF template_name='leave_client_update' AND category_name='leave' THEN
  SELECT r.employee_id,ARRAY(SELECT person FROM portal_leave_recipients(r.employee_id,r.approver_id,r.hr_approver_id))
   INTO request_employee,internal_ids FROM leave_requests r WHERE r.id::text=context->>'request_id';
 ELSIF template_name='wfh_client_update' AND category_name='other' THEN
  SELECT r.employee_id,ARRAY(SELECT r.employee_id UNION SELECT a.approver_id FROM wfh_request_approvers a WHERE a.request_id=r.id
   UNION SELECT person FROM portal_wfh_reviewers(r.employee_id))
   INTO request_employee,internal_ids FROM wfh_requests r WHERE r.id::text=context->>'request_id';
 ELSE RAISE EXCEPTION 'Unsupported client notification type'; END IF;
 IF request_employee IS DISTINCT FROM employee THEN RETURN;END IF;
 -- Explicit allowlist: private leave type, reason, comments and decision identity never leave the portal.
 safe_context:=jsonb_build_object('employee_name',context->>'employee_name','start_date',context->>'start_date',
  'end_date',context->>'end_date','days',context->>'days','status',context->>'status','request_id',context->>'request_id',
  'message',context->>'message','recipient_name','Client',
  'action_text','This email is for your information only. The employee''s Manager or HR Manager will handle approvals in INFOCUS. No action is required from you.');
 INSERT INTO mail_outbox(client_contact_id,recipient_email,event_key,category,subject,body,template_key,template_context)
 SELECT contact.id,contact.email,event,category_name,'INFOCUS request update',COALESCE(safe_context->>'message','A request status has changed.'),template_name,safe_context
 FROM employee_client_contacts contact JOIN employees e ON e.id=contact.employee_id AND e.employment_status='Active'
 CROSS JOIN mailbox_settings m
 WHERE contact.employee_id=employee AND m.id=1 AND m.enabled
 AND CASE category_name WHEN 'leave' THEN m.leave_enabled ELSE m.other_enabled END
 AND NOT EXISTS(SELECT 1 FROM employees person WHERE person.id=ANY(internal_ids) AND person.employment_status='Active' AND lower(btrim(person.email))=contact.email)
 ON CONFLICT(event_key,lower(recipient_email)) WHERE recipient_email IS NOT NULL DO NOTHING;
END $$;

CREATE FUNCTION portal_email_leave_clients() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE employee_name text; label text;
BEGIN
 IF TG_OP='UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW;END IF;
 SELECT display_name INTO employee_name FROM employees WHERE id=NEW.employee_id;
 label:=CASE WHEN NEW.status='Declined' THEN 'Rejected' ELSE NEW.status END;
 PERFORM portal_queue_client_mail(NEW.employee_id,'leave-client:'||NEW.id||':'||NEW.status,'leave','leave_client_update',
  jsonb_build_object('employee_name',employee_name,'start_date',NEW.starts_on::text,'end_date',NEW.ends_on::text,
   'days',portal_mail_quantity(NEW.requested_units/2.0),'status',label,'request_id',NEW.id,
   'message',CASE WHEN NEW.status='Pending' THEN employee_name||' has submitted a leave request. It is waiting for approval.'
    ELSE employee_name||'''s leave request has been '||lower(label)||'.' END));
 RETURN NEW;
END $$;
CREATE TRIGGER email_leave_clients AFTER INSERT OR UPDATE ON leave_requests FOR EACH ROW EXECUTE FUNCTION portal_email_leave_clients();

-- Replace the former WFH-only reviewer list with the established Manager / HR hierarchy.
-- Completed requests retain their original reviewer snapshots and decision history.
DELETE FROM wfh_approvers;
INSERT INTO wfh_approvers(employee_id,approver_id,position)
 SELECT h.employee_id,r.person,r.reviewer_position FROM employee_hierarchy h CROSS JOIN LATERAL portal_wfh_reviewers(h.employee_id) r;
DELETE FROM wfh_request_approvers a USING wfh_requests r WHERE a.request_id=r.id AND r.status='Pending';
INSERT INTO wfh_request_approvers(request_id,approver_id,position)
 SELECT r.id,p.person,p.reviewer_position FROM wfh_requests r CROSS JOIN LATERAL portal_wfh_reviewers(r.employee_id) p WHERE r.status='Pending';
UPDATE notifications n SET read_at=now() FROM wfh_requests r
 WHERE n.target_type='wfh' AND n.target_id=r.id AND r.status='Pending' AND n.kind='approval' AND n.read_at IS NULL;
UPDATE mail_outbox m SET status='Skipped',last_error='WFH approval now uses the employee Manager and HR Manager.',updated_at=now()
 WHERE m.template_key='wfh_action' AND m.status IN ('Queued','Retry','Failed')
 AND EXISTS(SELECT 1 FROM wfh_requests r WHERE r.id::text=m.template_context->>'request_id' AND r.status='Pending');
INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
 SELECT a.approver_id,'wfh:'||r.id||':manager-hr-hierarchy','approval','wfh',r.id,'Work-from-home approval requested',
 e.display_name||' has a pending work from home request. Either the Manager or HR Manager may approve or reject it. The first decision is final.'
 FROM wfh_requests r JOIN wfh_request_approvers a ON a.request_id=r.id JOIN employees e ON e.id=r.employee_id WHERE r.status='Pending'
 ON CONFLICT(recipient_id,event_key) DO NOTHING;
SELECT portal_queue_templated_mail(a.approver_id,'wfh:'||r.id||':manager-hr-hierarchy','other','wfh_action',
 jsonb_build_object('employee_name',e.display_name,'start_date',r.starts_on::text,'end_date',r.ends_on::text,
  'days',cardinality(r.working_dates),'status',r.status,'request_id',r.id,
  'message',e.display_name||' has a pending work from home request for your review.',
  'action_text','Please sign in to approve or reject this request. Either the Manager or HR Manager may decide it. The first decision is final.',
  'action_path','/?section=Approvals&view=WFH+approvals'))
 FROM wfh_requests r JOIN wfh_request_approvers a ON a.request_id=r.id JOIN employees e ON e.id=r.employee_id WHERE r.status='Pending';
-- Pending requests without an eligible internal hierarchy remain pending, with no unauthorized reviewer.
