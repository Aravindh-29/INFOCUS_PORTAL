import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import ExcelJS from 'exceljs';
import {pool,schema,transaction} from '../src/server/db.ts';
import {reports} from '../src/server/reports.ts';
import {downloadWorkbook} from '../src/server/export.ts';
import type {Actor} from '../src/domain/rules.ts';

if(schema!=='infocus_portal_test')throw Error('Report tests require the isolated portal test schema.');

test('multi-select reports and exported hours agree across dates, pages and cursor batches',async()=>{
 const actor:Actor={id:randomUUID(),display_name:'Reporting admin',email:'',roles:['Admin'],department:'',job_title:'',location:''};
 const people=[randomUUID(),randomUUID(),randomUUID()],projects=[randomUUID(),randomUUID(),randomUUID()];
 try{
  await transaction(async c=>{
   await c.query(`INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,roles)
    SELECT id,gen_random_uuid(),gen_random_uuid(),id::text,id::text||'@test.invalid',
     CASE WHEN id=$2 THEN ARRAY['Admin'] ELSE ARRAY['Employee'] END FROM unnest($1::uuid[]) id`,[[actor.id,...people],actor.id]);
   await c.query(`INSERT INTO projects(id,code,name) SELECT id,id::text,id::text FROM unnest($1::uuid[]) id`,[projects]);
   await c.query(`INSERT INTO project_assignments(employee_id,project_id,approver_id,starts_on)
    SELECT employee,project,$3,'2027-12-01' FROM unnest($1::uuid[]) employee CROSS JOIN unnest($2::uuid[]) project`,[people,projects,actor.id]);
   await c.query(`INSERT INTO timesheets(employee_id,week_start) SELECT employee,week::date FROM unnest($1::uuid[]) employee
    CROSS JOIN generate_series('2027-12-27'::timestamp,'2029-01-01','1 week') week`,[people]);
   await c.query(`INSERT INTO time_entries(timesheet_id,assignment_id,work_date,minutes,work_location,activity)
    SELECT t.id,a.id,day::date,CASE WHEN a.project_id=$2 THEN 60 ELSE 120 END,'Office','Delivery'
    FROM timesheets t JOIN project_assignments a ON a.employee_id=t.employee_id
    CROSS JOIN LATERAL generate_series(t.week_start::timestamp,(t.week_start+6)::timestamp,'1 day') day
    WHERE t.employee_id=ANY($1::uuid[]) AND day BETWEEN '2027-12-31' AND '2029-01-01'`,[people,projects[0]]);
  });

  const selectors=new URLSearchParams({from:'2028-01-01',to:'2028-12-31',view:'entries',page:'2',pageSize:'25',sort:'hours',direction:'desc'});
  for(const employee of people.slice(0,2))selectors.append('employee',employee);
  for(const project of projects.slice(0,2))selectors.append('project',project);
  const report=await reports(actor,selectors);
  const matchingRows=366*2*2,matchingHours=366*2*3;
  assert.equal(report.rows.length,25);
  assert.equal(report.totalRows,matchingRows);
  assert.equal(report.summary.hours,matchingHours);
  assert.equal(report.summary.employeeCount,2);
  assert.equal(report.summary.projectCount,2);
  assert.equal(report.page,2);
  assert.ok(report.rows.every(r=>r.minutes===120));
  const pageOne=new URLSearchParams(selectors);pageOne.set('page','1');
  assert.ok((await reports(actor,pageOne)).rows.every(r=>!report.rows.some(next=>next.id===r.id)));
  const daily=new URLSearchParams(selectors);daily.set('from','2028-02-29');daily.set('to','2028-02-29');
  assert.equal((await reports(actor,daily)).summary.hours,6);
  const monthSingle=new URLSearchParams(daily);monthSingle.set('from','2028-02-01');monthSingle.set('employee',people[0]);
  assert.equal((await reports(actor,monthSingle)).summary.hours,87);

  const response=await downloadWorkbook(actor,selectors,new AbortController().signal);
  assert.equal(response.status,200);
  const workbook=new ExcelJS.Workbook();
  await workbook.xlsx.load(await response.arrayBuffer());
  const entries=workbook.getWorksheet('Effort entries')!;
  assert.equal(entries.rowCount,matchingRows+1);
  let hours=0,lastHours=Infinity;
  for(let n=2;n<=entries.rowCount;n++){
   const row=entries.getRow(n),value=Number(row.getCell(6).value);
   assert.ok(people.slice(0,2).includes(String(row.getCell(1).value) as typeof people[number]));
   assert.ok(projects.slice(0,2).includes(String(row.getCell(4).value) as typeof projects[number]));
   assert.ok(String(row.getCell(5).value).startsWith('2028-'));
   assert.ok(value<=lastHours);
   lastHours=value;
   hours+=value;
  }
  assert.equal(hours,matchingHours);
  assert.equal(workbook.getWorksheet('By month')?.rowCount,13);
  assert.equal(workbook.getWorksheet('By project')?.rowCount,3);
  assert.equal(workbook.getWorksheet('By employee')?.rowCount,3);
  assert.equal(workbook.getWorksheet('Project members')?.rowCount,5);
 }finally{
  try{
   await transaction(async c=>{
    await c.query('DELETE FROM timesheets WHERE employee_id=ANY($1::uuid[])',[people]);
    await c.query('DELETE FROM project_assignments WHERE project_id=ANY($1::uuid[])',[projects]);
    await c.query('DELETE FROM projects WHERE id=ANY($1::uuid[])',[projects]);
    await c.query('DELETE FROM audit_events WHERE actor_id=$1',[actor.id]);
    await c.query('DELETE FROM employees WHERE id=ANY($1::uuid[])',[[actor.id,...people]]);
   });
  }finally{await pool.end()}
 }
});

