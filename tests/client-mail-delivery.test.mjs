import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import pg from 'pg';
import {claimQueuedMail} from '../src/server/mailbox.ts';
import {notifyWfh} from '../src/server/wfh.ts';
import {renderEmail} from '../src/domain/email-templates.ts';

test('client delivery verifies the current contact, employee and request before claiming mail',async()=>{
 const db=new pg.Client({connectionString:process.env.DATABASE_URL});await db.connect();
 try{
  await db.query('BEGIN');
  const schema='client_delivery_'+Date.now();
  await db.query(`CREATE SCHEMA "${schema}"`);
  await db.query(`SET LOCAL search_path TO "${schema}",pg_catalog`);
  for(const file of (await readdir('database/migrations')).filter(f=>f.endsWith('.sql')).sort())await db.query(await readFile('database/migrations/'+file,'utf8'));
  const employee=async(name,roles=['Employee'])=>(await db.query("INSERT INTO employees(tenant_id,entra_object_id,display_name,email,roles,auth_source) VALUES(gen_random_uuid(),gen_random_uuid(),$1,$2,$3,'local') RETURNING id",[name,name+'@example.invalid',roles])).rows[0].id;
  const sai=await employee('Sai'),ravi=await employee('Ravi',['Approver']),meena=await employee('Meena',['HR']),other=await employee('Other');
  await db.query('INSERT INTO employee_hierarchy(employee_id,manager_id,leave_approver_id,hr_partner_id) VALUES($1,$2,$2,$3)',[sai,ravi,meena]);
  const contact=async(owner,email)=>(await db.query('INSERT INTO employee_client_contacts(employee_id,email) VALUES($1,$2) RETURNING id',[owner,email])).rows[0].id;
  const contactId=await contact(sai,'client@example.invalid');
  await db.query("UPDATE mailbox_settings SET enabled=true,sender='notifications@example.invalid'");
  const queueInternal=async(event)=>(await db.query(
   "INSERT INTO mail_outbox(recipient_id,event_key,category,subject,body) VALUES($1,$2,'other','Account update','Update') RETURNING id",
   [other,event])).rows[0].id;
  const internal=await queueInternal('recipient-changed');
  const oldAddress=(await db.query('SELECT email FROM employees WHERE id=$1',[other])).rows[0].email;
  await db.query("UPDATE employees SET email='changed@example.invalid' WHERE id=$1",[other]);
  assert.equal(await claimQueuedMail(db,internal,oldAddress),false,'an already-selected address must still match at claim time');
  await db.query('UPDATE mailbox_settings SET enabled=false');
  assert.equal(await claimQueuedMail(db,internal,'changed@example.invalid'),false,'pausing mail retires no queued jobs');
  await db.query('UPDATE mailbox_settings SET enabled=true');
  assert.equal(await claimQueuedMail(db,internal,'changed@example.invalid'),true,'a fresh read can deliver to the current address');
  const inactiveInternal=await queueInternal('inactive-employee');
  await db.query("UPDATE employees SET employment_status='Inactive' WHERE id=$1",[other]);
  assert.equal(await claimQueuedMail(db,inactiveInternal,'changed@example.invalid'),false,'deactivation after selection prevents delivery');
  await db.query("UPDATE employees SET employment_status='Active' WHERE id=$1",[other]);
  const request=async()=>{
   const {rows:[request]}=await db.query("INSERT INTO wfh_requests(employee_id,starts_on,ends_on,working_dates,reason) VALUES($1,'2027-04-05','2027-04-05',ARRAY['2027-04-05']::date[],'Private reason') RETURNING *",[sai]);
   await db.query('INSERT INTO wfh_request_approvers(request_id,approver_id,position) VALUES($1,$2,1),($1,$3,2)',[request.id,ravi,meena]);
   await notifyWfh(db,{...request,employee_name:'Sai',working_dates:['2027-04-05']},'submitted','The first approval or rejection from an assigned reviewer is final.');
   return request.id;
  };
  const mail=async(id)=>(await db.query("SELECT id FROM mail_outbox WHERE client_contact_id=$1 AND template_key='wfh_client_update' AND template_context->>'request_id'=$2",[contactId,id])).rows[0]?.id;
  const first=await request(),firstMail=await mail(first);assert.ok(firstMail);
  const firstJobs=(await db.query("SELECT recipient_id,recipient_email,template_key,template_context FROM mail_outbox WHERE template_context->>'request_id'=$1",[first])).rows;
  assert.deepEqual(firstJobs.map(r=>[r.recipient_email??r.recipient_id,r.template_key]).sort(),[
   [sai,'wfh_received'],[ravi,'wfh_action'],[meena,'wfh_action'],['client@example.invalid','wfh_client_update'],
  ].sort());
  for(const job of firstJobs){
   const message=renderEmail(job.template_key,job.template_context,'https://portal.example.com');
   assert.match(message.text,/Start date: 5 Apr 2027/);
   if(job.template_key==='wfh_action')assert.match(message.text,/Please sign in to approve or reject this request/);
   if(job.recipient_email){
    assert.match(message.text,/waiting for approval from the assigned Manager or HR Manager/);
    assert.match(message.text,/No action is required/);
    assert.doesNotMatch(message.html,/href=|Private reason/);
   }
  }
  assert.equal(await claimQueuedMail(db,firstMail),true);
  assert.equal(await claimQueuedMail(db,firstMail),false,'a claimed message is not sent twice');
  const closed=await request(),pendingMail=await mail(closed);
  await db.query("UPDATE wfh_requests SET status='Rejected',decided_by=$2,decided_at=now() WHERE id=$1",[closed,ravi]);
  assert.equal(await claimQueuedMail(db,pendingMail),false,'do not deliver an obsolete pending status');
  const altered=await request(),alteredMail=await mail(altered);
  await db.query("UPDATE mail_outbox SET recipient_email='different@example.invalid' WHERE id=$1",[alteredMail]);
  assert.equal(await claimQueuedMail(db,alteredMail),false,'the snapshot cannot redirect mail to a different address');
  const wrongOwner=await request(),wrongOwnerMail=await mail(wrongOwner);
  const anotherContact=await contact(other,'another@example.invalid');
  await db.query("UPDATE mail_outbox SET client_contact_id=$2,recipient_email='another@example.invalid' WHERE id=$1",[wrongOwnerMail,anotherContact]);
  assert.equal(await claimQueuedMail(db,wrongOwnerMail),false,'a contact cannot receive another employee request');
  const inactive=await request(),inactiveMail=await mail(inactive);
  await db.query("UPDATE employees SET employment_status='Inactive' WHERE id=$1",[sai]);
  assert.equal(await claimQueuedMail(db,inactiveMail),false);
  await db.query("UPDATE employees SET employment_status='Active' WHERE id=$1",[sai]);
  const removed=await request(),removedMail=await mail(removed);
  await db.query('DELETE FROM employee_client_contacts WHERE id=$1',[contactId]);
  assert.equal(await claimQueuedMail(db,removedMail),false,'removed contacts cannot receive queued or retried messages');
  await contact(sai,'client@example.invalid');
  await db.query("UPDATE mail_outbox SET status='Queued' WHERE id=$1",[removedMail]);
  assert.equal(await claimQueuedMail(db,removedMail),false,'re-adding an address does not revive old messages');
  const currentContact=(await db.query("SELECT id FROM employee_client_contacts WHERE employee_id=$1 AND email='client@example.invalid'",[sai])).rows[0].id;
  const wfh=(await db.query("INSERT INTO wfh_requests(employee_id,starts_on,ends_on,working_dates,reason) VALUES($1,'2027-04-06','2027-04-06',ARRAY['2027-04-06']::date[],'Private reason') RETURNING id",[sai])).rows[0].id;
  const queueWfh=async(event,status)=>db.query("SELECT portal_queue_client_mail($1,$2,'other','wfh_client_update',$3::jsonb)",[sai,'wfh:'+wfh+':'+event,JSON.stringify({request_id:wfh,employee_name:'Sai',start_date:'2027-04-06',end_date:'2027-04-06',days:1,status,message:'Work from home update.'})]);
  await queueWfh('submitted','Pending');
  const wfhMail=async(status)=>(await db.query("SELECT id FROM mail_outbox WHERE client_contact_id=$1 AND template_context->>'request_id'=$2 AND template_context->>'status'=$3",[currentContact,wfh,status])).rows[0]?.id;
  assert.equal(await claimQueuedMail(db,await wfhMail('Pending')),true);
  await db.query("UPDATE wfh_requests SET status='Approved',decided_by=$2,decided_at=now() WHERE id=$1",[wfh,meena]);await queueWfh('Approved','Approved');
  const approval=await wfhMail('Approved');assert.ok(approval);
  await db.query("UPDATE wfh_requests SET status='Cancelled' WHERE id=$1",[wfh]);await queueWfh('Cancelled','Cancelled');
  assert.equal(await claimQueuedMail(db,approval),false,'a cancellation supersedes an unsent approval notice');
  assert.equal(await claimQueuedMail(db,await wfhMail('Cancelled')),true);
  const pendingWfh=(await db.query("INSERT INTO wfh_requests(employee_id,starts_on,ends_on,working_dates,reason) VALUES($1,'2027-04-07','2027-04-07',ARRAY['2027-04-07']::date[],'Private reason') RETURNING id",[sai])).rows[0].id;
  await db.query('INSERT INTO wfh_request_approvers(request_id,approver_id,position) VALUES($1,$2,1)',[pendingWfh,meena]);
  await db.query("SELECT portal_queue_templated_mail($1,'test-wfh-action','other','wfh_action',$2::jsonb)",[meena,JSON.stringify({request_id:pendingWfh,status:'Pending'})]);
  const hrAction=(await db.query("SELECT id FROM mail_outbox WHERE event_key='test-wfh-action'")).rows[0].id;
  await db.query("UPDATE employees SET roles=ARRAY['Approver'] WHERE id=$1",[meena]);
  assert.equal(await claimQueuedMail(db,hrAction),false,'a former HR reviewer cannot receive action mail merely by retaining Manager access');
 }finally{await db.query('ROLLBACK');await db.end();}
});
