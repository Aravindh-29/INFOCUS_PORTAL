import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pool,schema} from '../src/server/db.ts';
import {administration} from '../src/server/administration.ts';
import {configuration} from '../src/server/configuration.ts';
import {requestLeave,reviewLeave} from '../src/server/leaves.ts';
import {saveTimesheet} from '../src/server/timesheets.ts';
import {notifications,openNotification,markTargetOpened} from '../src/server/notifications.ts';
import {workspace} from '../src/server/workspace.ts';
import type {Actor,Role} from '../src/domain/rules.ts';
if(schema!=='infocus_portal_test')throw Error('Notification tests require the isolated test schema.');

test('notifications persist until their recipient opens the related record',async t=>{
 const ids:string[]=[];
 let leaveTypeId:string|undefined;
 async function user(role:Role):Promise<Actor>{const id=randomUUID();ids.push(id);await pool.query("INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles) VALUES($1,$2,$3,$4,$5,'local',$6)",[id,randomUUID(),randomUUID(),'NOTIFY '+role,id+'@test.invalid',[role]]);return {id,display_name:'NOTIFY '+role,email:id+'@test.invalid',roles:[role],department:'',job_title:'',location:''};}
 try{
  const admin=await user('Admin'),manager=await user('Approver'),hr=await user('HR'),employee=await user('Employee'),other=await user('Employee');
  const {id:annual}=await configuration(admin,{action:'leaveType',name:'Notification annual leave',active:true,defaultDays:10});
  leaveTypeId=annual;
  const hierarchy={action:'hierarchy',employeeId:employee.id,managerId:manager.id,hrPartnerId:hr.id};
  await t.test('hierarchy starts undefined and an Admin must assign a Manager and HR Manager',async()=>{
   assert.deepEqual((await workspace(employee)).hierarchy,[]);
   await assert.rejects(requestLeave(employee,{leaveTypeId:annual,startsOn:'2027-04-05',endsOn:'2027-04-05',reason:'Hierarchy verification'}),/set your Manager and HR Manager/);
   await assert.rejects(administration(hr,hierarchy),{status:403});
   await assert.rejects(administration(admin,{...hierarchy,managerId:other.id}),/approval permission/);
   await assert.rejects(administration(admin,{...hierarchy,hrPartnerId:admin.id}),/HR role/);
   await administration(admin,hierarchy);
   const [relation]=(await workspace(employee)).hierarchy;
   assert.equal(relation.defined,true);
   assert.equal(relation.manager_id,manager.id);
   assert.equal(relation.hr_partner_id,hr.id);
  });
  await t.test('staffing updates are private to the employee',async()=>{
   assert.equal((await notifications(employee)).count,1);assert.equal((await notifications(other)).count,0);
   await markTargetOpened(employee,{targetType:'profile',targetId:employee.id});assert.equal((await notifications(employee)).count,0);
  });
  const leave=await requestLeave(employee,{leaveTypeId:annual,startsOn:'2027-04-05',endsOn:'2027-04-05',reason:'Notification verification'});
  const leaveNotice=(await notifications(manager)).items.find(n=>n.target_id===leave.id)!;
  await t.test('listing and another user cannot clear a request; opening never approves it',async()=>{
   assert.ok(leaveNotice);assert.ok((await notifications(manager)).items.some(n=>n.id===leaveNotice.id));
   await assert.rejects(openNotification(other,leaveNotice.id),{status:404});
   await markTargetOpened(other,{targetType:'leave',targetId:leave.id});assert.ok((await notifications(manager)).items.some(n=>n.id===leaveNotice.id));
   const target=await openNotification(manager,leaveNotice.id);assert.equal(target.type,'leave');assert.equal((target.leave as {employee_email:string}).employee_email,employee.email);
   assert.equal((await pool.query('SELECT status FROM leave_requests WHERE id=$1',[leave.id])).rows[0].status,'Pending');
   assert.equal((await notifications(manager)).items.some(n=>n.id===leaveNotice.id),false);
  });
  await t.test('both assigned reviewers keep pending requests in their inbox after opening the notification',async()=>{
   const [managerView,adminView,hrView,employeeView]=await Promise.all([workspace(manager),workspace(admin),workspace(hr),workspace(employee)]);
   assert.deepEqual(managerView.leaveApprovals.map(request=>request.id),[leave.id]);
   assert.equal(managerView.leaveApprovals[0].employee_email,employee.email);
   assert.ok(!adminView.leaveRequests.some(request=>request.id===leave.id));
   assert.ok(!adminView.leaveApprovals.some(request=>request.id===leave.id));
   assert.ok(hrView.leaveApprovals.some(request=>request.id===leave.id));
   assert.deepEqual(employeeView.leaveApprovals,[]);
   await assert.rejects(reviewLeave(admin,{id:leave.id,decision:'Approved'}),{status:403});
  });
  await t.test('approval decisions notify the employee and normal page opening clears them',async()=>{
   await reviewLeave(manager,{id:leave.id,decision:'Approved'});
   assert.deepEqual((await workspace(manager)).leaveApprovals,[]);
   assert.ok((await notifications(employee)).items.some(n=>n.target_id===leave.id&&n.title==='Leave request approved'));
   await markTargetOpened(employee,{targetType:'leave',targetId:leave.id});assert.equal((await notifications(employee)).count,0);
  });
  await t.test('changing Manager transfers pending leave and preserves completed decisions',async()=>{
   const pending=await requestLeave(employee,{leaveTypeId:annual,startsOn:'2027-04-06',endsOn:'2027-04-06',reason:'Manager change verification'});
   await administration(admin,{...hierarchy,managerId:admin.id});
   assert.ok((await workspace(admin)).leaveApprovals.some(request=>request.id===pending.id));
   assert.deepEqual((await workspace(manager)).leaveApprovals,[]);
   assert.ok((await notifications(admin)).items.some(item=>item.target_id===pending.id));
   await assert.rejects(reviewLeave(manager,{id:pending.id,decision:'Approved'}),{status:403});
   assert.equal((await pool.query('SELECT approver_id FROM leave_requests WHERE id=$1',[leave.id])).rows[0].approver_id,manager.id);
  });
  const entries=['2027-05-03','2027-05-04','2027-05-05','2027-05-06','2027-05-07'].map(date=>({assignmentId:null,activityCode:'meetings',date,minutes:480,workLocation:'Office',activity:'Meetings'}));
  await t.test('saving timesheets generates no approval notifications',async t=>{
   t.mock.timers.enable({apis:['Date'],now:new Date('2027-05-31T12:00:00Z')});
   const [managerCount,employeeCount]=await Promise.all([notifications(manager),notifications(employee)]);
   const saved=await saveTimesheet(employee,{weekStart:'2027-05-03',version:0,entries});
   assert.equal(saved.status,'Saved');
   assert.equal((await notifications(manager)).count,managerCount.count);
   assert.equal((await notifications(employee)).count,employeeCount.count);
  });
  await t.test('unread pagination retains every notification',async()=>{
   for(let i=0;i<45;i++)await pool.query("INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message) VALUES($1,$2,'update','profile',$1,'Test update','Private test update')",[other.id,randomUUID()]);
   const first=await notifications(other),next=await notifications(other,40);assert.equal(first.count,45);assert.equal(first.items.length,40);assert.equal(first.hasMore,true);assert.equal(next.items.length,5);assert.equal(next.hasMore,false);
   assert.equal(new Set([...first.items,...next.items].map(n=>n.id)).size,45);
  });
 }finally{
  await pool.query('DELETE FROM wfh_approvers WHERE employee_id=ANY($1::uuid[]) OR approver_id=ANY($1::uuid[])',[ids]);
  await pool.query('DELETE FROM leave_ledger WHERE employee_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM leave_requests WHERE employee_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM timesheets WHERE employee_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM employee_hierarchy WHERE employee_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM audit_events WHERE actor_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM employees WHERE id=ANY($1::uuid[])',[ids]);if(leaveTypeId)await pool.query('DELETE FROM leave_types WHERE id=$1',[leaveTypeId]);await pool.end();
 }
});
