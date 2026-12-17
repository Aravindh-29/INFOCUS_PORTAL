-- Improve future notifications without changing saved administrator templates or sent mail.
CREATE OR REPLACE FUNCTION portal_email_notification() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE template_name text; message_text text; action_text text; path text; assignment_detail record; hierarchy_detail record;
BEGIN
 IF NEW.target_type IN ('leave','wfh') THEN RETURN NEW; END IF;
 template_name:='notification';message_text:=NEW.message;
 action_text:='Please sign in to view this update.';path:='/';
 IF NEW.event_key LIKE 'assignment:%' THEN
  template_name:='project_assignment';path:='/?section=PSP&view=Personal+Staffing+Page';
  SELECT p.name,p.code,c.name AS client_name,a.starts_on,a.ends_on INTO assignment_detail
   FROM project_assignments a JOIN projects p ON p.id=a.project_id LEFT JOIN companies c ON c.id=p.company_id
   WHERE a.id=split_part(NEW.event_key,':',2)::uuid;
  IF FOUND THEN
   message_text:=CASE WHEN NEW.title='Project assignment added' THEN 'You have been assigned to the following project.' ELSE 'Your project assignment has been updated.' END
    ||E'\n\nProject: '||assignment_detail.name||' ('||assignment_detail.code||')'
    ||E'\nClient: '||COALESCE(assignment_detail.client_name,'Not assigned')
    ||E'\nStart date: '||to_char(assignment_detail.starts_on,'DD Mon YYYY')
    ||E'\nEnd date: '||COALESCE(to_char(assignment_detail.ends_on,'DD Mon YYYY'),'Not specified');
  ELSE message_text:='Your project assignment has been updated.';END IF;
  action_text:='Please open your Personal Staffing Page to review the assignment details.';
 ELSIF NEW.event_key LIKE 'hierarchy:%' THEN
  template_name:='hierarchy_updated';path:='/?section=PSP&view=Personal+Staffing+Page';
  SELECT m.display_name AS manager,h.display_name AS hr INTO hierarchy_detail
   FROM employee_hierarchy r LEFT JOIN employees m ON m.id=r.manager_id LEFT JOIN employees h ON h.id=r.hr_partner_id
   WHERE r.employee_id=NEW.recipient_id;
  message_text:='Your reporting hierarchy has been updated.';
  IF FOUND THEN message_text:=message_text||E'\n\nManager: '||COALESCE(hierarchy_detail.manager,'Not assigned')
   ||E'\nHR Manager: '||COALESCE(hierarchy_detail.hr,'Not assigned');END IF;
  action_text:='Please review your reporting details in the portal. Either your Manager or HR Manager can decide a pending leave request.';
 ELSIF NEW.target_type='leave_balance' THEN
  template_name:='leave_allowance';path:='/?section=Leave+management&view=Overview';
  action_text:='Please open Leave management to review your current leave allowance and balance.';
 END IF;
 PERFORM portal_queue_templated_mail(NEW.recipient_id,'notification:'||NEW.id,
  CASE WHEN NEW.target_type='profile' THEN 'staffing' ELSE 'other' END,template_name,
  jsonb_build_object('subject',NEW.title,'message',message_text,'action_text',action_text,'action_path',path));
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION portal_email_assignment_removed() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE project_name text;
BEGIN
 SELECT name INTO project_name FROM projects WHERE id=OLD.project_id;
 PERFORM portal_queue_templated_mail(OLD.employee_id,'assignment-removed:'||OLD.id||':'||clock_timestamp(),'staffing','project_removed',
  jsonb_build_object('subject','Project assignment removed','message','Your assignment to '||COALESCE(project_name,'the project')||' has been removed.',
   'action_text','Please open your Personal Staffing Page to review your current assignments. Contact your Manager if you have any questions.',
   'action_path','/?section=PSP&view=Personal+Staffing+Page'));
 RETURN OLD;
END $$;

CREATE OR REPLACE FUNCTION portal_email_assignment_change() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE project_name text;
BEGIN
 IF NEW.removed_on IS DISTINCT FROM OLD.removed_on AND NEW.removed_on IS NOT NULL THEN
  SELECT name INTO project_name FROM projects WHERE id=NEW.project_id;
  PERFORM portal_queue_templated_mail(NEW.employee_id,'assignment-removed:'||NEW.id||':'||clock_timestamp(),'staffing','project_removed',
   jsonb_build_object('subject','Project assignment removed',
    'message','Your assignment to '||project_name||' has been removed, effective '||to_char(NEW.removed_on,'DD Mon YYYY')||'.',
    'action_text','Please open your Personal Staffing Page to review your current assignments. Contact your Manager if you have any questions.',
    'action_path','/?section=PSP&view=Personal+Staffing+Page'));
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION portal_email_project() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE person uuid; message_text text;
BEGIN
 IF (NEW.active,NEW.deleted_on,NEW.name) IS DISTINCT FROM (OLD.active,OLD.deleted_on,OLD.name) THEN
  message_text:='The details of a project assigned to you have changed.'||E'\n\nProject: '||NEW.name||' ('||NEW.code||')';
  IF NEW.name IS DISTINCT FROM OLD.name THEN message_text:=message_text||E'\nPrevious name: '||OLD.name;END IF;
  message_text:=message_text||E'\nStatus: '||CASE WHEN NEW.deleted_on IS NOT NULL THEN 'Removed' WHEN NEW.active THEN 'Active' ELSE 'Inactive' END;
  IF NEW.deleted_on IS NOT NULL THEN message_text:=message_text||E'\nEffective date: '||to_char(NEW.deleted_on,'DD Mon YYYY');END IF;
  FOR person IN SELECT DISTINCT employee_id FROM project_assignments WHERE project_id=NEW.id AND removed_on IS NULL LOOP
   PERFORM portal_queue_templated_mail(person,'project-change:'||NEW.id||':'||clock_timestamp(),'staffing','project_updated',
    jsonb_build_object('subject','Project details updated','message',message_text,
     'action_text','Please open your Personal Staffing Page to review the latest project details.',
     'action_path','/?section=PSP&view=Personal+Staffing+Page'));
  END LOOP;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION portal_email_employee() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE subject_text text; message_text text; role_names text;
BEGIN
 IF NEW.employment_status='Active' AND (OLD.employment_status IS DISTINCT FROM NEW.employment_status OR NEW.roles IS DISTINCT FROM OLD.roles) THEN
  SELECT string_agg(CASE role WHEN 'Approver' THEN 'Manager / Approver' ELSE role END,', ' ORDER BY ordinality)
   INTO role_names FROM unnest(NEW.roles) WITH ORDINALITY AS selected(role,ordinality);
  IF OLD.employment_status IS DISTINCT FROM NEW.employment_status THEN
   subject_text:='Your INFOCUS account is ready';message_text:='Your INFOCUS account has been activated. You can now sign in to the portal.';
  ELSE subject_text:='Your INFOCUS access has been updated';message_text:='An administrator has updated your access to INFOCUS.';END IF;
  PERFORM portal_queue_templated_mail(NEW.id,'account-update:'||NEW.id||':'||clock_timestamp(),'other','account_updated',
   jsonb_build_object('subject',subject_text,'message',message_text||E'\n\nCurrent roles: '||COALESCE(role_names,'No roles assigned'),
    'action_text','Please sign in to review your account. Contact your administrator if you have any questions.','action_path','/'));
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION portal_email_allowance() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE person uuid; allowance text;
BEGIN
 IF (NEW.default_days,NEW.active,NEW.requires_balance) IS DISTINCT FROM (OLD.default_days,OLD.active,OLD.requires_balance) THEN
  allowance:=CASE WHEN NEW.requires_balance THEN portal_mail_quantity(NEW.default_days)||CASE WHEN NEW.default_days=1 THEN ' day' ELSE ' days' END ELSE 'No fixed allowance' END;
  FOR person IN SELECT id FROM employees WHERE employment_status='Active' LOOP
   PERFORM portal_queue_templated_mail(person,'allowance:'||NEW.id||':'||clock_timestamp(),'other','leave_allowance',
    jsonb_build_object('subject','Leave policy updated',
     'message',E'The company leave policy has been updated.\n\nLeave type: '||NEW.name||E'\nAnnual allowance: '||allowance||E'\nStatus: '||CASE WHEN NEW.active THEN 'Active' ELSE 'Inactive' END,
     'action_text','Please open Leave management to review your current allowance and balance. Contact HR if you have any questions.',
     'action_path','/?section=Leave+management&view=Overview'));
  END LOOP;
 END IF;
 RETURN NEW;
END $$;
