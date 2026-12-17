DROP TRIGGER email_leave_clients ON leave_requests;
DROP FUNCTION portal_email_leave_clients();

-- Keep previous delivery history and retire leave copies that may still be sent.
UPDATE mail_outbox
SET status='Skipped', last_error='Additional managers receive work from home updates only.', updated_at=now()
WHERE template_key='leave_client_update' AND status IN ('Queued','Retry','Failed');

CREATE OR REPLACE FUNCTION portal_queue_client_mail(employee uuid,event text,category_name text,template_name text,context jsonb)
 RETURNS void LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE safe_context jsonb; request_employee uuid; internal_ids uuid[];
BEGIN
 IF template_name IS DISTINCT FROM 'wfh_client_update' OR category_name IS DISTINCT FROM 'other' THEN
  RAISE EXCEPTION 'Additional managers receive work from home updates only';
 END IF;
 SELECT r.employee_id,ARRAY(SELECT r.employee_id UNION SELECT a.approver_id FROM wfh_request_approvers a WHERE a.request_id=r.id
  UNION SELECT person FROM portal_wfh_reviewers(r.employee_id))
  INTO request_employee,internal_ids FROM wfh_requests r WHERE r.id::text=context->>'request_id';
 IF request_employee IS DISTINCT FROM employee THEN RETURN; END IF;

 safe_context:=jsonb_build_object('employee_name',context->>'employee_name','start_date',context->>'start_date',
  'end_date',context->>'end_date','days',context->>'days','status',context->>'status','request_id',context->>'request_id',
  'message',context->>'message','recipient_name','Client');
 INSERT INTO mail_outbox(client_contact_id,recipient_email,event_key,category,subject,body,template_key,template_context)
 SELECT contact.id,contact.email,event,category_name,'INFOCUS request update',
  COALESCE(safe_context->>'message','A request status has changed.'),template_name,safe_context
 FROM employee_client_contacts contact JOIN employees e ON e.id=contact.employee_id AND e.employment_status='Active'
 CROSS JOIN mailbox_settings m
 WHERE contact.employee_id=employee AND m.id=1 AND m.enabled AND m.other_enabled
 AND NOT EXISTS(SELECT 1 FROM employees person WHERE person.id=ANY(internal_ids)
  AND person.employment_status='Active' AND lower(btrim(person.email))=contact.email)
 ON CONFLICT(event_key,lower(recipient_email)) WHERE recipient_email IS NOT NULL DO NOTHING;
END $$;
