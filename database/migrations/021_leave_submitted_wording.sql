-- Use submitted in future leave confirmations; preserve customized templates and sent messages.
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
    template_name:='leave_received';message_text:='Your leave request has been submitted and is waiting for approval.';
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

-- Upgrade an explicitly saved copy of the former default body only.
UPDATE email_templates SET body=replace(body,
 'Your leave request has been created and is waiting for approval.',
 'Your leave request has been submitted and is waiting for approval.'),
 version=version+1,updated_at=now()
WHERE template_key='leave_received'
 AND body=E'Hello {{recipient_name}},\n\nYour leave request has been created and is waiting for approval.\n\n{{details}}\n\n{{action_text}}\n\nThank you,\nINFOCUS Consulting Services';
