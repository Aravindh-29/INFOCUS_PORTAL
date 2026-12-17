import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import ExcelJS from 'exceljs';
import {pool,schema} from '../src/server/db.ts';
import {administration} from '../src/server/administration.ts';
import {configuration,auditLog} from '../src/server/configuration.ts';
import {projectMemberHours,reports} from '../src/server/reports.ts';
import {leaveReports} from '../src/server/leave-reports.ts';
import {exportWorkbook} from '../src/server/export.ts';
import {runAutoApprovals} from '../src/server/automation.ts';
import {getTimesheet,saveTimesheet} from '../src/server/timesheets.ts';
import {requestLeave,reviewLeave,balances} from '../src/server/leaves.ts';
import {workspace} from '../src/server/workspace.ts';
import {effortSnapshot} from '../src/server/effort-snapshot.ts';
import {liveObservation} from '../src/domain/effort-observation.ts';
import {hashPassword,verifyPassword} from '../src/server/password.ts';
import {localToday} from '../src/domain/policy.ts';
import {mondayOf} from '../src/domain/rules.ts';
import type {Workspace} from '../src/components/portal/types.ts';
import type {Actor,Role} from '../src/domain/rules.ts';
if(schema!=='infocus_portal_test')throw Error('Completion tests require the isolated test schema.');
function body(p:Record<string,any>,changes:Record<string,unknown>={}){return {action:'policy',version:p.version,dailyMinutes:p.daily_minutes,maxDailyMinutes:p.max_daily_minutes,maxWeeklyMinutes:p.max_weekly_minutes,timezone:p.timezone,workStart:p.work_start.slice(0,5),workEnd:p.work_end.slice(0,5),workingDays:p.working_days,weekendEntryEnabled:p.weekend_entry_enabled,enforceExpectedHours:p.enforce_expected_hours,enforceMaxHours:p.enforce_max_hours,autoApproveTime:p.auto_approve_time,autoApproveLeave:p.auto_approve_leave,autoApproveAfterHours:p.auto_approve_after_hours,allowReopenApproved:p.allow_reopen_approved,defaultLocation:p.default_location,defaultLandingPage:p.default_landing_page,...changes}}
test('completed portal configuration, automation, reporting and live data',async t=>{
 const original=(await pool.query('SELECT * FROM work_policies WHERE id=1')).rows[0];
 async function user(role:Role){const id=randomUUID();await pool.query("INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles) VALUES($1,$2,$3,$4,$5,'local',$6)",[id,randomUUID(),randomUUID(),'COMPLETE '+role,id+'@test.invalid',[role]]);return {id,display_name:'COMPLETE '+role,email:id+'@test.invalid',roles:[role],department:'',job_title:'',location:''} satisfies Actor}
 const admin=await user('Admin'),hr=await user('HR'),employee=await user('Employee');const policy=async()=>(await pool.query('SELECT * FROM work_policies WHERE id=1')).rows[0];
 try{
 const company=await administration(hr,{action:'company',name:'COMPLETE '+randomUUID()}),project=await administration(admin,{action:'project',companyId:company.id,name:'Delivery',code:'C'+randomUUID().slice(0,8)}),assignment=await administration(admin,{action:'assignment',employeeId:employee.id,projectId:project.id,approverId:admin.id,startsOn:'2026-01-01'});
 await administration(admin,{action:'hierarchy',employeeId:employee.id,managerId:hr.id,hrPartnerId:hr.id});
 await t.test('Admin-only configuration and HR management permissions',async()=>{await assert.rejects(configuration(hr,body(await policy())),{status:403});await assert.rejects(administration(employee,{action:'company',name:'No access'}),{status:403});await assert.rejects(auditLog(hr),{status:403});await assert.rejects(configuration(admin,body(await policy(),{timezone:'Invalid/Timezone'})));await assert.rejects(configuration(admin,body(await policy(),{version:-1})),{status:409});});
 await t.test('configured optional days and required hour checks are enforced by the server',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2027-06-30T12:00:00Z')});
  await configuration(admin,body(await policy(),{weekendEntryEnabled:false,enforceExpectedHours:false}));
  const base={assignmentId:assignment.id,date:'2027-06-12',minutes:60,workLocation:'Home',activity:'Delivery'};
  await assert.rejects(saveTimesheet(employee,{weekStart:'2027-06-07',version:0,entries:[base]}));
  await saveTimesheet(employee,{weekStart:'2027-06-07',version:0,entries:[{...base,date:'2027-06-07'}]});
  await configuration(admin,body(await policy(),{weekendEntryEnabled:true,enforceExpectedHours:true}));
  await saveTimesheet(employee,{weekStart:'2027-06-14',version:0,entries:[{...base,date:'2027-06-14'}]});
 });
 await t.test('saved timesheets count immediately while leave automation is enabled',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2027-08-31T12:00:00Z')});
  await configuration(admin,body(await policy(),{autoApproveTime:true,autoApproveLeave:true,autoApproveAfterHours:1}));
  const days=['2027-08-02','2027-08-03','2027-08-04','2027-08-05','2027-08-06'],entries=days.map(date=>({assignmentId:assignment.id,date,minutes:480,workLocation:'Office',activity:'Delivery'}));
  const saved=await saveTimesheet(employee,{weekStart:days[0],version:0,entries});
  assert.equal(saved.status,'Saved');
  assert.equal((await pool.query('SELECT 1 FROM timesheet_approvals WHERE timesheet_id=$1',[saved.id])).rowCount,0);
 });
 await t.test('automatic leave approval updates the ledger exactly once',async()=>{
  const {id}=await configuration(admin,{action:'leaveType',name:'Annual automation test',active:true,defaultDays:10});
  await configuration(admin,{action:'leaveApprovalRule',id,enabled:true,waitHours:1});
  try{
   const leave=await requestLeave(employee,{leaveTypeId:id,startsOn:'2027-09-06',endsOn:'2027-09-07',reason:'Annual break'});
   await pool.query("UPDATE leave_requests SET created_at=now()-interval '2 hours' WHERE id=$1",[leave.id]);
   await runAutoApprovals();
   await runAutoApprovals();
   const row=(await pool.query('SELECT status,decision_source FROM leave_requests WHERE id=$1',[leave.id])).rows[0];
   assert.deepEqual(row,{status:'Approved',decision_source:'Automatic'});
   assert.equal((await balances(employee.id,2027)).find(balance=>balance.id===id).used_units,4);
   assert.equal((await pool.query('SELECT count(*)::int AS n FROM leave_ledger WHERE request_id=$1',[leave.id])).rows[0].n,1);
  }finally{
   await configuration(admin,{action:'removeLeaveType',id});
  }
 });
 await t.test('leave types control immediate, delayed and manual approval independently',async()=>{
  const details={action:'leaveType',active:true,defaultDays:4};
  const instantType={...details,name:'Immediate test'};
  const delayedType={...details,name:'Delayed test'};
  const {id:immediate}=await configuration(admin,instantType);
  const {id:delayed}=await configuration(admin,delayedType);
  const setRule=(id:string,enabled:boolean,waitHours:number)=>configuration(admin,{action:'leaveApprovalRule',id,enabled,waitHours});
  await assert.rejects(configuration(hr,{action:'leaveApprovalRule',id:immediate,enabled:true,waitHours:0}),{status:403});
  await setRule(immediate,true,0);
  await setRule(delayed,true,72);
  const submit=(leaveTypeId:string,date:string)=>requestLeave(employee,{leaveTypeId,startsOn:date,endsOn:date,reason:'Leave policy test'});
  const requestStatus=async(id:string)=>(await pool.query('SELECT status,decision_source FROM leave_requests WHERE id=$1',[id])).rows[0];
  const automatic=await submit(immediate,'2027-10-04');
  assert.equal(automatic.status,'Approved');
  assert.deepEqual(await requestStatus(automatic.id),{status:'Approved',decision_source:'Automatic'});
  assert.equal((await balances(employee.id,2027)).find(balance=>balance.id===immediate)?.available_units,6);
  const notifications=(await pool.query('SELECT recipient_id,kind FROM notifications WHERE target_id=$1',[automatic.id])).rows;
  assert.deepEqual(new Set(notifications.map(row=>row.recipient_id)),new Set([employee.id,hr.id]));
  assert.ok(notifications.every(row=>row.kind==='update'));

  const waiting=await submit(delayed,'2027-10-05');
  assert.equal(waiting.status,'Pending');
  await pool.query("UPDATE leave_requests SET created_at=now()-interval '71 hours' WHERE id=$1",[waiting.id]);
  await runAutoApprovals();
  assert.equal((await requestStatus(waiting.id)).status,'Pending');
  await pool.query("UPDATE leave_requests SET created_at=now()-interval '73 hours' WHERE id=$1",[waiting.id]);
  await setRule(delayed,false,72);
  await runAutoApprovals();
  assert.equal((await requestStatus(waiting.id)).status,'Pending');
  await setRule(delayed,true,72);
  await runAutoApprovals();
  assert.deepEqual(await requestStatus(waiting.id),{status:'Approved',decision_source:'Automatic'});

  const forHistory=await submit(delayed,'2027-10-06');
  await configuration(admin,{...delayedType,id:delayed,active:false});
  await assert.rejects(submit(delayed,'2027-10-07'),/active leave type/);
  await configuration(admin,{...delayedType,id:delayed,active:true});
  await configuration(admin,{action:'removeLeaveType',id:delayed});
  await assert.rejects(submit(delayed,'2027-10-07'),/active leave type/);
  await reviewLeave(hr,{id:forHistory.id,decision:'Approved'});
  assert.deepEqual(await requestStatus(forHistory.id),{status:'Approved',decision_source:'Manual'});
  assert.ok(!(await balances(employee.id,2027)).some(balance=>balance.id===delayed));
  await configuration(admin,{action:'removeLeaveType',id:immediate});
 });
 await t.test('one company allowance applies to everyone, including employees with legacy grants',async()=>{
  const other=await user('Employee');
  const leaveType={action:'leaveType',name:'Shared allowance test',active:true,defaultDays:3};
  const {id}=await configuration(admin,leaveType);
  await pool.query('INSERT INTO leave_entitlements(employee_id,leave_type_id,year,entitled_units) VALUES($1,$2,2027,36)',[employee.id,id]);
  const allowance=async(person:Actor)=>(await balances(person.id,2027)).find(balance=>balance.id===id);
  assert.equal((await allowance(employee)).entitled_units,6);
  assert.equal((await allowance(other)).entitled_units,6);
  await configuration(admin,{...leaveType,id,defaultDays:1});
  await requestLeave(employee,{leaveTypeId:id,startsOn:'2027-10-11',endsOn:'2027-10-11',reason:'Shared allowance test'});
  assert.equal((await allowance(employee)).available_units,0);
  assert.equal((await allowance(other)).available_units,2);
  await assert.rejects(requestLeave(employee,{leaveTypeId:id,startsOn:'2027-10-12',endsOn:'2027-10-12',reason:'Exceeds the company allowance'}),/exceeds your available balance/);
  await configuration(admin,{...leaveType,id,defaultDays:2.5});
  assert.equal((await allowance(employee)).available_units,3);
  assert.equal((await allowance(other)).available_units,5);
  await assert.rejects(administration(admin,{action:'entitlement',employeeId:employee.id,leaveTypeId:id,year:2027,days:18}),/Unknown administrative action/);
  await configuration(admin,{action:'removeLeaveType',id});
 });
 await t.test('company holidays are managed in Admin Configuration',async()=>{
  const holiday={action:'holiday',day:'2199-01-07',name:'Configuration holiday test'};
  try{
   await assert.rejects(configuration(hr,holiday),{status:403});
   await configuration(admin,holiday);
   assert.equal((await pool.query('SELECT name FROM holidays WHERE day=$1',[holiday.day])).rows[0].name,holiday.name);
  }finally{
   await pool.query('DELETE FROM holidays WHERE day=$1 AND name=$2',[holiday.day,holiday.name]);
  }
 });
 await t.test('reports and Excel exports include actual saved effort and safe text cells',async()=>{
  await pool.query('UPDATE projects SET name=$2 WHERE id=$1',[project.id,'=1+1']);
  const params=new URLSearchParams({from:'2027-08-01',to:'2027-08-31',employee:employee.id,project:project.id});const report=await reports(hr,params);assert.equal(report.summary.hours,40);assert.equal('approvedHours' in report.summary,false);assert.equal(report.byEmployee.length,1);assert.equal(report.byProject[0].hours,40);await assert.rejects(reports(employee,params),{status:403});await assert.rejects(exportWorkbook(employee,params),{status:403});
  const bytes=await exportWorkbook(hr,new URLSearchParams({...Object.fromEntries(params),scope:'all'}));const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(bytes as any);assert.ok(workbook.getWorksheet('Employees'));assert.equal(workbook.getWorksheet('Effort entries')!.rowCount,6);const value=workbook.getWorksheet('Effort entries')!.getCell('D2').value;assert.equal(value,'=1+1');assert.equal(workbook.getWorksheet('Effort entries')!.getCell('D2').type,ExcelJS.ValueType.String);
 });
 await t.test('leave reports count in-range working days once and export leave-only workbooks',async()=>{
  const {id:type}=await configuration(admin,{action:'leaveType',name:'Leave report test',active:true,defaultDays:10});
  const late=await administration(admin,{action:'project',name:'December staffing',code:'C'+randomUUID().slice(0,8)});
  await administration(admin,{action:'assignment',employeeId:employee.id,projectId:late.id,startsOn:'2027-12-02'});
  const holiday='2027-12-01';
  const inserted=await pool.query('INSERT INTO holidays(day,name) VALUES($1,$2) ON CONFLICT DO NOTHING',[holiday,'Leave report verification']);
  try{
   const full=await requestLeave(employee,{leaveTypeId:type,startsOn:'2027-11-30',endsOn:'2027-12-02',reason:'Reporting period boundary'});
   await reviewLeave(hr,{id:full.id,decision:'Approved'});
   await requestLeave(employee,{leaveTypeId:type,startsOn:'2027-12-03',endsOn:'2027-12-03',halfDay:true,period:'AM',reason:'Half day for report'});
   const filters=new URLSearchParams({kind:'leave',from:'2027-12-01',to:'2027-12-03',employee:employee.id,leaveType:type});
   filters.append('project',late.id);filters.append('project',project.id);
   const december=await leaveReports(hr,filters);
   assert.deepEqual(december.summary,{days:1.5,requests:2,employees:1,approvedDays:1});
   assert.deepEqual(december.trendByType[0].points.sort((a,b)=>a.date.localeCompare(b.date)),[{date:'2027-12-02',days:1},{date:'2027-12-03',days:.5}]);
   const spanning=december.leaves.find(request=>request.id===full.id)!;
   assert.equal(spanning.days,1);assert.equal(spanning.requested_days,2);
   const november=new URLSearchParams(filters);november.set('from','2027-11-30');november.set('to','2027-11-30');
   assert.equal((await leaveReports(hr,november)).summary.days,1);
   november.delete('project');november.set('project',late.id);
   assert.equal((await leaveReports(hr,november)).summary.days,0);
   const approved=new URLSearchParams(filters);approved.set('status','Approved');approved.set('view','leaveTypes');
   const grouped=await leaveReports(admin,approved);assert.equal(grouped.totalRows,1);assert.equal(grouped.groups[0].days,1);
   await assert.rejects(leaveReports(employee,filters),{status:403});
   const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(await exportWorkbook(hr,filters) as any);
   assert.equal(workbook.getWorksheet('Leave requests')?.rowCount,3);
   assert.equal(workbook.getWorksheet('Summary')?.getCell('A2').value,1.5);
   assert.equal(workbook.getWorksheet('Effort entries'),undefined);
   const timesheetWorkbook=new ExcelJS.Workbook();await timesheetWorkbook.xlsx.load(await exportWorkbook(hr,new URLSearchParams({from:'2027-12-01',to:'2027-12-03',scope:'all'})) as any);
   assert.equal(timesheetWorkbook.getWorksheet('Leave requests'),undefined);
   assert.equal(timesheetWorkbook.getWorksheet('Leave balances'),undefined);
  }finally{
   await pool.query('DELETE FROM leave_ledger WHERE leave_type_id=$1',[type]);
   await pool.query('DELETE FROM leave_requests WHERE leave_type_id=$1',[type]);
   await pool.query('DELETE FROM leave_types WHERE id=$1',[type]);
   if(inserted.rowCount)await pool.query('DELETE FROM holidays WHERE day=$1',[holiday]);
  }
 });
 await t.test('PSP and dashboard use recorded database entries without sample identities',async()=>{const ws=await workspace(employee),snapshot=await effortSnapshot(employee),observation=liveObservation(ws as Workspace,snapshot);const result=observation.observeRange(observation.PROJECTS,'2027-08-01','2027-08-31');assert.equal(result.captured,40);assert.equal(ws.profile.display_name,employee.display_name);await assert.rejects(effortSnapshot(employee,hr.id),{status:403});});
 await t.test('local account creation stores a salted password hash and leaves every role without a hierarchy',async()=>{
  for(const role of ['Employee','Approver','HR','Admin'] as const){
   const created=await configuration(admin,{action:'createLocalUser',displayName:'Local verification',email:randomUUID()+'@test.invalid',roles:[role]});
   const row=(await pool.query('SELECT password_hash FROM local_credentials WHERE employee_id=$1',[created.id])).rows[0];
   assert.notEqual(row.password_hash,created.password);
   assert.equal(await verifyPassword(created.password,row.password_hash),true);
   assert.equal((await pool.query('SELECT 1 FROM employee_hierarchy WHERE employee_id=$1',[created.id])).rowCount,0);
  }
 });
 await t.test('bulk project staffing keeps all selections in one transaction',async()=>{
  const project=await administration(admin,{action:'project',name:'Staffing test',location:'Singapore'});
  const other=await user('Employee');
  const data={action:'assignment',projectId:project.id,approverId:admin.id,startsOn:'2026-11-30'};
  const batch={...data,employeeIds:[employee.id,hr.id]};
  await assert.rejects(administration(hr,batch),{status:403});
  const added=await administration(admin,batch);
  assert.equal(added.ids.length,2);
  await assert.rejects(administration(admin,{...batch,employeeIds:[other.id,employee.id]}),{status:409});
  const {rows}=await pool.query('SELECT employee_id,approver_id,starts_on FROM project_assignments WHERE project_id=$1',[project.id]);
  assert.deepEqual(new Set(rows.map(row=>row.employee_id)),new Set([employee.id,hr.id]));
  assert.ok(rows.every(row=>row.approver_id===null&&row.starts_on==='2026-11-30'));
 });
 await t.test('only Admin manages projects and deletion preserves historical effort',async()=>{
  const password=randomUUID();
  await pool.query('INSERT INTO local_credentials(employee_id,login_email,password_hash) VALUES($1,$2,$3)',[admin.id,admin.email,await hashPassword(password)]);
  const projectData={action:'project',name:'Internal delivery',location:'Singapore'};
  await assert.rejects(administration(hr,projectData),{status:403});
  const created=await administration(admin,projectData);
  const record=(await workspace(hr)).projects.find(item=>item.id===created.id);
  assert.equal(record?.location,'Singapore');
  assert.equal(record?.company_id,null);
  const settings=await policy();
  const today=localToday(settings.timezone);
  const thisWeek=mondayOf(new Date(today+'T12:00:00Z'));
  const lastWeek=mondayOf(new Date(Date.parse(thisWeek+'T12:00:00Z')-7*86400000));
  await configuration(admin,body(settings,{enforceExpectedHours:false,weekendEntryEnabled:true}));
  const assignmentData={action:'assignment',projectId:created.id,employeeId:employee.id,approverId:admin.id,startsOn:lastWeek};
  await assert.rejects(administration(hr,assignmentData),{status:403});
  const member=await administration(admin,assignmentData);
  assert.deepEqual(await projectMemberHours(hr,created.id,employee.id),{loggedMinutes:0});
  await assert.rejects(projectMemberHours(employee,created.id,employee.id),{status:403});
  await assert.rejects(projectMemberHours(hr,created.id,admin.id),{status:404});
  const entry={assignmentId:member.id,date:lastWeek,minutes:75,workLocation:'Home',activity:'Delivery'};
  await saveTimesheet(employee,{weekStart:lastWeek,version:0,entries:[entry]});
  assert.deepEqual(await projectMemberHours(admin,created.id,employee.id),{loggedMinutes:75});
  const remove={action:'removeAssignment',projectId:created.id,id:member.id};
  await assert.rejects(administration(hr,remove),{status:403});
  await administration(admin,remove);
  assert.deepEqual(await projectMemberHours(hr,created.id,employee.id),{loggedMinutes:75});
  await assert.rejects(saveTimesheet(employee,{weekStart:thisWeek,version:0,entries:[{...entry,date:today}]}),{status:403});
  const confirmation={action:'deleteProject',id:created.id,confirmationName:projectData.name,password};
  await assert.rejects(administration(hr,confirmation),{status:403});
  await assert.rejects(administration(admin,{...confirmation,password:'incorrect'}),/Admin password is incorrect/);
  await assert.rejects(administration(admin,{...confirmation,confirmationName:'Different project'}),/exact project name/);
  await administration(admin,confirmation);
  const report=await reports(hr,new URLSearchParams({from:lastWeek,to:lastWeek,project:created.id}));
  assert.equal(report.summary.hours,1.25);
  assert.equal(report.projectMembers[0].hours,1.25);
  assert.equal((await workspace(hr)).projects.find(item=>item.id===created.id)?.deleted_on,today);
 });
 }finally{const now=await policy();await configuration(admin,body(now,{dailyMinutes:original.daily_minutes,maxDailyMinutes:original.max_daily_minutes,maxWeeklyMinutes:original.max_weekly_minutes,timezone:original.timezone,workStart:original.work_start.slice(0,5),workEnd:original.work_end.slice(0,5),workingDays:original.working_days,weekendEntryEnabled:original.weekend_entry_enabled,enforceExpectedHours:original.enforce_expected_hours,enforceMaxHours:original.enforce_max_hours,autoApproveTime:original.auto_approve_time,autoApproveLeave:original.auto_approve_leave,autoApproveAfterHours:original.auto_approve_after_hours,allowReopenApproved:original.allow_reopen_approved,defaultLocation:original.default_location,defaultLandingPage:original.default_landing_page}));await pool.end();}
});
