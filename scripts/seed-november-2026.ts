import {randomBytes,randomUUID} from 'node:crypto';
import {access,rename,writeFile} from 'node:fs/promises';
import {pool,schema,transaction,audit} from '../src/server/db.ts';
import {hashPassword} from '../src/server/password.ts';
import {mondayOf} from '../src/domain/rules.ts';

const origin='november-2026';
const testTenant='00000000-0000-4000-8000-000000002611';
const credentialFile='.november-2026-credentials.txt';
const pendingFile='.november-2026-credentials.pending';
const oldLogins=['admin@infocus.local','hr@infocus.local','ramu@infocus.local'];
const projectNames=['Oracle','PureStorage','LTM'];
const management=[
 {name:'H Swathi',login:'h.swathi',role:'HR',projects:[0],lead:'a.kishore'},
 {name:'H Ramya',login:'h.ramya',role:'HR',projects:[1],lead:'a.kishore'},
 {name:'H Kavya',login:'h.kavya',role:'HR',projects:[2],lead:'a.deepu'},
 {name:'A Kishore',login:'a.kishore',role:'Admin',projects:[0],lead:'a.deepu'},
 {name:'A Deepu',login:'a.deepu',role:'Admin',projects:[2],lead:'a.kishore'},
];
const employees=Array.from({length:50},(_,index)=>{
 const number=String(index+1).padStart(3,'0'),primary=index%3;
 const projects=index>=48?[primary,(primary+1)%3,(primary+2)%3]:index>=40?[primary,(primary+1)%3]:[primary];
 return {name:'Employee '+number,login:'employee.'+number,role:'Employee',projects,lead:management[primary].login};
});
function splitMinutes(total:number,count:number){
 const ratios=count===3?[0.5,0.25]:count===2?[0.625]:[];
 const split=ratios.map(ratio=>Math.floor(total*ratio));
 return [...split,total-split.reduce((sum,value)=>sum+value,0)];
}
const monthDays=Array.from({length:30},(_,index)=>'2026-11-'+String(index+1).padStart(2,'0'));
const weekday=(day:string)=>new Date(day+'T12:00:00Z').getUTCDay();
const weeks=[...new Set(monthDays.map(day=>mondayOf(new Date(day+'T12:00:00Z'))))];

async function seed(){
 if(schema!=='infocus_portal'||process.env.AUTH_MODE!=='local'||!['localhost','127.0.0.1','[::1]'].includes(new URL(process.env.APP_URL||'http://localhost:3200').hostname)||!['localhost','127.0.0.1','[::1]'].includes(new URL(process.env.DATABASE_URL||'postgresql://invalid').hostname))throw Error('The November fixture requires the localhost portal and database.');
 let alreadySeeded=false;
 await transaction(async client=>{
  await client.query("SELECT pg_advisory_xact_lock(hashtext('infocus-november-2026-seed'))");
  if((await client.query('SELECT 1 FROM employees WHERE data_origin=$1 LIMIT 1',[origin])).rowCount){alreadySeeded=true;return;}
  const definitions=[...employees,...management];
  const users=[];
  for(const definition of definitions){
   const email=definition.login+'@infocus.local',password=randomBytes(15).toString('base64url');
   const result=await client.query(
    `INSERT INTO employees(tenant_id,entra_object_id,display_name,email,auth_source,employee_number,department,job_title,location,roles,data_origin,access_verified_at)
     VALUES($1,$2,$3,$4,'local',$5,$6,$7,'Singapore',$8,$9,now()) RETURNING id`,
    [testTenant,randomUUID(),definition.name,email,'NOV-'+String(users.length+1).padStart(3,'0'),definition.role==='HR'?'People & culture':definition.role==='Admin'?'Operations':'Consulting',definition.role==='Employee'?'Consultant':definition.role,[definition.role],origin]);
   const id=result.rows[0].id as string;
   await client.query('INSERT INTO local_credentials(employee_id,login_email,password_hash) VALUES($1,$2,$3)',[id,email,await hashPassword(password)]);
   users.push({...definition,id,email,password});
  }
  const byLogin=new Map(users.map(user=>[user.login,user]));
  const resolve=(login:string)=>byLogin.get(login)!.id;
  const policy=(await client.query('SELECT working_days FROM work_policies WHERE id=1')).rows[0];
  const holidays=new Set((await client.query("SELECT day::text AS day FROM holidays WHERE day BETWEEN '2026-11-01' AND '2026-11-30'")).rows.map(row=>row.day));
  const workdays=monthDays.filter(day=>policy.working_days.includes(weekday(day))&&!holidays.has(day));
  if(!workdays.length)throw Error('No working dates are available for the November leave requests.');
  const annual=(await client.query("SELECT id FROM leave_types WHERE code='ANNUAL' AND active")).rows[0]?.id;
  if(!annual)throw Error('Enable annual leave before seeding November.');
  const projectIds:string[]=[];
  for(const [index,name] of projectNames.entries()){
   const company=(await client.query('INSERT INTO companies(name) VALUES($1) ON CONFLICT(name) DO NOTHING RETURNING id',[name])).rows[0]
    ??(await client.query('SELECT id FROM companies WHERE name=$1 AND active',[name])).rows[0];
   const project=(await client.query('INSERT INTO projects(company_id,code,name,description) VALUES($1,$2,$3,$4) RETURNING id',[company.id,'NOV26-'+(index+1),name,'November 2026 local test project'])).rows[0];
   projectIds.push(project.id);
  }
  for(const [index,user] of users.entries()){
   const lead=resolve(user.lead),primaryHr=resolve(management[user.projects[0]].login);
   const reportingManager=user.login==='a.kishore'?null:lead;
   await client.query('INSERT INTO employee_hierarchy(employee_id,manager_id,leave_approver_id,hr_partner_id) VALUES($1,$2,$3,$4)',[user.id,reportingManager,lead,primaryHr===user.id?lead:primaryHr]);
   const assignments:{id:string;approver:string}[]=[];
   for(const project of user.projects){
    const approver=user.role==='Employee'?resolve(management[project].login):lead;
    const assignment=(await client.query("INSERT INTO project_assignments(employee_id,project_id,approver_id,starts_on) VALUES($1,$2,$3,'2026-10-01') RETURNING id",[user.id,projectIds[project],approver])).rows[0];
    assignments.push({id:assignment.id,approver});
   }
   const leaveDate=workdays[(index*7+3)%workdays.length];
   // Keep at least one pending request in each management inbox.
   const leaveStatus=index>=50?(index<53?'Pending':'Approved'):index%5===0?'Pending':index%7===0?'Declined':'Approved';
   const leave=(await client.query(
    `INSERT INTO leave_requests(employee_id,leave_type_id,approver_id,starts_on,ends_on,half_day,requested_units,reason,created_at)
     VALUES($1,$2,$3,$4,$4,false,2,'November 2026 test data',$4::date-interval '3 days') RETURNING id`,[user.id,annual,lead,leaveDate])).rows[0];
   if(leaveStatus!=='Pending'){
    if(leaveStatus==='Approved')await client.query("INSERT INTO leave_ledger(request_id,employee_id,leave_type_id,year,units,event) VALUES($1,$2,$3,2026,-2,'Taken')",[leave.id,user.id,annual]);
    await client.query('UPDATE leave_requests SET status=$2,decided_at=$3::date-interval \'1 day\',decision_comment=$4 WHERE id=$1',[leave.id,leaveStatus,leaveDate,'November 2026 test decision']);
   }
   for(const [weekIndex,week] of weeks.entries()){
    const dates=monthDays.filter(day=>mondayOf(new Date(day+'T12:00:00Z'))===week);
    const entries=dates.flatMap(day=>{
     if(holidays.has(day)||(day===leaveDate&&leaveStatus!=='Declined'))return [];
     const dayNumber=Number(day.slice(-2)),isWeekend=[0,6].includes(weekday(day));
     if(isWeekend&&(index+dayNumber)%7>1)return [];
     const minutes=(index+dayNumber)%47===0?1440:isWeekend?[137,255,421,617][(index+dayNumber)%4]:[235,385,480,535,665,781,895][(index+dayNumber)%7];
     return splitMinutes(minutes,assignments.length).map((minutes,order)=>({day,minutes,assignment:assignments[order]}));
    });
    if(!entries.length&&!week.startsWith('2026-11'))continue;
    const sheet=(await client.query("INSERT INTO timesheets(employee_id,week_start,notes) VALUES($1,$2,'November 2026 test data') RETURNING id",[user.id,week])).rows[0];
    const location=['Office','Home','Client office'][index%3];
    for(const entry of entries)await client.query(
     "INSERT INTO time_entries(timesheet_id,assignment_id,work_date,minutes,work_location,activity) VALUES($1,$2,$3,$4,$5,'Project delivery')",
     [sheet.id,entry.assignment.id,entry.day,entry.minutes,location]);
   }
  }
  const retired=await client.query(
   "UPDATE employees SET employment_status='Inactive',data_origin='legacy-local',updated_at=now() WHERE auth_source='local' AND email=ANY($1::text[]) RETURNING id",
   [oldLogins]);
  if(retired.rowCount)await client.query('DELETE FROM sessions WHERE employee_id=ANY($1::uuid[])',[retired.rows.map(row=>row.id)]);
  await audit(client,resolve('a.kishore'),'LocalScenarioSeeded','scenario',origin,{accounts:users.length,projectMemberships:users.reduce((sum,user)=>sum+user.projects.length,0),retired:retired.rowCount});
  const text=users.map(user=>user.email+'\nPassword: '+user.password+'\nRole: '+user.role+'\n').join('\n');
  await writeFile(pendingFile,'LOCALHOST ONLY | November 2026 test accounts\n\n'+text,{mode:0o600});
 });
 if(alreadySeeded){try{await access(credentialFile);}catch{await rename(pendingFile,credentialFile);}console.log('November 2026 dataset already exists. Accounts and passwords were preserved.');}
 else {await rename(pendingFile,credentialFile);console.log('Seeded 55 accounts and 67 project memberships. Credentials are in '+credentialFile+'.');}
}
try{await seed();}finally{await pool.end();}

