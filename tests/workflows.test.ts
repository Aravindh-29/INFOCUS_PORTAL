import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pool,schema} from '../src/server/db.ts';
import {workspace} from '../src/server/workspace.ts';
import {reports} from '../src/server/reports.ts';
import {administration} from '../src/server/administration.ts';
import {configuration} from '../src/server/configuration.ts';
import {getTimesheet,saveTimesheet} from '../src/server/timesheets.ts';
import {requestLeave,reviewLeave,cancelLeave,balances} from '../src/server/leaves.ts';
import type {Actor,Role} from '../src/domain/rules.ts';
if(schema!=='infocus_portal_test')throw Error('Integration tests must use DATABASE_SCHEMA=infocus_portal_test. Production records will not be cleared.');
test('database-backed authorisation, timesheets and leave workflow',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-10T12:00:00Z')});
 const publicCount=Number((await pool.query("SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")).rows[0].count);
 async function user(role:Role):Promise<Actor>{const id=randomUUID();await pool.query("INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles) VALUES($1,$2,$3,$4,$5,'local',$6)",[id,randomUUID(),randomUUID(),'TEST '+role,id+'@test.invalid',[role]]);return {id,display_name:'TEST '+role,email:id+'@test.invalid',roles:[role],department:'',job_title:'',location:''}}
 const admin=await user('Admin'),hr=await user('HR'),employee=await user('Employee'),other=await user('Employee');
 const company=await administration(admin,{action:'company',name:'TEST client '+randomUUID()});
 const p1=await administration(admin,{action:'project',companyId:company.id,code:'T'+randomUUID().slice(0,8),name:'TEST Cloud'}),p2=await administration(admin,{action:'project',companyId:company.id,code:'T'+randomUUID().slice(0,8),name:'TEST Workplace'});
 const a1=await administration(admin,{action:'assignment',employeeId:employee.id,projectId:p1.id,approverId:admin.id,startsOn:'2026-01-01'}),a2=await administration(admin,{action:'assignment',employeeId:employee.id,projectId:p2.id,approverId:hr.id,startsOn:'2026-01-01'});
 const leaveType={action:'leaveType',name:'Workflow annual leave',active:true,defaultDays:5};
 const {id:annual}=await configuration(admin,leaveType);
 await administration(admin,{action:'hierarchy',employeeId:employee.id,managerId:hr.id,hrPartnerId:hr.id});
 const dates=['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04'];
 const entries=dates.flatMap(date=>[{assignmentId:a1.id,date,minutes:300,workLocation:'Home',activity:'Cloud deployment'},{assignmentId:a2.id,date,minutes:180,workLocation:'Home',activity:'Workplace rollout'}]);
 await t.test('employees cannot configure projects or inspect colleagues',async()=>{await assert.rejects(administration(employee,{action:'company',name:'No'}),{status:403});await assert.rejects(getTimesheet(other,'2026-11-30',employee.id),{status:403});});
 await t.test('saved hours persist with calendar dates and stale versions fail',async()=>{await saveTimesheet(employee,{weekStart:dates[0],version:0,notes:'Saved week',entries});const sheet=await getTimesheet(employee,dates[0]);assert.equal(sheet.entries.length,10);assert.equal(sheet.entries[0].work_date,dates[0]);await assert.rejects(saveTimesheet(employee,{weekStart:dates[0],version:0,entries}),{status:409});await assert.rejects(saveTimesheet(other,{weekStart:dates[0],version:0,entries}),{status:403});});
 await t.test('workforce trends group saved hours by project across the full filtered period',async()=>{
  const daily=await reports(hr,new URLSearchParams({from:dates[0],to:'2026-12-05',employee:employee.id,pageSize:'1'}));
  assert.equal(daily.rows.length,1);
  assert.equal(daily.trendUnit,'day');
  assert.deepEqual(daily.trend.map(point=>point.hours),[8,8,8,8,8,0]);
  assert.equal(daily.trendByProject.length,2);
  for(const [id,hours] of [[p1.id,5],[p2.id,3]] as const){
   assert.deepEqual(daily.trendByProject.find(series=>series.id===id)?.points.slice().sort((a,b)=>a.date.localeCompare(b.date)),
    dates.map(date=>({date,hours})));
  }

  const monthly=await reports(admin,new URLSearchParams({from:'2026-11-01',to:'2027-01-31',employee:employee.id,project:p2.id}));
  assert.equal(monthly.trendUnit,'month');
  assert.deepEqual(monthly.trendByProject.map(series=>series.id),[p2.id]);
  assert.deepEqual(monthly.trend.map(point=>point.hours),[3,12,0]);
  assert.deepEqual(monthly.trendByProject[0].points.slice().sort((a,b)=>a.date.localeCompare(b.date)),
   [{date:'2026-11-01',hours:3},{date:'2026-12-01',hours:12}]);
 });
 await t.test('an incomplete week is recorded immediately without an approval request',async()=>{
  const sheet=await getTimesheet(employee,dates[0]);
  const saved=await saveTimesheet(employee,{weekStart:dates[0],version:sheet.sheet.version,entries:entries.slice(0,2)});
  assert.equal(saved.status,'Saved');
  assert.equal((await pool.query('SELECT 1 FROM timesheet_approvals WHERE timesheet_id=$1',[saved.id])).rowCount,0);
  assert.equal((await getTimesheet(employee,dates[0])).entries.reduce((total,entry)=>total+entry.minutes,0),480);
 });
 await t.test('a Thursday project assignment allows non-project backfill on Wednesday',async()=>{
  const weekStart='2026-12-07',wednesday='2026-12-09',thursday='2026-12-10';
  const meeting={assignmentId:null,activityCode:'meetings',minutes:480,workLocation:'Office',activity:'Internal meetings'};
  const prior=[{...meeting,date:weekStart},{...meeting,date:'2026-12-08'}];
  await saveTimesheet(other,{weekStart,version:0,entries:prior});
  const assignment=await administration(admin,{action:'assignment',employeeId:other.id,projectId:p1.id,startsOn:thursday});
  const before=await getTimesheet(other,weekStart);
  const week={weekStart,version:before.sheet.version};
  const projectWork={assignmentId:assignment.id,minutes:480,workLocation:'Office',activity:'Project work'};
  await assert.rejects(saveTimesheet(other,{...week,entries:[...prior,{...projectWork,date:wednesday}]}),/not assigned to you on that date/);
  await saveTimesheet(other,{...week,entries:[...prior,{...meeting,date:wednesday,minutes:300},{...meeting,date:wednesday,activityCode:'training',activity:'Learning & training',minutes:180},{...projectWork,date:thursday}]});
  const after=await getTimesheet(other,weekStart);
  assert.deepEqual(after.entries.filter(e=>e.work_date<wednesday).map(e=>[e.work_date,e.activity_code,e.minutes]),prior.map(e=>[e.date,e.activityCode,e.minutes]));
  assert.deepEqual(after.entries.filter(e=>e.work_date===wednesday).map(e=>[e.activity_code,e.assignment_id,e.minutes]).sort(),[['meetings',null,300],['training',null,180]]);
  assert.equal(after.entries.find(e=>e.work_date===thursday)?.assignment_id,assignment.id);
 });
 await t.test('approved full-day leave blocks non-project and project entries',async()=>{
  const weekStart='2026-11-23',date='2026-11-25';
  const request=await requestLeave(employee,{leaveTypeId:annual,startsOn:date,endsOn:date,reason:'Day off'});
  await reviewLeave(hr,{id:request.id,decision:'Approved'});
  const work={date,minutes:60,workLocation:'Office'};
  for(const entry of [
   {...work,assignmentId:null,activityCode:'meetings',activity:'Internal meetings'},
   {...work,assignmentId:a1.id,activity:'Project work'},
  ]){
   await assert.rejects(saveTimesheet(employee,{weekStart,version:0,entries:[entry]}),/approved full-day leave/);
  }
  assert.equal((await getTimesheet(employee,weekStart)).entries.length,0);
 });
 let leaveId='';
 await t.test('pending leave reserves balance and requires the assigned approver',async()=>{const result=await requestLeave(employee,{leaveTypeId:annual,startsOn:'2027-01-04',endsOn:'2027-01-05',reason:'Family visit'});leaveId=result.id;const b=(await balances(employee.id,2027)).find(b=>b.id===annual);assert.equal(b.pending_units,4);assert.equal(b.available_units,6);await assert.rejects(requestLeave(employee,{leaveTypeId:annual,startsOn:'2027-01-04',endsOn:'2027-01-04',reason:'Duplicate'}),{status:409});await assert.rejects(reviewLeave(admin,{id:leaveId,decision:'Approved'}),{status:403});await reviewLeave(hr,{id:leaveId,decision:'Approved'});await assert.rejects(reviewLeave(hr,{id:leaveId,decision:'Approved'}),{status:409});assert.equal((await balances(employee.id,2027)).find(b=>b.id===annual).used_units,4);});
 await t.test('future approved cancellation restores the balance exactly once',async()=>{await cancelLeave(employee,leaveId);assert.equal((await balances(employee.id,2027)).find(b=>b.id===annual).available_units,10);await assert.rejects(cancelLeave(employee,leaveId),{status:409});});
 await t.test('future effort is locked until the configured local date',async()=>{
  t.mock.timers.setTime(Date.parse('2026-11-30T16:05:00Z'));
  const weekStart='2026-11-30';
  const entry={assignmentId:null,activityCode:'training',date:'2026-12-01',minutes:60,workLocation:'Home',activity:'Training'};
  const future={...entry,date:'2026-12-02'};
  await assert.rejects(saveTimesheet(other,{weekStart,version:0,entries:[entry,future]}),/today or an earlier date/);
  const saved=await saveTimesheet(other,{weekStart,version:0,entries:[entry]});
  const {rows:[legacy]}=await pool.query(
   "INSERT INTO time_entries(timesheet_id,work_date,minutes,work_location,activity,activity_code) VALUES($1,$2,$3,'Home','Training','training') RETURNING id",
   [saved.id,future.date,future.minutes],
  );
  let sheet=await getTimesheet(other,weekStart);
  await assert.rejects(saveTimesheet(other,{weekStart,version:sheet.sheet.version,entries:[entry,{...future,minutes:90}]}),/today or an earlier date/);
  await saveTimesheet(other,{weekStart,version:sheet.sheet.version,entries:[{...entry,minutes:75}]});
  sheet=await getTimesheet(other,weekStart);
  assert.equal(sheet.entries.find(row=>row.work_date===future.date)?.id,legacy.id);
  t.mock.timers.setTime(Date.parse('2026-12-01T16:05:00Z'));
  await saveTimesheet(other,{weekStart,version:sheet.sheet.version,entries:[{...entry,minutes:75},{...future,minutes:90}]});
  assert.equal((await getTimesheet(other,weekStart)).entries.find(row=>row.work_date===future.date)?.minutes,90);
 });
 t.mock.timers.setTime(Date.parse('2027-08-31T12:00:00Z'));
 await t.test('concurrent requests cannot overbook an entitlement',async()=>{await configuration(admin,{...leaveType,id:annual,defaultDays:1});const results=await Promise.allSettled([requestLeave(employee,{leaveTypeId:annual,startsOn:'2027-02-01',endsOn:'2027-02-01',reason:'First break'}),requestLeave(employee,{leaveTypeId:annual,startsOn:'2027-02-02',endsOn:'2027-02-02',reason:'Second break'})]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal((await balances(employee.id,2027)).find(b=>b.id===annual).available_units,0);});
 await t.test('approved half-day leave limits the hours remaining that day',async()=>{await configuration(admin,{...leaveType,id:annual});const half=await requestLeave(employee,{leaveTypeId:annual,startsOn:'2027-03-01',endsOn:'2027-03-01',halfDay:true,period:'AM',reason:'Morning appointment'});await reviewLeave(hr,{id:half.id,decision:'Approved'});await assert.rejects(saveTimesheet(employee,{weekStart:'2027-03-01',version:0,entries:[{assignmentId:a1.id,date:'2027-03-01',minutes:300,workLocation:'Home',activity:'Conflict'}]}));await saveTimesheet(employee,{weekStart:'2027-03-01',version:0,entries:[{assignmentId:a1.id,date:'2027-03-01',minutes:240,workLocation:'Home',activity:'Afternoon work'}]});});
 await t.test('Managers can review each other’s requests and self-approval is rejected',async()=>{
  const hrPartner=await user('HR');
  await administration(admin,{action:'hierarchy',employeeId:admin.id,managerId:hr.id,hrPartnerId:hrPartner.id});
  await administration(admin,{action:'hierarchy',employeeId:hr.id,managerId:admin.id,hrPartnerId:hrPartner.id});
  assert.equal((await workspace(admin)).hierarchy.find(item=>item.employee_id===admin.id)?.defined,true);
  assert.equal((await workspace(hr)).hierarchy.find(item=>item.employee_id===hr.id)?.defined,true);
  await assert.rejects(administration(admin,{action:'hierarchy',employeeId:hr.id,managerId:hr.id,hrPartnerId:hrPartner.id}),/cannot approve their own requests/);
  const request={leaveTypeId:annual,startsOn:'2027-02-08',endsOn:'2027-02-08',reason:'Manager approval verification'};
  const adminsLeave=await requestLeave(admin,request),hrsLeave=await requestLeave(hr,request);
  await reviewLeave(hr,{id:adminsLeave.id,decision:'Approved'});
  await reviewLeave(admin,{id:hrsLeave.id,decision:'Approved'});
  assert.equal(Number((await pool.query("SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")).rows[0].count),publicCount);
  assert.ok((await pool.query('SELECT id FROM audit_events WHERE actor_id=$1',[employee.id])).rowCount!>0);
 });
 await t.test('internal hours persist and remain editable',async()=>{
  const days=['2027-04-05','2027-04-06','2027-04-07','2027-04-08','2027-04-09'];
  const internal=days.map(date=>({assignmentId:null,activityCode:'training',date,minutes:480,workLocation:'Office',activity:'Learning & training'}));
  await saveTimesheet(employee,{weekStart:days[0],version:0,entries:internal});
  let s=await getTimesheet(employee,days[0]);assert.equal(s.entries.length,5);assert.equal(s.entries[0].activity_code,'training');assert.equal(s.entries[0].assignment_id,null);
  const edited=days.flatMap(date=>[{...internal[0],date,minutes:300},{...internal[0],date,minutes:120,activityCode:'meetings',activity:'Internal meetings'},{...internal[0],date,minutes:60,activityCode:'others',activity:'Others'}]);
  await saveTimesheet(employee,{weekStart:days[0],version:s.sheet.version,entries:edited});
  s=await getTimesheet(employee,days[0]);assert.equal(s.entries.length,15);assert.equal(s.entries.filter(e=>e.activity_code==='others').length,5);assert.equal(s.entries.reduce((n,e)=>n+e.minutes,0),2400);
  await assert.rejects(saveTimesheet(employee,{weekStart:days[0],version:s.sheet.version,entries:[{...internal[0],activityCode:'unsupported'}]}));
 });
 await t.test('internal hours obey leave limits and can be saved without a manager',async()=>{
  const entry={assignmentId:null,activityCode:'training',date:'2027-03-01',minutes:300,workLocation:'Office',activity:'Training'};
  const existing=await getTimesheet(employee,entry.date);await assert.rejects(saveTimesheet(employee,{weekStart:entry.date,version:existing.sheet.version,entries:[entry]}));
  const saved=await saveTimesheet(other,{weekStart:'2027-04-12',version:0,entries:[{...entry,date:'2027-04-12',minutes:480}]});
  assert.equal(saved.status,'Saved');
 });
 await t.test('Saturday and Sunday project efforts persist and count in saved weekly totals',async()=>{
  const weekdays=['2027-05-03','2027-05-04','2027-05-05','2027-05-06','2027-05-07'];
  const entries=weekdays.map(date=>({assignmentId:a1.id,date,minutes:480,workLocation:'Home',activity:'Project delivery'}));
  entries.push({assignmentId:a1.id,date:'2027-05-08',minutes:120,workLocation:'Home',activity:'Weekend delivery'},{assignmentId:a1.id,date:'2027-05-09',minutes:120,workLocation:'Home',activity:'Weekend delivery'});
  await saveTimesheet(employee,{weekStart:weekdays[0],version:0,entries});
  const s=await getTimesheet(employee,weekdays[0]);assert.equal(s.entries.length,7);assert.equal(s.entries.reduce((n,e)=>n+e.minutes,0),2640);
  const weeklyReport=await reports(hr,new URLSearchParams({from:s.days[0],to:s.days[6],employee:employee.id}));
  assert.equal(weeklyReport.summary.hours,44);
 });
 await t.test('24 hours is a combined day cap even when legacy policy sets lower limits',async()=>{
  const date='2027-08-07',weekStart='2027-08-02';
  const entry={date,workLocation:'Home',activity:'Weekend verification'};
  const entries=[{...entry,assignmentId:a1.id,minutes:721},{...entry,assignmentId:a2.id,minutes:719}];
  await assert.rejects(saveTimesheet(employee,{weekStart,version:0,entries:[entries[0],{...entries[1],minutes:720}]}),/cannot exceed 24 hours/);
  const previous=(await pool.query('SELECT enforce_max_hours,max_daily_minutes,max_weekly_minutes FROM work_policies WHERE id=1')).rows[0];
  await pool.query('UPDATE work_policies SET enforce_max_hours=true,max_daily_minutes=480,max_weekly_minutes=2400 WHERE id=1');
  try{
   await saveTimesheet(employee,{weekStart,version:0,entries});
  }finally{
   await pool.query('UPDATE work_policies SET enforce_max_hours=$1,max_daily_minutes=$2,max_weekly_minutes=$3 WHERE id=1',[previous.enforce_max_hours,previous.max_daily_minutes,previous.max_weekly_minutes]);
  }
  const result=await getTimesheet(employee,weekStart);
  assert.equal(result.sheet.status,'Saved');
  assert.deepEqual(result.entries.map(e=>e.minutes).sort(),[719,721]);
 });
 await configuration(admin,{action:'removeLeaveType',id:annual});
 await pool.end();
});






