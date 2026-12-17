import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pool,schema} from '../src/server/db.ts';
import {administration} from '../src/server/administration.ts';
import {workspace} from '../src/server/workspace.ts';
import type {Actor,Role} from '../src/domain/rules.ts';

if(schema!=='infocus_portal_test')throw Error('Client hierarchy tests require the isolated test schema.');

test('hierarchy client contacts are notifications only, with internal approval assignments',async t=>{
 const ids:string[]=[],mailIds:string[]=[];
 async function person(role:Role):Promise<Actor>{
  const id=randomUUID();ids.push(id);
  const actor:Actor={id,display_name:'CONTACT TEST '+role,email:id+'@test.invalid',roles:[role],department:'',job_title:'',location:''};
  await pool.query("INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles) VALUES($1,$2,$3,$4,$5,'local',$6)",[id,randomUUID(),randomUUID(),actor.display_name,actor.email,actor.roles]);
  return actor;
 }
 async function contacts(employeeId:string){return (await pool.query<{id:string;email:string}>('SELECT id,email FROM employee_client_contacts WHERE employee_id=$1 ORDER BY email',[employeeId])).rows;}
 try{
  const admin=await person('Admin'),manager=await person('Approver'),hr=await person('HR'),employee=await person('Employee'),third=await person('Approver');
  const first=`first-${randomUUID()}@client.test`,second=`second-${randomUUID()}@client.test`;
  const base={action:'hierarchy',employeeId:employee.id,managerId:manager.id,hrPartnerId:hr.id};

  await t.test('Admin saves canonical distinct emails without creating portal users or custom reviewers',async()=>{
   await administration(admin,{...base,clientEmails:[` ${first.toUpperCase()} `,first,second]});
   assert.deepEqual((await contacts(employee.id)).map(c=>c.email),[first,second]);
   assert.equal((await pool.query('SELECT 1 FROM employees WHERE lower(email)=ANY($1::text[])',[[first,second]])).rowCount,0);
   assert.deepEqual((await pool.query('SELECT approver_id FROM wfh_approvers WHERE employee_id=$1 ORDER BY position',[employee.id])).rows.map(r=>r.approver_id),[manager.id,hr.id]);
   assert.deepEqual((await workspace(admin)).hierarchy.find(r=>r.employee_id===employee.id)?.client_emails,[first,second]);
   assert.deepEqual((await workspace(hr)).hierarchy.find(r=>r.employee_id===employee.id)?.client_emails,[]);
   assert.deepEqual((await workspace(employee)).hierarchy.find(r=>r.employee_id===employee.id)?.client_emails,[first,second]);
   assert.equal((await workspace(manager)).hierarchy.some(r=>r.employee_id===employee.id),false);
  });

  await t.test('unchanged addresses retain contact IDs, and an omitted field preserves all contacts',async()=>{
   const before=await contacts(employee.id);
   await administration(admin,{...base,clientEmails:[second,first]});
   assert.deepEqual(await contacts(employee.id),before);
   await administration(admin,base);
   assert.deepEqual(await contacts(employee.id),before);
  });

  await t.test('unauthorized changes, malformed contacts and legacy custom reviewer selections are rejected',async()=>{
   const before=await contacts(employee.id);
   for(const actor of [hr,employee,manager])await assert.rejects(administration(actor,{...base,clientEmails:[]}),{status:403});
   await assert.rejects(administration(admin,{...base,clientEmails:['not-an-email']}));
   await assert.rejects(administration(admin,{...base,clientEmails:Array.from({length:11},(_,i)=>`person${i}@client.test`)}));
   await assert.rejects(administration(admin,{...base,wfhApproverIds:[manager.id,hr.id,third.id]}),/WFH requests now use the Manager and HR Manager/);
   assert.deepEqual(await contacts(employee.id),before);
  });

  await t.test('removing a contact retires queued, retry and failed mail, preserving retained contacts and accepted history',async()=>{
   const before=await contacts(employee.id),removed=before.find(c=>c.email===second)!,retained=before.find(c=>c.email===first)!;
   const statuses=['Queued','Retry','Failed','Accepted'];
   for(const status of statuses){
    const row=(await pool.query(`INSERT INTO mail_outbox(client_contact_id,recipient_email,event_key,category,subject,body,status,template_key,template_context)
     VALUES($1,$2,$3,'other','Work from home update','Informational test',$4,'wfh_client_update',$5::jsonb) RETURNING id`,
    [removed.id,removed.email,'contact-test:'+randomUUID(),status,JSON.stringify({employee_id:employee.id,employee_name:employee.display_name,status:'Pending'})])).rows[0];
    mailIds.push(row.id);
   }
   await administration(admin,{...base,clientEmails:[first]});
   assert.deepEqual(await contacts(employee.id),[retained]);
   const rows=(await pool.query('SELECT id,status,client_contact_id,recipient_email,last_error FROM mail_outbox WHERE id=ANY($1::uuid[])',[mailIds])).rows;
   for(const id of mailIds.slice(0,3)){
    const row=rows.find(r=>r.id===id)!;
    assert.equal(row.status,'Skipped');assert.equal(row.client_contact_id,null);assert.equal(row.recipient_email,second);assert.match(row.last_error,/removed/);
   }
   assert.equal(rows.find(r=>r.id===mailIds[3])?.status,'Accepted');
  });

  await t.test('empty contacts are allowed and a shared Manager/HR creates one internal WFH assignment',async()=>{
   await administration(admin,{...base,managerId:hr.id,clientEmails:[]});
   assert.deepEqual(await contacts(employee.id),[]);
   assert.deepEqual((await pool.query('SELECT approver_id FROM wfh_approvers WHERE employee_id=$1',[employee.id])).rows.map(r=>r.approver_id),[hr.id]);
  });
 }finally{
  await pool.query('DELETE FROM mail_outbox WHERE id=ANY($1::uuid[]) OR recipient_id=ANY($2::uuid[])',[mailIds,ids]);
  await pool.query('DELETE FROM employee_client_contacts WHERE employee_id=ANY($1::uuid[])',[ids]);
  await pool.query('DELETE FROM wfh_approvers WHERE employee_id=ANY($1::uuid[])',[ids]);
  await pool.query('DELETE FROM employee_hierarchy WHERE employee_id=ANY($1::uuid[])',[ids]);
  await pool.query('DELETE FROM audit_events WHERE actor_id=ANY($1::uuid[])',[ids]);
  await pool.query('DELETE FROM employees WHERE id=ANY($1::uuid[])',[ids]);
  await pool.end();
 }
});
