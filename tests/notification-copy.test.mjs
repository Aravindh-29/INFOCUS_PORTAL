import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import pg from 'pg';
import {renderEmail} from '../src/domain/email-templates.ts';
import {claimQueuedMail} from '../src/server/mailbox.ts';

test('notification events produce complete messages and preserve administrator templates',async()=>{
 const db=new pg.Client({connectionString:process.env.DATABASE_URL});await db.connect();
 const schema='notification_copy_'+Date.now();
 try{
  await db.query('BEGIN');
  await db.query(`CREATE SCHEMA "${schema}"`);
  await db.query(`SET LOCAL search_path TO "${schema}",pg_catalog`);
  for(const file of (await readdir('database/migrations')).filter(name=>name.endsWith('.sql')).sort()){
   if(file==='019_professional_notification_copy.sql')await db.query("INSERT INTO email_templates(template_key,subject,body) VALUES('project_updated','Our custom subject','Our administrator message remains unchanged.')");
   await db.query(await readFile('database/migrations/'+file,'utf8'));
  }
  assert.equal((await db.query("SELECT subject FROM email_templates WHERE template_key='project_updated'")).rows[0].subject,'Our custom subject');
  const employee=async(name,roles)=>(await db.query("INSERT INTO employees(tenant_id,entra_object_id,display_name,email,roles,auth_source) VALUES(gen_random_uuid(),gen_random_uuid(),$1,$2,$3,'local') RETURNING id",[name,name+'@example.invalid',roles])).rows[0].id;
  const sai=await employee('Sai',['Employee']),ravi=await employee('Ravi',['Approver']),meena=await employee('Meena',['HR']);
  await db.query("UPDATE mailbox_settings SET enabled=true,sender='notifications@example.invalid'");
  const last=async(key)=>{
   const mail=(await db.query('SELECT * FROM mail_outbox WHERE recipient_id=$1 AND template_key=$2 ORDER BY created_at DESC,id DESC LIMIT 1',[sai,key])).rows[0];
   assert.ok(mail,key+' was queued');
   const rendered=renderEmail(key,{subject:mail.subject,message:mail.body,...mail.template_context},'https://portal.example.invalid');
   assert.match(rendered.text,/Hello Sai,/);
   assert.doesNotMatch(rendered.text,/undefined|\{\{|\.0{3,}/);
   return {mail,rendered};
  };
  await db.query('INSERT INTO employee_hierarchy(employee_id,manager_id,leave_approver_id,hr_partner_id) VALUES($1,$2,$2,$3)',[sai,ravi,meena]);
  const hierarchy=await last('hierarchy_updated');
  assert.match(hierarchy.rendered.text,/Manager: Ravi/);assert.match(hierarchy.rendered.text,/HR Manager: Meena/);
  assert.match(hierarchy.rendered.text,/Either your Manager or HR Manager/);
  const client=(await db.query("INSERT INTO companies(name) VALUES('Example Client') RETURNING id")).rows[0].id;
  const project=(await db.query("INSERT INTO projects(company_id,code,name) VALUES($1,'APP','Application upgrade') RETURNING id",[client])).rows[0].id;
  const assignment=(await db.query("INSERT INTO project_assignments(employee_id,project_id,starts_on,ends_on) VALUES($1,$2,'2027-01-04','2027-01-29') RETURNING id",[sai,project])).rows[0].id;
  const assigned=await last('project_assignment');
  assert.match(assigned.rendered.text,/You have been assigned to the following project\./);
  assert.match(assigned.rendered.text,/Project: Application upgrade \(APP\)/);
  assert.match(assigned.rendered.text,/Client: Example Client/);
  assert.match(assigned.rendered.text,/Start date: 04 Jan 2027/);
  assert.match(assigned.rendered.text,/End date: 29 Jan 2027/);
  const internalProject=(await db.query("INSERT INTO projects(code,name) VALUES('INT','Internal improvement') RETURNING id")).rows[0].id;
  const internalAssignment=(await db.query("INSERT INTO project_assignments(employee_id,project_id,starts_on) VALUES($1,$2,'2027-02-01') RETURNING id",[sai,internalProject])).rows[0].id;
  const internalMail=(await db.query("SELECT template_context FROM mail_outbox WHERE recipient_id=$1 AND template_key='project_assignment' AND event_key IN (SELECT 'notification:'||id FROM notifications WHERE event_key LIKE $2)",[sai,'assignment:'+internalAssignment+':%'])).rows[0];
  assert.ok(internalMail);
  const internalText=renderEmail('project_assignment',internalMail.template_context,'https://portal.example.invalid').text;
  assert.match(internalText,/Project: Internal improvement \(INT\)/);
  assert.match(internalText,/Client: Not assigned/);assert.match(internalText,/End date: Not specified/);
  await db.query('UPDATE projects SET active=false WHERE id=$1',[project]);
  assert.match((await last('project_updated')).rendered.text,/Status: Inactive/);
  await db.query("UPDATE project_assignments SET removed_on='2027-01-20' WHERE id=$1",[assignment]);
  const removed=await last('project_removed');
  assert.match(removed.rendered.text,/Your assignment to Application upgrade has been removed, effective 20 Jan 2027\./);
  await db.query("UPDATE employees SET roles=ARRAY['Employee','Approver'] WHERE id=$1",[sai]);
  assert.match((await last('account_updated')).rendered.text,/Current roles: Employee, Manager \/ Approver/);
  await db.query("UPDATE leave_types SET default_days=1 WHERE code='ANNUAL'");
  const policy=await last('leave_allowance');
  assert.match(policy.rendered.text,/Annual allowance: 1 day\b/);
  assert.match(policy.rendered.text,/Contact HR if you have any questions\./);
  const leaveType=(await db.query("SELECT id FROM leave_types WHERE code='ANNUAL'")).rows[0].id;
  const createLeave=async()=>(await db.query("INSERT INTO leave_requests(employee_id,leave_type_id,approver_id,hr_approver_id,starts_on,ends_on,requested_units,reason) VALUES($1,$2,$3,$4,'2027-03-01','2027-03-01',2,'Private test reason') RETURNING id",[sai,leaveType,ravi,meena])).rows[0].id;
  const actionMail=async(request,recipient)=>(await db.query("SELECT id FROM mail_outbox WHERE template_key='leave_action' AND template_context->>'request_id'=$1 AND recipient_id=$2",[request,recipient])).rows[0].id;
  const request=await createLeave(),managerMail=await actionMail(request,ravi),hrMail=await actionMail(request,meena);
  assert.equal(await claimQueuedMail(db,managerMail),true,'eligible reviewer action may be claimed');
  assert.equal(await claimQueuedMail(db,managerMail),false,'already claimed mail cannot be sent a second time');
  // The worker may already hold a selected row when the request transaction retires it.
  await db.query("UPDATE leave_requests SET status='Cancelled',decided_by=$2,decided_at=now() WHERE id=$1",[request,meena]);
  assert.equal(await claimQueuedMail(db,hrMail),false,'a selected-but-retired action must not be revived');
  assert.equal((await db.query('SELECT status FROM mail_outbox WHERE id=$1',[hrMail])).rows[0].status,'Skipped');
  await db.query("UPDATE mail_outbox SET status='Queued' WHERE id=$1",[hrMail]);
  assert.equal(await claimQueuedMail(db,hrMail),false,'a retry on a closed request must also be skipped');
  const another=await createLeave(),anotherHrMail=await actionMail(another,meena);
  await db.query("UPDATE employees SET roles=ARRAY['Employee'] WHERE id=$1",[meena]);
  assert.equal(await claimQueuedMail(db,anotherHrMail),false,'removed HR permission prevents an approval email');
 }finally{await db.query('ROLLBACK');await db.end();}
});
