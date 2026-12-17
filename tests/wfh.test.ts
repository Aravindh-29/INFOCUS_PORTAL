import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pool,schema} from '../src/server/db.ts';
import {administration} from '../src/server/administration.ts';
import {requestWfh,decideWfh,cancelWfh,wfhList} from '../src/server/wfh.ts';
import {requestLeave} from '../src/server/leaves.ts';
import {notifications,openNotification} from '../src/server/notifications.ts';
import {workingDates,type Actor,type Role} from '../src/domain/rules.ts';
if(schema!=='infocus_portal_test')throw new Error('WFH tests require the isolated test schema.');

test('WFH hierarchy, permissions, first decision, cancellation and report totals',async t=>{
 const ids:string[]=[];
 async function person(role:Role):Promise<Actor>{const id=randomUUID();ids.push(id);await pool.query(`INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles) VALUES($1,$2,$3,$4,$5,'local',$6)`,[id,randomUUID(),randomUUID(),'WFH test '+role,id+'@test.invalid',[role]]);return {id,display_name:'WFH test '+role,email:id+'@test.invalid',roles:[role],department:'',job_title:'',location:''};}
 try{
 const admin=await person('Admin'),manager=await person('Approver'),hr=await person('HR'),third=await person('Approver'),employee=await person('Employee'),outsider=await person('Approver');
 const b={action:'hierarchy',employeeId:employee.id,managerId:manager.id,hrPartnerId:hr.id,clientEmails:[]};
 const policy=(await pool.query('SELECT working_days FROM work_policies WHERE id=1')).rows[0];
 const days=workingDates('2098-02-01','2098-03-01',[],policy.working_days);
 const body=(i:number)=>({startsOn:days[i],endsOn:days[i],reason:'Test private WFH reason'});
 await t.test('only Admin configures hierarchy; WFH uses Manager and HR, never a separate third reviewer',async()=>{
  await assert.rejects(administration(hr,b),{status:403});
  await assert.rejects(administration(admin,{...b,wfhApproverIds:[third.id]}));
  await assert.rejects(administration(admin,{...b,managerId:employee.id}));
  await administration(admin,b);
  assert.equal((await pool.query('SELECT 1 FROM wfh_approvers WHERE employee_id=$1',[employee.id])).rowCount,2);
 });
 let first:{id:string;status:string};
 await t.test('submission snapshots Manager and HR, notifies once and prevents overlap',async()=>{
  first=await requestWfh(employee,body(0));assert.equal(first.status,'Pending');
  assert.equal((await pool.query('SELECT 1 FROM wfh_request_approvers WHERE request_id=$1',[first.id])).rowCount,2);
  assert.equal((await pool.query("SELECT 1 FROM notifications WHERE target_type='wfh' AND target_id=$1",[first.id])).rowCount,3);
  await assert.rejects(requestWfh(employee,body(0)),{status:409});
  await assert.rejects(decideWfh(third,{id:first.id,decision:'Approved'}),{status:403});
  await assert.rejects(decideWfh(outsider,{id:first.id,decision:'Approved'}),{status:403});
  await assert.rejects(decideWfh(employee,{id:first.id,decision:'Approved'}),{status:403});
 });
 await t.test('any one reviewer can approve and all further decisions are rejected',async()=>{
  await decideWfh(hr,{id:first.id,decision:'Approved'});
  await assert.rejects(decideWfh(manager,{id:first.id,decision:'Rejected',comment:'Late decision'}),{status:409});
  assert.equal((await pool.query('SELECT status FROM wfh_requests WHERE id=$1',[first.id])).rows[0].status,'Approved');
 });
 await t.test('any rejection ends the request immediately, with a required reason',async()=>{
  const r=await requestWfh(employee,body(1));
  await assert.rejects(decideWfh(hr,{id:r.id,decision:'Rejected'}),/reason/);
  await decideWfh(hr,{id:r.id,decision:'Rejected',comment:'Must attend client meeting'});
  await assert.rejects(decideWfh(manager,{id:r.id,decision:'Approved'}),{status:409});
 });
 await t.test('competing approvals/rejections commit only one decision',async()=>{
  const r=await requestWfh(employee,body(2));
  const decisions=await Promise.allSettled([decideWfh(manager,{id:r.id,decision:'Approved'}),decideWfh(hr,{id:r.id,decision:'Rejected',comment:'Office required'})]);
  assert.equal(decisions.filter(x=>x.status==='fulfilled').length,1);assert.equal(decisions.filter(x=>x.status==='rejected').length,1);
  assert.equal((await pool.query("SELECT 1 FROM audit_events WHERE entity_id=$1 AND action IN ('WfhApproved','WfhRejected')",[r.id])).rowCount,1);
 });
 await t.test('leave and WFH cannot overlap; requester may cancel future approved request',async()=>{
  const type=(await pool.query('SELECT id FROM leave_types WHERE active AND NOT requires_balance LIMIT 1')).rows[0];
  await assert.rejects(requestLeave(employee,{leaveTypeId:type.id,...body(0)}),/work-from-home/);
  await cancelWfh(employee,first.id);
  await requestLeave(employee,{leaveTypeId:type.id,...body(0)});
  await assert.rejects(requestWfh(employee,body(0)),/leave request/);
 });
 await t.test('HR losing HR access cannot act on pending WFH even when retaining Manager access',async()=>{
  const r=await requestWfh(employee,body(4));
  const notification=(await pool.query("SELECT id FROM notifications WHERE target_type='wfh' AND target_id=$1 AND recipient_id=$2 AND kind='approval'",[r.id,hr.id])).rows[0];
  await pool.query("UPDATE employees SET roles=ARRAY['Approver']::text[] WHERE id=$1",[hr.id]);
  try{
   await assert.rejects(decideWfh(hr,{id:r.id,decision:'Approved'}),{status:403});
   const list=await wfhList(hr,new URLSearchParams({mode:'approvals',from:days[0],to:days[7]}));
   assert.ok(!list.requests.some(request=>request.id===r.id));
   assert.ok(list.requests.some(request=>request.id===first.id),'Completed reviewer history remains available.');
   assert.equal((await notifications(hr)).wfhApprovalCount,0);
   assert.equal((await openNotification(hr,notification.id)).type,'retired');
  }finally{await pool.query("UPDATE employees SET roles=ARRAY['HR']::text[] WHERE id=$1",[hr.id]);}
  await decideWfh(manager,{id:r.id,decision:'Approved'});
 });
 await t.test('pending hierarchy reroutes, completed requests preserve original reviewers',async()=>{
  const r=await requestWfh(employee,body(3));
  await administration(admin,{...b,managerId:outsider.id});
  assert.equal((await pool.query("SELECT 1 FROM notifications WHERE target_type='wfh' AND target_id=$1 AND recipient_id=$2 AND kind='approval' AND read_at IS NULL",[r.id,outsider.id])).rowCount,1);
  await assert.rejects(decideWfh(manager,{id:r.id,decision:'Approved'}),{status:403});
  await decideWfh(outsider,{id:r.id,decision:'Approved'});
  assert.equal((await pool.query('SELECT 1 FROM wfh_request_approvers WHERE request_id=$1',[first.id])).rowCount,2);
 });
 await t.test('date-clipped approved totals are distinct from timesheet Home days',async()=>{
  const r=await requestWfh(employee,{startsOn:days[5],endsOn:days[7],reason:'Report range test'});
  await decideWfh(outsider,{id:r.id,decision:'Approved'});
  const list=await wfhList(hr,new URLSearchParams({mode:'report',employeeId:employee.id,from:days[6],to:days[7]}));
  assert.equal(list.summary[0].approved_days,2);assert.equal(list.summary[0].home_days,0);assert.equal(list.requests[0].days,3);
  assert.deepEqual(list.requests[0].working_dates,days.slice(5,8));
  for(const [day,status,column] of [[days[0],'Cancelled','cancelled_days'],[days[1],'Rejected','rejected_days']] as const){
   const filtered=await wfhList(hr,new URLSearchParams({mode:'report',employeeId:employee.id,from:day,to:day,status}));
   assert.equal(filtered.summary[0][column],1);
   assert.equal(filtered.summary[0].approved_days,0);
  }
  assert.equal(list.requests[0].working_dates.filter((day:string)=>day>=list.from&&day<=list.to).length,2);
  await assert.rejects(wfhList(employee,new URLSearchParams({mode:'report'})),{status:403});
  await assert.rejects(wfhList(employee,new URLSearchParams({employeeId:manager.id})),{status:403});
  const own=await wfhList(employee,new URLSearchParams({from:days[0],to:days[7]}));assert.ok(own.requests.every(r=>r.employee_id===employee.id));
 });
 }finally{
 await pool.query('DELETE FROM mail_outbox WHERE recipient_id=ANY($1::uuid[])',[ids]);
 await pool.query('DELETE FROM wfh_requests WHERE employee_id=ANY($1::uuid[])',[ids]);
 await pool.query('DELETE FROM wfh_approvers WHERE employee_id=ANY($1::uuid[])',[ids]);
 await pool.query('DELETE FROM leave_ledger WHERE employee_id=ANY($1::uuid[])',[ids]);
 await pool.query('DELETE FROM leave_requests WHERE employee_id=ANY($1::uuid[])',[ids]);
 await pool.query('DELETE FROM employee_hierarchy WHERE employee_id=ANY($1::uuid[])',[ids]);
 await pool.query('DELETE FROM audit_events WHERE actor_id=ANY($1::uuid[])',[ids]);
 await pool.query('DELETE FROM employees WHERE id=ANY($1::uuid[])',[ids]);await pool.end();
 }
});
