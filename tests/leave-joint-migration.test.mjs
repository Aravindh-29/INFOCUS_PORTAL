import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import pg from 'pg';

test('joint-review migration preserves history and transfers existing pending requests',async()=>{
 const db=new pg.Client({connectionString:process.env.DATABASE_URL});await db.connect();
 const schema='leave_upgrade_check_'+Date.now();
 try{
  await db.query('BEGIN');await db.query(`CREATE SCHEMA "${schema}"`);await db.query(`SET LOCAL search_path TO "${schema}",pg_catalog`);
  for(const file of (await readdir('database/migrations')).filter(file=>file.endsWith('.sql')&&file<'018').sort())await db.query(await readFile('database/migrations/'+file,'utf8'));
  const user=async(name,roles)=>(await db.query("INSERT INTO employees(tenant_id,entra_object_id,display_name,email,roles) VALUES(gen_random_uuid(),gen_random_uuid(),$1,$2,$3) RETURNING id",[name,name+'@test.invalid',roles])).rows[0].id;
  const employee=await user('employee',['Employee']),oldManager=await user('old-manager',['Approver']);
  const manager=await user('manager',['Approver']),hr=await user('hr',['HR']);
  await db.query('INSERT INTO employee_hierarchy(employee_id,manager_id,leave_approver_id,hr_partner_id) VALUES($1,$2,$2,$3)',[employee,manager,hr]);
  await db.query("UPDATE mailbox_settings SET enabled=true,leave_enabled=true,staffing_enabled=false,other_enabled=false");
  const type=(await db.query("SELECT id FROM leave_types WHERE code='ANNUAL'")).rows[0].id;
  const request=async(day)=>(await db.query("INSERT INTO leave_requests(employee_id,leave_type_id,approver_id,starts_on,ends_on,requested_units,reason) VALUES($1,$2,$3,$4,$4,2,'Sensitive reason') RETURNING id",[employee,type,oldManager,day])).rows[0].id;
  const pending=await request('2031-01-06'),approved=await request('2031-01-07'),rejected=await request('2031-01-08'),cancelled=await request('2031-01-09');
  await db.query("UPDATE leave_requests SET status='Approved',decided_at='2029-01-01T00:00:00Z' WHERE id=$1",[approved]);
  await db.query("INSERT INTO audit_events(actor_id,action,entity_type,entity_id) VALUES($1,'LeaveApproved','leave',$2)",[oldManager,approved]);
  await db.query("UPDATE leave_requests SET status='Declined',decided_at='2029-01-01T00:00:00Z' WHERE id=$1",[rejected]);
  await db.query("UPDATE leave_requests SET status='Approved',decision_source='Automatic',decided_at='2029-01-01T00:00:00Z' WHERE id=$1",[cancelled]);
  await db.query("UPDATE leave_requests SET status='Cancelled' WHERE id=$1",[cancelled]);
  await db.query("INSERT INTO audit_events(actor_id,action,entity_type,entity_id,created_at) VALUES($1,'LeaveCancelled','leave',$2,'2030-01-02T03:04:00Z')",[employee,cancelled]);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM notifications WHERE target_id=ANY($1::uuid[]) AND kind='approval' AND read_at IS NULL",[[approved,rejected,cancelled]])).rows[0].n,3);

  await db.query(await readFile('database/migrations/018_leave_joint_approvals.sql','utf8'));
  const rows=(await db.query("SELECT id,status,approver_id,hr_approver_id,decided_by,decision_source,to_char(decided_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI') AS decision_time FROM leave_requests WHERE employee_id=$1",[employee])).rows;
  const moved=rows.find(row=>row.id===pending);assert.equal(moved.approver_id,manager);assert.equal(moved.hr_approver_id,hr);assert.equal(moved.decided_by,null);
  for(const id of [approved,rejected]){
   const row=rows.find(row=>row.id===id);assert.equal(row.approver_id,oldManager);assert.equal(row.hr_approver_id,null);assert.equal(row.decided_by,oldManager);assert.equal(row.decision_time,'2029-01-01 00:00');
  }
  const cancellation=rows.find(row=>row.id===cancelled);assert.equal(cancellation.decided_by,employee);assert.equal(cancellation.decision_source,'Manual');assert.equal(cancellation.decision_time,'2030-01-02 03:04');
  assert.equal((await db.query("SELECT count(*)::int AS n FROM notifications WHERE target_id=ANY($1::uuid[]) AND kind='approval' AND read_at IS NULL",[[approved,rejected,cancelled]])).rows[0].n,0);
  const actions=(await db.query("SELECT recipient_id FROM notifications WHERE target_id=$1 AND kind='approval' AND read_at IS NULL",[pending])).rows;
  assert.deepEqual(new Set(actions.map(row=>row.recipient_id)),new Set([manager,hr]));
  assert.equal((await db.query("SELECT count(*)::int AS n FROM mail_outbox WHERE template_key='leave_action' AND status IN ('Queued','Retry') AND (recipient_id=$1 OR template_context->>'request_id'=ANY($2::text[]))",[oldManager,[approved,rejected,cancelled]])).rows[0].n,0);
  const newActions=(await db.query("SELECT recipient_id,template_context FROM mail_outbox WHERE template_key='leave_action' AND status='Queued' AND template_context->>'request_id'=$1",[pending])).rows;
  assert.deepEqual(new Set(newActions.map(row=>row.recipient_id)),new Set([manager,hr]));
  assert.ok(newActions.every(row=>!JSON.stringify(row.template_context).includes('Sensitive reason')));
 }finally{await db.query('ROLLBACK');await db.end();}
});
