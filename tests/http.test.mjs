import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import ExcelJS from 'exceljs';
const base=process.env.APP_URL||'http://localhost:3200';
if(!['localhost','127.0.0.1'].includes(new URL(base).hostname))throw Error('HTTP tests may run only against localhost.');
const roster=await readFile('.november-2026-credentials.txt','utf8').catch(e=>{if(e.code!=='ENOENT')throw e;return ''});
const credentials=(roster||await readFile('.local-credentials.txt','utf8')).replaceAll('\r','');
const accounts=roster?[['a.kishore@infocus.local','Admin'],['h.swathi@infocus.local','HR'],['employee.050@infocus.local','Employee']]:[['admin@infocus.local','Admin'],['hr@infocus.local','HR'],['ramu@infocus.local','Employee']];
test('HTTP authentication, CSRF, role enforcement and logout',async()=>{
 assert.equal((await fetch(base+'/api/workspace')).status,401);
 assert.equal((await fetch(base+'/api/notifications')).status,401);
 assert.equal((await fetch(base+'/api/notifications',{method:'PATCH',headers:{'Content-Type':'application/json'},body:'{}'})).status,401);
 assert.equal((await fetch(base+'/api/auth/local',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,403);
 assert.equal((await fetch(base+'/api/auth/local',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://untrusted.invalid'},body:'{}'})).status,403);
 for(const [email,role] of accounts){
 const password=credentials.split(email+'\nPassword: ')[1].split('\n')[0];
 const login=await fetch(base+'/api/auth/local',{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({email,password})});assert.equal(login.status,200);const cookieHeader=login.headers.get('set-cookie');assert.match(cookieHeader,/HttpOnly/i);assert.match(cookieHeader,/SameSite=lax/i);const cookie=cookieHeader.split(';')[0];
 const response=await fetch(base+'/api/workspace',{headers:{Cookie:cookie}});assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);const data=await response.json();assert.deepEqual(data.actor.roles,[role]);
 const unread=await fetch(base+'/api/notifications',{headers:{Cookie:cookie}});assert.equal(unread.status,200);assert.match(unread.headers.get('cache-control'),/no-store/);assert.ok(Array.isArray((await unread.json()).items));
 assert.equal((await fetch(base+'/api/notifications',{method:'PATCH',headers:{Cookie:cookie,'Content-Type':'application/json'},body:'{}'})).status,403);assert.equal(JSON.stringify(data).includes('password_hash'),false);
 if(role!=='Admin')assert.equal((await fetch(base+'/api/configuration',{method:'POST',headers:{'Content-Type':'application/json',Origin:base,Cookie:cookie},body:JSON.stringify({action:'policy'})})).status,403);
 if(role==='Employee'){assert.equal((await fetch(base+'/api/admin',{method:'POST',headers:{'Content-Type':'application/json',Origin:base,Cookie:cookie},body:JSON.stringify({action:'company',name:'Must not be created'})})).status,403);assert.equal((await fetch(base+'/api/reports',{headers:{Cookie:cookie}})).status,403);}else{assert.equal((await fetch(base+'/api/reports',{headers:{Cookie:cookie}})).status,200);const exported=await fetch(base+'/api/reports/export',{headers:{Cookie:cookie}});assert.equal(exported.status,200);assert.match(exported.headers.get('content-type'),/spreadsheetml/);const bytes=new Uint8Array(await exported.arrayBuffer());assert.equal(bytes[0],80);assert.equal(bytes[1],75);}
 if(role!=='Employee'){
  const full=await fetch(base+'/api/reports/export?scope=all',{headers:{Cookie:cookie}});assert.equal(full.status,200);
  const book=new ExcelJS.Workbook();await book.xlsx.load(Buffer.from(await full.arrayBuffer()));
  for(const name of ['Effort entries','Employees','Projects','Assignments','Holidays','Clients'])assert.ok(book.getWorksheet(name),name);
  for(const name of ['Leave requests','Entitlements','Leave balances'])assert.equal(book.getWorksheet(name),undefined);
  assert.equal(!!book.getWorksheet('Configuration'),role==='Admin');assert.equal(!!book.getWorksheet('Audit events'),role==='Admin');
  assert.equal(JSON.stringify(book.model).includes('password_hash'),false);
 }
 if(roster&&role!=='Employee'){
  const root='source=november-2026';
  const load=async query=>{const res=await fetch(base+'/api/reports?'+query,{headers:{Cookie:cookie}});assert.equal(res.status,200);return res.json()};
  const download=async query=>{const res=await fetch(base+'/api/reports/export?'+query,{headers:{Cookie:cookie}});assert.equal(res.status,200);const book=new ExcelJS.Workbook();await book.xlsx.load(Buffer.from(await res.arrayBuffer()));return book};
  const workbookMinutes=book=>{let total=0;book.getWorksheet('Effort entries').eachRow((row,index)=>{if(index!==1)total+=Number(row.getCell(6).value)*60});return Math.round(total)};
  const novemberQuery=root+'&from=2026-11-01&to=2026-11-30';
  const november=await load(novemberQuery);
  const memberReport=await load(novemberQuery+'&view=members&pageSize=200');
  const leaveQuery=novemberQuery+'&kind=leave&view=leaves&pageSize=200';
  const leaveReport=await load(leaveQuery);
  assert.equal(november.summary.employeeCount,55);
  assert.equal(memberReport.totalRows,67);
  assert.equal(leaveReport.totalRows,55);
  assert.equal(leaveReport.kind,'leave');
  const leaveBook=await download(leaveQuery+'&scope=all');
  for(const name of ['Leave requests','By leave type','By status','Hierarchy','Entitlements','Holidays','Leave balances'])assert.ok(leaveBook.getWorksheet(name),name);
  assert.equal(leaveBook.getWorksheet('Effort entries'),undefined);
  assert.equal(november.byProject.length,3);
  assert.ok(november.rows.every(row=>row.work_date.startsWith('2026-11')));
  assert.ok(november.trend.some(day=>new Date(day.date).getUTCDay()===6&&day.hours>0));
  assert.ok(november.trend.some(day=>new Date(day.date).getUTCDay()===0&&day.hours>0));
  assert.equal(november.rows.length,november.pageSize);
  const memberships=new Map();
  for(const member of memberReport.projectMembers)memberships.set(member.employee_id,(memberships.get(member.employee_id)||0)+1);
  assert.equal([...memberships.values()].filter(count=>count===2).length,8);
  assert.equal([...memberships.values()].filter(count=>count===3).length,2);
  const year=await load(root+'&from=2026-01-01&to=2026-12-31');
  assert.equal(year.byMonth.find(month=>month.month==='2026-11').hours,november.summary.hours);
  assert.equal(Math.round(year.summary.hours*60),year.byMonth.reduce((total,month)=>total+Math.round(month.hours*60),0));
  for(const project of november.byProject){
   const query=root+'&from=2026-11-01&to=2026-11-30&project='+project.id;
   const report=await load(query);
   assert.equal(report.summary.hours,Math.round(project.hours*60)/60);
   const projectRoster=await load(query+'&view=members&pageSize=200');
   assert.equal(Math.round(report.summary.hours*60),Math.round(projectRoster.projectMembers.reduce((sum,row)=>sum+row.hours,0)*60));
   const book=await download(query);
   assert.equal(workbookMinutes(book),Math.round(report.summary.hours*60));
   assert.equal(book.getWorksheet('Project members').rowCount-1,projectRoster.totalRows);
  }
  const three=[...memberships].find(([,count])=>count===3)[0];
  const one=memberReport.projectMembers.find(member=>member.employee_id===three);
  const custom=root+'&from=2026-11-08&to=2026-11-21&employee='+three+'&project='+one.project_id;
  const detail=await load(custom);
  assert.equal((await load(custom+'&view=members')).totalRows,1);
  assert.equal(detail.summary.employeeCount,1);
  assert.ok(detail.rows.every(row=>row.employee_id===three&&row.project_id===one.project_id&&row.work_date>='2026-11-08'&&row.work_date<='2026-11-21'));
  const customBook=await download(custom);
  assert.equal(customBook.getWorksheet('Effort entries').rowCount-1,detail.rows.length);
  assert.equal(workbookMinutes(customBook),Math.round(detail.summary.hours*60));
  const annualBook=await download(root+'&from=2026-01-01&to=2026-12-31');
  assert.equal(annualBook.getWorksheet('Effort entries').rowCount-1,year.totalRows);
  assert.equal(workbookMinutes(annualBook),Math.round(year.summary.hours*60));
  const longSelection=new URLSearchParams(custom);
  for(let i=0;i<450;i++)longSelection.append('employee',randomUUID());
  const body=new URLSearchParams({filters:longSelection.toString()});
  for(const path of ['/api/reports','/api/reports/export']){
   assert.equal((await fetch(base+path,{method:'POST',headers:{Cookie:cookie,Origin:'https://untrusted.invalid'},body})).status,403);
   const posted=await fetch(base+path,{method:'POST',headers:{Cookie:cookie,Origin:base},body});
   assert.equal(posted.status,200);
   if(path.endsWith('/export')){
    const postedBook=new ExcelJS.Workbook();
    await postedBook.xlsx.load(Buffer.from(await posted.arrayBuffer()));
    assert.equal(workbookMinutes(postedBook),Math.round(detail.summary.hours*60));
   }else{
    const result=await posted.json();
    assert.equal(result.summary.hours,detail.summary.hours);
    assert.equal(result.totalRows,detail.totalRows);
   }
  }
 }
 const logout=await fetch(base+'/api/auth/logout',{method:'POST',headers:{'Content-Type':'application/json',Origin:base,Cookie:cookie},body:'{}'});assert.equal(logout.status,200);assert.equal((await fetch(base+'/api/workspace',{headers:{Cookie:cookie}})).status,401);
 }
 const page=await fetch(base+'/login');assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.equal(page.headers.get('x-content-type-options'),'nosniff');
});

