-- Template overrides are optional: the application supplies versioned default content.
CREATE TABLE email_templates (
 template_key text PRIMARY KEY, subject text NOT NULL CHECK(length(subject) BETWEEN 1 AND 180),
 body text NOT NULL CHECK(length(body) BETWEEN 20 AND 12000), version integer NOT NULL DEFAULT 1 CHECK(version>0),
 updated_by uuid REFERENCES employees(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE mail_outbox ADD COLUMN template_key text NOT NULL DEFAULT 'notification';
ALTER TABLE mail_outbox ADD COLUMN template_context jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE mail_outbox ADD COLUMN template_version integer;
ALTER TABLE mail_outbox ADD COLUMN rendered_html text;
ALTER TABLE mail_outbox ADD COLUMN rendered_text text;

CREATE FUNCTION portal_mail_quantity(value numeric) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE WHEN value IS NULL THEN 'No fixed allowance' ELSE trim_scale(round(value,2))::text END
$$;
CREATE FUNCTION portal_queue_templated_mail(recipient uuid,event text,category_name text,template_name text,context jsonb)
 RETURNS void LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
 INSERT INTO mail_outbox(recipient_id,event_key,category,subject,body,template_key,template_context)
 SELECT recipient,event,category_name,COALESCE(context->>'subject','INFOCUS notification'),
  COALESCE(context->>'message',CASE template_name
   WHEN 'wfh_received' THEN 'Your work from home request has been received and is waiting for approval.'
   WHEN 'wfh_action' THEN COALESCE(context->>'employee_name','An employee')||' has submitted a work from home request for your review.'
   WHEN 'wfh_update' THEN COALESCE(context->>'employee_name','An employee')||'''s work from home request is '||lower(COALESCE(context->>'status','updated'))||'.'
   ELSE 'A portal update is available.' END),template_name,
  context||jsonb_build_object('recipient_name',e.display_name)
 FROM mailbox_settings m JOIN employees e ON e.id=recipient AND e.employment_status='Active'
 WHERE m.id=1 AND m.enabled AND CASE category_name WHEN 'leave' THEN m.leave_enabled WHEN 'staffing' THEN m.staffing_enabled WHEN 'reminder' THEN m.reminder_enabled ELSE m.other_enabled END
 ON CONFLICT(recipient_id,event_key) DO NOTHING;
END $$;
CREATE OR REPLACE FUNCTION portal_queue_mail(recipient uuid,event text,category_name text,subject_text text,body_text text)
 RETURNS void LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE template_name text; path text;
BEGIN
 template_name:=CASE WHEN event LIKE 'assignment-removed:%' THEN 'project_removed'
  WHEN event LIKE 'project-change:%' THEN 'project_updated'
  WHEN event LIKE 'activated:%' OR event LIKE 'roles:%' THEN 'account_updated'
  WHEN event LIKE 'allowance:%' THEN 'leave_allowance'
  WHEN category_name='reminder' THEN 'timesheet_reminder' ELSE 'notification' END;
 path:=CASE WHEN category_name='reminder' THEN '/?section=myTime&view=Fill+timesheet'
  WHEN category_name='staffing' THEN '/?section=PSP&view=Personal+Staffing+Page'
  WHEN template_name='leave_allowance' THEN '/?section=Leave+management&view=Overview' ELSE '/' END;
 PERFORM portal_queue_templated_mail(recipient,event,category_name,template_name,
  jsonb_build_object('subject',subject_text,'message',body_text,'action_path',path));
END $$;

CREATE OR REPLACE FUNCTION portal_email_notification() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE template_name text; message_text text; path text; assignment_detail record; hierarchy_detail record;
BEGIN
 -- Request lifecycles own their email routing; in-app notifications must not send duplicates.
 IF NEW.target_type IN ('leave','wfh') THEN RETURN NEW; END IF;
 template_name:='notification';message_text:=NEW.message;path:='/';
 IF NEW.event_key LIKE 'assignment:%' THEN
  template_name:='project_assignment';path:='/?section=PSP&view=Personal+Staffing+Page';
  SELECT p.name,p.code,a.starts_on,a.ends_on INTO assignment_detail FROM project_assignments a JOIN projects p ON p.id=a.project_id WHERE a.id=split_part(NEW.event_key,':',2)::uuid;
  IF FOUND THEN message_text:=NEW.title||E'.\nProject: '||assignment_detail.name||' ('||assignment_detail.code||')'||E'\nStart date: '||to_char(assignment_detail.starts_on,'DD Mon YYYY')||E'\nEnd date: '||COALESCE(to_char(assignment_detail.ends_on,'DD Mon YYYY'),'Ongoing');END IF;
 ELSIF NEW.event_key LIKE 'hierarchy:%' THEN
  template_name:='hierarchy_updated';path:='/?section=PSP&view=Personal+Staffing+Page';
  SELECT m.display_name AS manager,a.display_name AS approver,h.display_name AS hr INTO hierarchy_detail FROM employee_hierarchy r LEFT JOIN employees m ON m.id=r.manager_id LEFT JOIN employees a ON a.id=r.leave_approver_id LEFT JOIN employees h ON h.id=r.hr_partner_id WHERE r.employee_id=NEW.recipient_id;
  IF FOUND THEN message_text:=E'Your reporting hierarchy has been updated.\nManager: '||COALESCE(hierarchy_detail.manager,'Not assigned')||E'\nLeave approver: '||COALESCE(hierarchy_detail.approver,'Not assigned')||E'\nHR partner: '||COALESCE(hierarchy_detail.hr,'Not assigned');END IF;
 ELSIF NEW.target_type='leave_balance' THEN template_name:='leave_allowance';path:='/?section=Leave+management&view=Overview';
 END IF;
 PERFORM portal_queue_templated_mail(NEW.recipient_id,'notification:'||NEW.id,
  CASE WHEN NEW.target_type='profile' THEN 'staffing' ELSE 'other' END,template_name,
  jsonb_build_object('subject',NEW.title,'message',message_text,'action_path',path));
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION portal_email_leave() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE ctx jsonb; person uuid; members uuid[]; event text; template_name text; action_text text; path text; employee_name text; type_name text; decision_name text; status_label text; message_text text;
BEGIN
 SELECT display_name INTO employee_name FROM employees WHERE id=NEW.employee_id;
 SELECT name INTO type_name FROM leave_types WHERE id=NEW.leave_type_id;
 SELECT display_name INTO decision_name FROM employees WHERE id=NEW.approver_id;
 status_label:=CASE WHEN NEW.status='Declined' THEN 'Rejected' ELSE NEW.status END;
 ctx:=jsonb_build_object('employee_name',employee_name,'leave_type',type_name,'start_date',NEW.starts_on::text,'end_date',NEW.ends_on::text,
  'days',portal_mail_quantity(NEW.requested_units/2.0),'status',status_label,'request_id',NEW.id,'subject','Leave request '||lower(status_label),
  'decision_by',CASE WHEN NEW.status IN ('Approved','Declined') THEN CASE WHEN NEW.decision_source='Automatic' THEN 'Automatic approval policy' ELSE decision_name END WHEN NEW.status='Cancelled' THEN employee_name ELSE NULL END,
  'decision_at',CASE WHEN NEW.decided_at IS NOT NULL AND NEW.status IN ('Approved','Declined') THEN to_char(NEW.decided_at AT TIME ZONE 'UTC','DD Mon YYYY HH24:MI')||' UTC' ELSE NULL END);
 SELECT ARRAY[NEW.employee_id,NEW.approver_id,h.manager_id,h.leave_approver_id,h.hr_partner_id] INTO members FROM employee_hierarchy h WHERE h.employee_id=NEW.employee_id;
 members:=COALESCE(members,ARRAY[NEW.employee_id,NEW.approver_id]);
 IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
  event:='leave-lifecycle:'||NEW.id||':'||NEW.status;
  FOR person IN SELECT DISTINCT unnest(members) LOOP
   IF person IS NULL THEN CONTINUE;END IF;
   template_name:='leave_update';action_text:='This update is for your information. Sign in to view the latest leave details.';
   path:=CASE WHEN person=NEW.employee_id THEN '/?section=Leave+management&view=My+requests' WHEN person=NEW.approver_id THEN '/?section=Approvals&view=Leave+approvals' ELSE '/?section=Workforce&view=Leave+reports' END;
   message_text:=employee_name||'''s leave request is '||lower(status_label)||'.';
   IF NEW.status='Pending' AND person=NEW.employee_id THEN template_name:='leave_received';message_text:='Your leave request has been received and is waiting for approval.';action_text:='You will receive an email when a decision is recorded.';
   ELSIF NEW.status='Pending' AND person=NEW.approver_id THEN template_name:='leave_action';message_text:=employee_name||' has submitted a leave request for your review.';action_text:='Please sign in and approve or reject this request.';
   ELSIF NEW.status='Pending' THEN message_text:=employee_name||' has submitted a leave request. The assigned approver will review it.';
   END IF;
   PERFORM portal_queue_templated_mail(person,event,'leave',template_name,ctx||jsonb_build_object('message',message_text,'action_text',action_text,'action_path',path));
  END LOOP;
 END IF;
 IF TG_OP='UPDATE' AND NEW.status='Pending' AND NEW.approver_id IS DISTINCT FROM OLD.approver_id THEN
  event:='leave-rerouted:'||NEW.id||':'||clock_timestamp();
  FOR person IN SELECT DISTINCT unnest(members||ARRAY[OLD.approver_id]) LOOP
   IF person IS NULL THEN CONTINUE;END IF;
   template_name:=CASE WHEN person=NEW.approver_id THEN 'leave_action' ELSE 'leave_update' END;
   action_text:=CASE WHEN person=NEW.approver_id THEN 'Please sign in and approve or reject this request.' WHEN person=OLD.approver_id THEN 'This request is no longer assigned to you. No approval action is required.' ELSE 'The request has been routed to the new assigned approver.' END;
   path:=CASE WHEN person=NEW.employee_id THEN '/?section=Leave+management&view=My+requests' WHEN person=NEW.approver_id THEN '/?section=Approvals&view=Leave+approvals' ELSE '/' END;
   PERFORM portal_queue_templated_mail(person,event,'leave',template_name,ctx||jsonb_build_object('message','The assigned approver for '||employee_name||'''s leave request has changed.','action_text',action_text,'action_path',path));
  END LOOP;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION portal_email_allowance() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE person uuid; allowance text;
BEGIN
 IF (NEW.default_days,NEW.active,NEW.requires_balance) IS DISTINCT FROM (OLD.default_days,OLD.active,OLD.requires_balance) THEN
  allowance:=CASE WHEN NEW.requires_balance THEN portal_mail_quantity(NEW.default_days)||' days' ELSE 'No fixed allowance' END;
  FOR person IN SELECT id FROM employees WHERE employment_status='Active' LOOP
   PERFORM portal_queue_mail(person,'allowance:'||NEW.id||':'||clock_timestamp(),'other','Leave policy updated',
    E'The company leave policy has been updated.\nLeave type: '||NEW.name||E'\nAnnual allowance: '||allowance||E'\nStatus: '||CASE WHEN NEW.active THEN 'Active' ELSE 'Inactive' END);
  END LOOP;
 END IF;
 RETURN NEW;
END $$;
