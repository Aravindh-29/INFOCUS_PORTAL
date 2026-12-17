import {z} from 'zod';
import type {PoolClient} from 'pg';
import {pool,transaction,audit} from './db.ts';
import {connection} from './entra-settings.ts';
import {MailError,sendGraphMail} from './mail-transport.ts';
import {AppError,type Actor} from '../domain/rules.ts';
import {renderEmail} from '../domain/email-templates.ts';
export const mailboxInput=z.object({enabled:z.boolean(),sender:z.email().max(254),leave_enabled:z.boolean(),staffing_enabled:z.boolean(),other_enabled:z.boolean(),reminder_enabled:z.boolean(),reminder_days:z.number().int().min(1).max(30)});
export async function mailboxStatus(){
 const [config,log]=await Promise.all([pool.query('SELECT * FROM mailbox_settings WHERE id=1'),pool.query('SELECT m.id,m.subject,m.category,m.status,m.attempts,m.last_error,m.created_at,m.accepted_at,COALESCE(m.recipient_email,e.email) AS email FROM mail_outbox m LEFT JOIN employees e ON e.id=m.recipient_id ORDER BY m.created_at DESC LIMIT 50')]);
 return {config:config.rows[0],log:log.rows,azureConfigured:!!connection()};
}
export async function saveMailbox(actor:Actor,input:unknown){
 const b=mailboxInput.parse(input);if(b.enabled&&!connection())throw new AppError('Save the Azure connection in Directory sync first.');
 return transaction(async c=>{
 await c.query('SELECT id FROM mailbox_settings WHERE id=1 FOR UPDATE');
 await c.query(`UPDATE mailbox_settings SET enabled=$1,sender=$2,leave_enabled=$3,staffing_enabled=$4,other_enabled=$5,reminder_enabled=$6,reminder_days=$7,enabled_at=CASE WHEN $1 AND NOT enabled THEN now() ELSE enabled_at END,updated_at=now() WHERE id=1`,[b.enabled,b.sender,b.leave_enabled,b.staffing_enabled,b.other_enabled,b.reminder_enabled,b.reminder_days]);
 await audit(c,actor.id,'MailboxSettingsUpdated','configuration','mailbox',{...b});return {ok:true};
 });
}
export async function queueTest(actor:Actor){
 z.email().parse(actor.email);
 return transaction(async c=>{
 const {rows:[m]}=await c.query('SELECT * FROM mailbox_settings WHERE id=1 FOR UPDATE');
 if(!m.sender||!connection())throw new AppError('Save a sender mailbox and Azure connection first.');
 if((await c.query("SELECT 1 FROM mail_outbox WHERE category='test' AND created_at>now()-interval '1 minute'")).rowCount)throw new AppError('Wait one minute before sending another test.',429);
 await c.query("INSERT INTO mail_outbox(recipient_id,event_key,category,subject,body,template_key,template_context) VALUES($1,gen_random_uuid()::text,'test','Mailbox connection test','This test email was requested from the INFOCUS administration page. Receiving this message confirms that the test email reached your mailbox.','mailbox_test',$2)",[actor.id,JSON.stringify({recipient_name:actor.display_name,message:'This test email was requested from the INFOCUS administration page. Receiving this message confirms that the test email reached your mailbox.',action_text:'No action is required. You can review the mailbox connection in Administration > Azure integration.',action_path:'/?section=Administration&view=Azure+integration'})]);
 await audit(c,actor.id,'MailboxTestQueued','configuration','mailbox',{recipient:actor.email});return {ok:true};
 });
}
export async function retryMail(actor:Actor,id:string){
 z.uuid().parse(id);
 return transaction(async c=>{
 const result=await c.query("UPDATE mail_outbox SET status='Queued',attempts=0,next_attempt_at=now(),updated_at=now(),last_error='' WHERE id=$1 AND status IN ('Failed','Unknown') RETURNING id",[id]);
 if(!result.rowCount)throw new AppError('Only failed or unknown messages can be retried.');
 await audit(c,actor.id,'MailboxRetryQueued','mail',id,{});return {ok:true};
 });
}
export async function queueTimesheetReminders(){
 await pool.query("SELECT portal_queue_templated_mail(id,'timesheet-reminder:'||today,'reminder','timesheet_reminder',jsonb_build_object('subject','Please complete your timesheet','message','Your timesheet has '||days||' incomplete working '||CASE WHEN days=1 THEN 'day' ELSE 'days' END||' in the last 30 days. The oldest incomplete day is '||to_char(oldest,'DD Mon YYYY')||'.','incomplete_days',days,'oldest_date',oldest::text,'action_text','Please sign in and open myTime > Fill timesheet to complete your hours.','action_path','/?section=myTime&view=Fill+timesheet')) FROM mailbox_missing_effort");}
// A request may close or be reassigned after the worker selects its queued email.
// Claim only current jobs, and never revive a message retired by the request transaction.
export async function claimQueuedMail(client:Pick<PoolClient,'query'>,id:string,selectedEmail?:string){
 const result=await client.query(`WITH eligibility AS (
  SELECT q.id,(CASE q.category WHEN 'test' THEN true WHEN 'leave' THEN m.leave_enabled
   WHEN 'staffing' THEN m.staffing_enabled WHEN 'reminder' THEN m.reminder_enabled ELSE m.other_enabled END)
  AND CASE WHEN q.recipient_email IS NOT NULL THEN EXISTS (
   SELECT 1 FROM employee_client_contacts contact JOIN employees owner ON owner.id=contact.employee_id
   WHERE contact.id=q.client_contact_id AND contact.email=lower(q.recipient_email) AND owner.employment_status='Active'
    AND q.recipient_id IS NULL AND q.template_key='wfh_client_update' AND q.category='other' AND EXISTS (
      SELECT 1 FROM wfh_requests r WHERE r.employee_id=contact.employee_id AND r.id::text=q.template_context->>'request_id'
       AND r.status=q.template_context->>'status'
    )
  ) WHEN recipient.employment_status IS DISTINCT FROM 'Active' THEN false
  WHEN q.template_key='leave_action' THEN EXISTS (
   SELECT 1 FROM leave_requests r CROSS JOIN LATERAL portal_leave_reviewers(r.employee_id,r.approver_id,r.hr_approver_id) reviewer
   WHERE r.id::text=q.template_context->>'request_id' AND r.status='Pending' AND reviewer.person=q.recipient_id
  ) WHEN q.template_key='wfh_action' THEN EXISTS (
   SELECT 1 FROM wfh_requests r JOIN wfh_request_approvers a ON a.request_id=r.id
   JOIN employees reviewer ON reviewer.id=a.approver_id
   WHERE r.id::text=q.template_context->>'request_id' AND r.status='Pending' AND a.approver_id=q.recipient_id
    AND EXISTS(SELECT 1 FROM portal_wfh_reviewers(r.employee_id) current_reviewer WHERE current_reviewer.person=a.approver_id)
    AND reviewer.id<>r.employee_id AND reviewer.employment_status='Active' AND reviewer.roles && ARRAY['Approver','HR','Admin']::text[]
  ) ELSE true END AS ready
  FROM mail_outbox q LEFT JOIN employees recipient ON recipient.id=q.recipient_id
  CROSS JOIN mailbox_settings m
  WHERE m.id=1 AND (m.enabled OR q.category='test')
   AND q.id=$1 AND q.status IN ('Queued','Retry') AND q.next_attempt_at<=now()
   -- If the address changed since selection, leave it queued for a fresh read and validation.
   AND ($2::text IS NULL OR COALESCE(q.recipient_email,recipient.email)=$2)
 ) UPDATE mail_outbox q SET status=CASE WHEN eligibility.ready THEN 'Sending' ELSE 'Skipped' END,
  attempts=q.attempts+CASE WHEN eligibility.ready THEN 1 ELSE 0 END,
  last_error=CASE WHEN eligibility.ready THEN '' ELSE 'The recipient or request is no longer eligible for this notification.' END,updated_at=now()
  FROM eligibility WHERE q.id=eligibility.id AND q.status IN ('Queued','Retry') RETURNING q.status`,[id,selectedEmail??null]);
 return result.rows[0]?.status==='Sending';
}
export async function runMailbox(){
 const c=await pool.connect();let locked=false;
 try{
 const result=await c.query("SELECT pg_try_advisory_lock(hashtext(current_schema()||':mailbox-worker')) AS ok");locked=result.rows[0].ok;if(!locked)return;
 await c.query('UPDATE mailbox_settings SET worker_at=now() WHERE id=1');
 await c.query("UPDATE mail_outbox SET status='Unknown',last_error='Worker stopped during sending. Check Sent Items before retrying.',updated_at=now() WHERE status='Sending'");
 await queueTimesheetReminders();
 for(let n=0;n<20;n++){
 const {rows:[m]}=await c.query('SELECT * FROM mailbox_settings WHERE id=1');
 const config=connection();if(!config||!m.sender)return;
 const {rows:[job]}=await c.query(`SELECT q.*,COALESCE(q.recipient_email,e.email) AS email,
 CASE WHEN q.recipient_email IS NOT NULL THEN 'Client' ELSE e.display_name END AS display_name,
 CASE WHEN q.recipient_email IS NOT NULL THEN owner.employment_status ELSE e.employment_status END AS employment_status,
 contact.email AS contact_email FROM mail_outbox q LEFT JOIN employees e ON e.id=q.recipient_id
 LEFT JOIN employee_client_contacts contact ON contact.id=q.client_contact_id LEFT JOIN employees owner ON owner.id=contact.employee_id
 WHERE q.status IN ('Queued','Retry') AND q.next_attempt_at<=now() AND (q.category='test' OR $1) ORDER BY q.created_at LIMIT 1`,[m.enabled]);
 if(!job)return;
 if(job.category==='reminder'&&!(await c.query('SELECT 1 FROM mailbox_missing_effort WHERE id=$1',[job.recipient_id])).rowCount){await c.query("UPDATE mail_outbox SET status='Skipped',last_error='Timesheet is no longer overdue.',updated_at=now() WHERE id=$1 AND status IN ('Queued','Retry')",[job.id]);continue;}
 const enabled=job.category==='test'||({leave:m.leave_enabled,staffing:m.staffing_enabled,reminder:m.reminder_enabled,other:m.other_enabled} as Record<string,boolean>)[job.category];
 const externalAllowed=!job.recipient_email||(job.contact_email===job.recipient_email&&job.recipient_id===null&&job.template_key==='wfh_client_update'&&job.category==='other');
 if(!enabled||!externalAllowed||job.employment_status!=='Active'||!z.email().safeParse(job.email).success){await c.query("UPDATE mail_outbox SET status='Skipped',last_error='Recipient inactive, removed, invalid address, or notification category disabled.',updated_at=now() WHERE id=$1 AND status IN ('Queued','Retry')",[job.id]);continue;}
 // Freeze the rendered message before sending; a retry must keep the same template version.
 if(!job.rendered_html){
  try{
   const {rows:[override]}=await c.query('SELECT subject,body,version FROM email_templates WHERE template_key=$1',[job.template_key]);
   const rendered=renderEmail(job.template_key,{subject:job.subject,message:job.body,recipient_name:job.display_name,...job.template_context},process.env.APP_URL||'http://localhost:3200',override);
   job.subject=rendered.subject;job.rendered_html=rendered.html;
   await c.query('UPDATE mail_outbox SET subject=$2,rendered_html=$3,rendered_text=$4,template_version=$5,updated_at=now() WHERE id=$1',[job.id,rendered.subject,rendered.html,rendered.text,override?.version??0]);
  }catch{
   await c.query("UPDATE mail_outbox SET status='Failed',last_error='Email template could not be rendered. Review its placeholders and the portal URL before retrying.',updated_at=now() WHERE id=$1 AND status IN ('Queued','Retry')",[job.id]);continue;
  }
 }
 if(!await claimQueuedMail(c,job.id,job.email))continue;
 try{
 await sendGraphMail(config,m.sender,job.email,job.subject,job.rendered_html,fetch,'HTML');
 await c.query("UPDATE mail_outbox SET status='Accepted',accepted_at=now(),updated_at=now(),last_error='' WHERE id=$1",[job.id]);
 }catch(error){
 const e=error instanceof MailError?error:new MailError('Delivery outcome unknown. Check Sent Items before retrying.',false,true);
 const state=e.uncertain?'Unknown':e.retryable&&job.attempts<4?'Retry':'Failed';
 await c.query("UPDATE mail_outbox SET status=$2,last_error=$3,next_attempt_at=now()+$4*interval '1 second',updated_at=now() WHERE id=$1",[job.id,state,e.message,Math.max(e.delay,60*2**job.attempts)]);
 }
 }
 }finally{try{if(locked)await c.query("SELECT pg_advisory_unlock(hashtext(current_schema()||':mailbox-worker'))")}finally{c.release()}}
}
