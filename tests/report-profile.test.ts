import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import ExcelJS from 'exceljs';
import {pool,schema,transaction} from '../src/server/db.ts';
import {reports} from '../src/server/reports.ts';
import {exportWorkbook} from '../src/server/export.ts';
import {employeeDetails} from '../src/server/workspace.ts';
import {wfhList} from '../src/server/wfh.ts';
import type {Actor,Role} from '../src/domain/rules.ts';

if(schema!=='infocus_portal_test')throw Error('Report/profile tests require the isolated portal test schema.');

test('non-project reports, Excel and employee leave profiles keep scope and permissions',async t=>{
 const people:Actor[]=(['Admin','HR','Employee','Employee'] as Role[]).map(role=>({id:randomUUID(),display_name:'Report profile '+role,email:randomUUID()+'@test.invalid',roles:[role],department:'',job_title:'',location:''}));
 const [admin,hr,employee,other]=people,project=randomUUID(),assignment=randomUUID(),sheet=randomUUID(),leaveType=randomUUID(),approved=randomUUID(),pending=randomUUID(),wfhApproved=randomUUID(),wfhPending=randomUUID(),wfhOther=randomUUID();
 try{
  await transaction(async client=>{
   for(const person of people)await client.query('INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,roles) VALUES($1,$2,$3,$4,$5,$6)',[person.id,randomUUID(),randomUUID(),person.display_name,person.email,person.roles]);
   await client.query('INSERT INTO projects(id,code,name) VALUES($1,$2,$3)',[project,project,'Report project']);
   await client.query("INSERT INTO project_assignments(id,employee_id,project_id,approver_id,starts_on) VALUES($1,$2,$3,$4,'2027-01-01')",[assignment,employee.id,project,admin.id]);
   await client.query("INSERT INTO timesheets(id,employee_id,week_start) VALUES($1,$2,'2027-08-02')",[sheet,employee.id]);
   await client.query(`INSERT INTO time_entries(timesheet_id,assignment_id,activity_code,work_date,minutes,work_location,activity) VALUES
    ($1,$2,NULL,'2027-08-02',120,'Office','Project delivery'),
    ($1,NULL,'training','2027-08-02',90,'Home','Learning time'),
    ($1,NULL,'others','2027-08-02',30,'Home','General activity'),
    ($1,NULL,'meetings','2027-08-03',60,'Office','Team meeting')`,[sheet,assignment]);
   await client.query('INSERT INTO leave_types(id,code,name,default_days) VALUES($1,$2,$3,10)',[leaveType,leaveType,'Report profile leave']);
   await client.query(`INSERT INTO leave_requests(id,employee_id,leave_type_id,approver_id,starts_on,ends_on,requested_units,reason,status)
    VALUES($1,$3,$4,$5,'2027-08-10','2027-08-10',2,'Approved test','Approved'),
          ($2,$3,$4,$5,'2027-08-11','2027-08-11',2,'Pending test','Pending')`,[approved,pending,employee.id,leaveType,admin.id]);
   await client.query("INSERT INTO leave_ledger(request_id,employee_id,leave_type_id,year,units,event) VALUES($1,$2,$3,2027,-2,'Taken')",[approved,employee.id,leaveType]);
   await client.query(`INSERT INTO wfh_requests(id,employee_id,starts_on,ends_on,working_dates,reason,status,decided_by,decided_at) VALUES
    ($1,$4,'2027-08-02','2027-08-04',ARRAY['2027-08-02','2027-08-03','2027-08-04']::date[],'Approved WFH','Approved',$6,now()),
    ($2,$4,'2027-08-05','2027-08-05',ARRAY['2027-08-05']::date[],'Pending WFH','Pending',NULL,NULL),
    ($3,$5,'2027-08-03','2027-08-03',ARRAY['2027-08-03']::date[],'Other employee WFH','Approved',$6,now())`,[wfhApproved,wfhPending,wfhOther,employee.id,other.id,admin.id]);
   await client.query('INSERT INTO wfh_request_approvers(request_id,approver_id,position) SELECT id,$2,1 FROM unnest($1::uuid[]) id',[[wfhApproved,wfhPending,wfhOther],admin.id]);
  });
  const query=(extra:Record<string,string>={})=>new URLSearchParams({from:'2027-08-01',to:'2027-08-31',employee:employee.id,...extra});
  await t.test('all, project, non-project and location filters count exactly the selected saved hours',async()=>{
   assert.equal((await reports(hr,query())).summary.hours,5);
   assert.equal((await reports(hr,query({workCategory:'project'}))).summary.hours,2);
   const nonProject=await reports(hr,query({workCategory:'non-project'}));
   assert.equal(nonProject.summary.hours,3);assert.equal(nonProject.rows.length,3);assert.equal(nonProject.projectMembers.length,0);
   assert.ok(nonProject.rows.every(row=>row.project_id===null&&row.work_category==='Non-project work'));
   const home=await reports(hr,query({workCategory:'non-project',workLocation:'Home',activityCode:'training'}));
   assert.equal(home.summary.hours,1.5);assert.equal(home.rows[0].activity_code,'training');
   assert.equal((await reports(hr,query({workCategory:'project',workLocation:'Home',view:'members'}))).totalRows,0);
   const paginated=await reports(hr,query({workCategory:'non-project',view:'entries',pageSize:'1',page:'2'}));
   assert.equal(paginated.totalRows,3);assert.equal(paginated.rows.length,1);assert.equal(paginated.summary.hours,3);
   await assert.rejects(reports(employee,query()),{status:403});
  });
  await t.test('filtered workbook has matching totals and explicit activity categories',async()=>{
   const bytes=await exportWorkbook(hr,query({workCategory:'non-project',workLocation:'Home'}));
   const book=new ExcelJS.Workbook();await book.xlsx.load(Uint8Array.from(bytes).buffer);
   const entries=book.getWorksheet('Effort entries')!;
   assert.equal(entries.rowCount,3);
   assert.equal(Number(entries.getRow(2).getCell(6).value)+Number(entries.getRow(3).getCell(6).value),2);
   assert.equal(entries.getRow(1).getCell(10).value,'Work category');
   assert.equal(entries.getRow(2).getCell(10).value,'Non-project work');
   assert.deepEqual(new Set([entries.getRow(2).getCell(11).value,entries.getRow(3).getCell(11).value]),new Set(['Learning & training','Others']));
  });
  await t.test('HR and Admin see selected employee balances and history, not the viewer records',async()=>{
   for(const actor of [hr,admin,employee]){
    const detail=await employeeDetails(actor,employee.id,{year:2027});
    assert.equal(detail.profile.id,employee.id);assert.equal(detail.totalRequests,2);
    assert.ok(detail.requests.every(request=>request.employee_id===employee.id));
    const balance=detail.balances.find(item=>item.id===leaveType)!;
    assert.equal(balance.entitled_units,20);assert.equal(balance.used_units,2);assert.equal(balance.pending_units,2);assert.equal(balance.available_units,16);
   }
   assert.equal((await employeeDetails(hr,employee.id,{year:2026})).totalRequests,0);
   assert.equal((await employeeDetails(hr,employee.id,{year:2027,page:99})).page,1);
   await assert.rejects(employeeDetails(other,employee.id,{year:2027}),{status:403});
   await assert.rejects(employeeDetails(hr,randomUUID(),{year:2027}),{status:404});
   await assert.rejects(employeeDetails(hr,employee.id,{year:NaN}),{status:400});
   await assert.rejects(employeeDetails(hr,employee.id,{page:0}),{status:400});
   await pool.query('UPDATE leave_types SET active=false WHERE id=$1',[leaveType]);
   assert.equal((await employeeDetails(hr,employee.id,{year:2027})).balances.find(balance=>balance.id===leaveType)?.used_units,2);
  });
  await t.test('full workbook WFH sheets clip working dates and retain employee scope',async()=>{
   const bytes=await exportWorkbook(hr,query({scope:'all',from:'2027-08-03',to:'2027-08-05'}));
   const book=new ExcelJS.Workbook();await book.xlsx.load(Uint8Array.from(bytes).buffer);
   const summary=book.getWorksheet('WFH summary')!,requests=book.getWorksheet('WFH requests')!;
   assert.equal(summary.rowCount,2);assert.equal(summary.getRow(2).getCell(2).value,employee.email);
   assert.equal(summary.getRow(2).getCell(4).value,2);assert.equal(summary.getRow(2).getCell(5).value,1);
   assert.equal(summary.getRow(1).getCell(8).value,'Logged Home days');assert.equal(summary.getRow(1).getCell(9).value,'Logged Home hours');
   assert.equal(requests.rowCount,3);
   const approvedRow=[requests.getRow(2),requests.getRow(3)].find(row=>row.getCell(7).value==='Approved')!;
   assert.equal(approvedRow.getCell(5).value,2);assert.equal(approvedRow.getCell(6).value,3);
  });
  await t.test('employee WFH profile counts approved days taken and pending requests in the selected year',async()=>{
   const homeSheet=randomUUID(),otherSheet=randomUUID();
   await pool.query("INSERT INTO timesheets(id,employee_id,week_start) VALUES($1,$2,'2025-12-01'),($3,$4,'2025-12-01')",[homeSheet,employee.id,otherSheet,other.id]);
   await pool.query(`INSERT INTO time_entries(timesheet_id,activity_code,work_date,minutes,work_location,activity) VALUES
    ($1,'training','2025-12-01',90,'Home','Training'),
    ($1,'others','2025-12-01',30,'Home','Internal work'),
    ($1,'meetings','2025-12-02',60,'Office','Office meeting'),
    ($2,'training','2025-12-03',120,'Home','Training')`,[homeSheet,otherSheet]);
   const profileQuery=(year:number)=>new URLSearchParams({mode:'report',employeeId:employee.id,from:`${year}-01-01`,to:`${year}-12-31`});
   await pool.query(`INSERT INTO wfh_requests(employee_id,starts_on,ends_on,working_dates,reason,status,decided_by,decided_at)
    VALUES($1,'2025-12-04','2025-12-05',ARRAY['2025-12-04','2025-12-05']::date[],'Past approved WFH','Approved',$2,now())`,[employee.id,admin.id]);
   const home=await wfhList(hr,profileQuery(2025));
   assert.deepEqual(home.summary.map(row=>[row.id,row.home_days,row.home_minutes]),[[employee.id,1,120]]);
   assert.equal(home.summary[0].approved_days,2);
   assert.equal(home.summary[0].approved_elapsed_days,2);
   assert.equal(home.summary[0].pending_days,0);
   assert.equal(home.total,1);
   const requests=await wfhList(admin,profileQuery(2027));
   assert.equal(requests.summary[0].approved_days,3);
   assert.equal(requests.summary[0].approved_elapsed_days,['2027-08-02','2027-08-03','2027-08-04'].filter(date=>date<=requests.today).length);
   assert.equal(requests.summary[0].pending_days,1);
   assert.deepEqual(new Set(requests.requests.map(row=>row.id)),new Set([wfhApproved,wfhPending]));
   await assert.rejects(wfhList(other,profileQuery(2025)),{status:403});
  });
 }finally{
  try{await transaction(async client=>{
   const ids=people.map(person=>person.id);
   await client.query('DELETE FROM wfh_requests WHERE employee_id=ANY($1::uuid[])',[ids]);
   await client.query('DELETE FROM leave_ledger WHERE employee_id=ANY($1::uuid[])',[ids]);
   await client.query('DELETE FROM leave_requests WHERE employee_id=ANY($1::uuid[])',[ids]);
   await client.query('DELETE FROM leave_types WHERE id=$1',[leaveType]);
   await client.query('DELETE FROM timesheets WHERE employee_id=ANY($1::uuid[])',[ids]);
   await client.query('DELETE FROM project_assignments WHERE project_id=$1',[project]);
   await client.query('DELETE FROM projects WHERE id=$1',[project]);
   await client.query('DELETE FROM audit_events WHERE actor_id=ANY($1::uuid[])',[ids]);
   await client.query('DELETE FROM employees WHERE id=ANY($1::uuid[])',[ids]);
  })}finally{await pool.end()}
 }
});
