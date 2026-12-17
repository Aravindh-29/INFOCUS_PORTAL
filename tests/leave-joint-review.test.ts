import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pool,schema} from '../src/server/db.ts';
import {administration} from '../src/server/administration.ts';
import {requestLeave,reviewLeave,cancelLeave} from '../src/server/leaves.ts';
import {workspace,employeeDetails} from '../src/server/workspace.ts';
import {leaveReports,withLeaveReportExport} from '../src/server/leave-reports.ts';
import {notifications,openNotification} from '../src/server/notifications.ts';
import type {Actor,Role} from '../src/domain/rules.ts';

if(schema!=='infocus_portal_test')throw Error('Joint leave review tests require the isolated test schema.');

test('Manager and HR share the first final leave decision',async t=>{
 const ids:string[]=[],requests:string[]=[];let typeId='';
 async function user(role:Role):Promise<Actor>{
  const id=randomUUID();ids.push(id);
  const actor:Actor={id,display_name:`JOINT ${role} ${ids.length}`,email:id+'@test.invalid',roles:[role],department:'',job_title:'',location:''};
  await pool.query("INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles) VALUES($1,$2,$3,$4,$5,'local',$6)",[id,randomUUID(),randomUUID(),actor.display_name,actor.email,actor.roles]);
  return actor;
 }
 try{
  const admin=await user('Admin'),manager=await user('Approver'),hr=await user('HR'),employee=await user('Employee');
  const otherHr=await user('HR'),newManager=await user('Approver'),newHr=await user('HR');
  const hierarchy={action:'hierarchy',employeeId:employee.id,managerId:manager.id,hrPartnerId:hr.id};
  await administration(admin,hierarchy);
  typeId=(await pool.query("INSERT INTO leave_types(code,name,default_days,requires_balance,auto_approve) VALUES($1,'Joint review test leave',100,true,false) RETURNING id",['JOINT'+randomUUID().slice(0,8)])).rows[0].id;
  const {rows:[policy]}=await pool.query('SELECT working_days FROM work_policies WHERE id=1');
  const holidays=new Set((await pool.query("SELECT day::text FROM holidays WHERE day BETWEEN '2031-01-01' AND '2031-12-31'")).rows.map(row=>row.day));
  let cursor=Date.parse('2031-01-01T12:00:00Z');
  async function request(){
   let date:string;
   do{cursor+=86400000;date=new Date(cursor).toISOString().slice(0,10);}while(!policy.working_days.includes(new Date(cursor).getUTCDay())||holidays.has(date));
   const result=await requestLeave(employee,{leaveTypeId:typeId,startsOn:date,endsOn:date,reason:'Private family appointment'});
   requests.push(result.id);return result;
  }
  async function stored(id:string){return (await pool.query('SELECT status,approver_id,hr_approver_id,decided_by,decision_source,decision_comment,decided_at FROM leave_requests WHERE id=$1',[id])).rows[0];}
  async function ledger(id:string){return (await pool.query('SELECT event,units FROM leave_ledger WHERE request_id=$1 ORDER BY event',[id])).rows;}

  await t.test('both assigned reviewers see the request and unassigned or self decisions are forbidden',async()=>{
   const r=await request();
   for(const reviewer of [manager,hr]){
    assert.ok((await workspace(reviewer)).leaveApprovals.some(row=>row.id===r.id));
    assert.ok((await notifications(reviewer)).items.some(row=>row.target_id===r.id&&row.kind==='approval'));
   }
   assert.ok(!(await workspace(otherHr)).leaveApprovals.some(row=>row.id===r.id));
   for(const actor of [otherHr,admin,{...employee,roles:['HR'] as Role[]}])await assert.rejects(reviewLeave(actor,{id:r.id,decision:'Approved'}),{status:403});
   await reviewLeave(hr,{id:r.id,decision:'Approved'});
   const saved=await stored(r.id);assert.equal(saved.approver_id,manager.id);assert.equal(saved.hr_approver_id,hr.id);assert.equal(saved.decided_by,hr.id);assert.ok(saved.decided_at);
   assert.deepEqual(await ledger(r.id),[{event:'Taken',units:-2}]);
   assert.equal((await employeeDetails(employee,employee.id,{year:2031})).requests.find(row=>row.id===r.id)?.approver_name,hr.display_name);
   const reportParams=new URLSearchParams({from:'2031-01-01',to:'2031-12-31',employee:employee.id});
   assert.equal((await leaveReports(admin,reportParams)).leaves.find(row=>row.id===r.id)?.approver,hr.display_name);
   const exported=await withLeaveReportExport(admin,reportParams,async source=>{const rows=[];for await(const batch of source.batches('leaves'))rows.push(...batch);return rows;});
   assert.equal(exported.find(row=>row.id===r.id)?.approver,hr.display_name);
   for(const reviewer of [manager,hr]){
    assert.ok(!(await workspace(reviewer)).leaveApprovals.some(row=>row.id===r.id));
    assert.ok(!(await notifications(reviewer)).items.some(row=>row.target_id===r.id&&row.kind==='approval'));
    await assert.rejects(reviewLeave(reviewer,{id:r.id,decision:'Cancelled',comment:'Too late'}),{status:409});
   }
  });

  await t.test('HR can reject or cancel pending requests with a reason; either outcome is final',async()=>{
   for(const decision of ['Declined','Cancelled'] as const){
    const r=await request();
    await assert.rejects(reviewLeave(hr,{id:r.id,decision,comment:'  '}),/reason/);
    await reviewLeave(hr,{id:r.id,decision,comment:'Dates need to be changed'});
    const saved=await stored(r.id);assert.equal(saved.status,decision);assert.equal(saved.decided_by,hr.id);assert.equal(saved.decision_comment,'Dates need to be changed');
    assert.deepEqual(await ledger(r.id),[]);
    await assert.rejects(reviewLeave(manager,{id:r.id,decision:'Approved'}),{status:409});
    for(const recipient of [employee,manager,hr])assert.ok((await notifications(recipient)).items.some(row=>row.target_id===r.id&&row.kind==='update'));
   }
   const r=await request();await reviewLeave(manager,{id:r.id,decision:'Cancelled',comment:'Reschedule requested'});
   assert.equal((await stored(r.id)).decided_by,manager.id);assert.deepEqual(await ledger(r.id),[]);
  });

  await t.test('competing decisions have one winner and at most one ledger debit',async()=>{
   for(const [managerDecision,hrDecision] of [['Approved','Approved'],['Approved','Declined'],['Approved','Cancelled'],['Cancelled','Approved']] as const){
    const r=await request();
    const outcomes=await Promise.allSettled([
     reviewLeave(manager,{id:r.id,decision:managerDecision,comment:'Manager decision'}),
     reviewLeave(hr,{id:r.id,decision:hrDecision,comment:'HR decision'}),
    ]);
    const winner=outcomes.findIndex(result=>result.status==='fulfilled');
    assert.equal(outcomes.filter(result=>result.status==='fulfilled').length,1);
    const loser=outcomes[1-winner];assert.equal(loser.status,'rejected');if(loser.status==='rejected')assert.equal(loser.reason.status,409);
    const saved=await stored(r.id);assert.equal(saved.status,winner===0?managerDecision:hrDecision);assert.equal(saved.decided_by,winner===0?manager.id:hr.id);
    assert.deepEqual(await ledger(r.id),saved.status==='Approved'?[{event:'Taken',units:-2}]:[]);
   }
  });

  await t.test('live database eligibility overrides stale actor roles',async()=>{
   const r=await request();
   await pool.query("UPDATE employees SET roles=ARRAY['Employee'] WHERE id=$1",[hr.id]);
   await assert.rejects(reviewLeave(hr,{id:r.id,decision:'Approved'}),{status:403});
   assert.ok(!(await workspace(hr)).leaveApprovals.some(row=>row.id===r.id));
   const notice=(await notifications(hr)).items.find(row=>row.target_id===r.id)!;
   assert.equal((await openNotification(hr,notice.id)).type,'retired');
   await pool.query("UPDATE employees SET roles=ARRAY['HR'] WHERE id=$1",[hr.id]);
   await pool.query("UPDATE employees SET employment_status='Inactive' WHERE id=$1",[manager.id]);
   await assert.rejects(reviewLeave(manager,{id:r.id,decision:'Approved'}),{status:403});
   assert.ok(!(await workspace(manager)).leaveApprovals.some(row=>row.id===r.id));
   await pool.query("UPDATE employees SET employment_status='Active' WHERE id=$1",[manager.id]);
   await reviewLeave(hr,{id:r.id,decision:'Cancelled',comment:'Eligibility check complete'});
  });

  await t.test('reassignment moves both pending reviewers and preserves completed decisions',async()=>{
   const finished=await request();await reviewLeave(hr,{id:finished.id,decision:'Approved'});
   const r=await request();const oldHrNotice=(await notifications(hr)).items.find(row=>row.target_id===r.id)!;
   await administration(admin,{...hierarchy,managerId:newManager.id,hrPartnerId:newHr.id});
   const pending=await stored(r.id);assert.equal(pending.approver_id,newManager.id);assert.equal(pending.hr_approver_id,newHr.id);
   const old=await stored(finished.id);assert.equal(old.approver_id,manager.id);assert.equal(old.hr_approver_id,hr.id);assert.equal(old.decided_by,hr.id);
   for(const reviewer of [manager,hr]){
    assert.ok(!(await workspace(reviewer)).leaveApprovals.some(row=>row.id===r.id));
    await assert.rejects(reviewLeave(reviewer,{id:r.id,decision:'Approved'}),{status:403});
    assert.ok(!(await notifications(reviewer)).items.some(row=>row.target_id===r.id&&row.kind==='approval'));
   }
   assert.equal((await openNotification(hr,oldHrNotice.id)).type,'retired');
   for(const reviewer of [newManager,newHr]){
    assert.ok((await workspace(reviewer)).leaveApprovals.some(row=>row.id===r.id));
    assert.ok((await notifications(reviewer)).items.some(row=>row.target_id===r.id&&row.kind==='approval'));
   }
   await reviewLeave(newHr,{id:r.id,decision:'Approved'});
   await administration(admin,hierarchy);
  });

  await t.test('reassignment and an old reviewer decision serialize on the employee',async()=>{
   const r=await request();
   const outcomes=await Promise.allSettled([
    administration(admin,{...hierarchy,managerId:newManager.id,hrPartnerId:newHr.id}),
    reviewLeave(hr,{id:r.id,decision:'Approved'}),
   ]);
   assert.equal(outcomes[0].status,'fulfilled');const saved=await stored(r.id);
   if(outcomes[1].status==='fulfilled'){
    assert.equal(saved.status,'Approved');assert.equal(saved.decided_by,hr.id);assert.equal(saved.approver_id,manager.id);assert.equal(saved.hr_approver_id,hr.id);
    assert.deepEqual(await ledger(r.id),[{event:'Taken',units:-2}]);
   }else{
    assert.equal(outcomes[1].reason.status,403);assert.equal(saved.status,'Pending');assert.equal(saved.hr_approver_id,newHr.id);
    await reviewLeave(newHr,{id:r.id,decision:'Cancelled',comment:'Reassignment race complete'});assert.deepEqual(await ledger(r.id),[]);
   }
   await administration(admin,hierarchy);
  });

  await t.test('one person assigned to both roles receives one notice and one decision',async()=>{
   await administration(admin,{...hierarchy,managerId:hr.id,hrPartnerId:hr.id});
   const r=await request();
   assert.equal((await notifications(hr)).items.filter(row=>row.target_id===r.id&&row.kind==='approval').length,1);
   await reviewLeave(hr,{id:r.id,decision:'Approved'});assert.deepEqual(await ledger(r.id),[{event:'Taken',units:-2}]);
   await administration(admin,hierarchy);
  });

  await t.test('employee cancellation still restores future approved leave once',async()=>{
   const r=await request();await reviewLeave(hr,{id:r.id,decision:'Approved'});
   const results=await Promise.allSettled([cancelLeave(employee,r.id),cancelLeave(employee,r.id)]);
   assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
   const saved=await stored(r.id);assert.equal(saved.status,'Cancelled');assert.equal(saved.decided_by,employee.id);assert.equal(saved.decision_source,'Manual');assert.ok(saved.decided_at);
   assert.deepEqual(await ledger(r.id),[{event:'Restored',units:2},{event:'Taken',units:-2}]);
   assert.equal((await employeeDetails(employee,employee.id,{year:2031})).requests.find(row=>row.id===r.id)?.approver_name,employee.display_name);
  });
 }finally{
  await pool.query('DELETE FROM mail_outbox WHERE recipient_id=ANY($1::uuid[])',[ids]);
  await pool.query('DELETE FROM leave_ledger WHERE employee_id=ANY($1::uuid[])',[ids]);
  await pool.query('DELETE FROM leave_requests WHERE employee_id=ANY($1::uuid[])',[ids]);
  await pool.query('DELETE FROM employee_hierarchy WHERE employee_id=ANY($1::uuid[])',[ids]);
  await pool.query('DELETE FROM audit_events WHERE actor_id=ANY($1::uuid[]) OR (entity_type=\'leave\' AND entity_id=ANY($2::text[]))',[ids,requests]);
  await pool.query('DELETE FROM employees WHERE id=ANY($1::uuid[])',[ids]);
  if(typeId)await pool.query('DELETE FROM leave_types WHERE id=$1',[typeId]);
  await pool.end();
 }
});
