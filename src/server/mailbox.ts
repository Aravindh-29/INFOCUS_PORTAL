import {z} from 'zod';
import {pool,transaction,audit} from './db.ts';
import {connection} from './entra-settings.ts';
import {MailError,sendGraphMail} from './mail-transport.ts';
import {AppError,type Actor} from '../domain/rules.ts';
export const mailboxInput=z.object({enabled:z.boolean(),sender:z.email().max(254),leave_enabled:z.boolean(),staffing_enabled:z.boolean(),other_enabled:z.boolean(),reminder_enabled:z.boolean(),reminder_days:z.number().int().min(1).max(30)});
export async function mailboxStatus(){
 const [config,log]=await Promise.all([pool.query('SELECT * FROM mailbox_settings WHERE id=1'),pool.query('SELECT m.id,m.subject,m.category,m.status,m.attempts,m.last_error,m.created_at,m.accepted_at,e.email FROM mail_outbox m LEFT JOIN employees e ON e.id=m.recipient_id ORDER BY m.created_at DESC LIMIT 50')]);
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
 await c.query("INSERT INTO mail_outbox(recipient_id,event_key,category,subject,body) VALUES($1,gen_random_uuid()::text,'test','Mailbox connection test','Your INFOCUS mailbox integration test was requested by an administrator.')",[actor.id]);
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
 await pool.query("SELECT portal_queue_mail(id,'timesheet-reminder:'||today,'reminder','Please complete your timesheet',days||' working days are incomplete in the last 30 days. Oldest outstanding day: '||oldest||'. Please fill your hours in myTime → Fill timesheet.') FROM mailbox_missing_effort");}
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
 const {rows:[job]}=await c.query(`SELECT q.*,e.email,e.employment_status FROM mail_outbox q LEFT JOIN employees e ON e.id=q.recipient_id WHERE q.status IN ('Queued','Retry') AND q.next_attempt_at<=now() AND (q.category='test' OR $1) ORDER BY q.created_at LIMIT 1`,[m.enabled]);
 if(!job)return;
 if(job.category==='reminder'&&!(await c.query('SELECT 1 FROM mailbox_missing_effort WHERE id=$1',[job.recipient_id])).rowCount){await c.query("UPDATE mail_outbox SET status='Skipped',last_error='Timesheet is no longer overdue.',updated_at=now() WHERE id=$1",[job.id]);continue;}
 const enabled=job.category==='test'||({leave:m.leave_enabled,staffing:m.staffing_enabled,reminder:m.reminder_enabled,other:m.other_enabled} as Record<string,boolean>)[job.category];
 if(!enabled||job.employment_status!=='Active'||!z.email().safeParse(job.email).success){await c.query("UPDATE mail_outbox SET status='Skipped',last_error='Recipient inactive, invalid address, or notification category disabled.',updated_at=now() WHERE id=$1",[job.id]);continue;}
 await c.query("UPDATE mail_outbox SET status='Sending',attempts=attempts+1,updated_at=now() WHERE id=$1",[job.id]);
 try{
 const url=new URL(process.env.APP_URL||'http://localhost:3200');if(!['http:','https:'].includes(url.protocol))throw new MailError('Invalid APP_URL.');
 url.pathname='/';url.search='';url.hash='';
 await sendGraphMail(config,m.sender,job.email,job.subject,job.body+'\n\nOpen INFOCUS: '+url.href+'\nSign in to view details and take action.');
 await c.query("UPDATE mail_outbox SET status='Accepted',accepted_at=now(),updated_at=now(),last_error='' WHERE id=$1",[job.id]);
 }catch(error){
 const e=error instanceof MailError?error:new MailError('Delivery outcome unknown. Check Sent Items before retrying.',false,true);
 const state=e.uncertain?'Unknown':e.retryable&&job.attempts<4?'Retry':'Failed';
 await c.query("UPDATE mail_outbox SET status=$2,last_error=$3,next_attempt_at=now()+$4*interval '1 second',updated_at=now() WHERE id=$1",[job.id,state,e.message,Math.max(e.delay,60*2**job.attempts)]);
 }
 }
 }finally{try{if(locked)await c.query("SELECT pg_advisory_unlock(hashtext(current_schema()||':mailbox-worker'))")}finally{c.release()}}
}
