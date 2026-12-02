import ExcelJS from 'exceljs';
import {createReadStream,createWriteStream} from 'node:fs';
import {readFile,unlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {finished} from 'node:stream/promises';
import type {PoolClient} from 'pg';
import {hr,AppError,admin,type Actor} from '../domain/rules.ts';
import {withReportExport} from './reports.ts';
import {withLeaveReportExport} from './leave-reports.ts';
import {transaction,audit} from './db.ts';
import {hierarchyPeople,hierarchyReady} from './hierarchy.ts';

type DataRow=Record<string,unknown>;
type Columns=Array<[header:string,key:string,width?:number]>;
type Batches=AsyncIterable<DataRow[]>|Iterable<DataRow[]>;
const maxDataRows=1048575;

async function writeRows(book:ExcelJS.stream.xlsx.WorkbookWriter,title:string,columns:Columns,batches:Batches,
 check:()=>void,format:(row:DataRow)=>DataRow=row=>row){
 let part=0,count=0;
 function newSheet(){
  part++;
  const sheet=book.addWorksheet(part===1?title:`${title} (${part})`,{views:[{state:'frozen',ySplit:1}]});
  sheet.columns=columns.map(([header,key,width=22])=>({header,key,width}));
  const header=sheet.getRow(1);
  header.font={bold:true,color:{argb:'FFFFFFFF'}};
  header.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF6734B5'}};
  header.height=25;
  header.commit();
  return sheet;
 }
 let sheet=newSheet();
 function endSheet(){
  sheet.autoFilter={from:{row:1,column:1},to:{row:count+1,column:columns.length}};
  sheet.commit();
 }
 for await(const batch of batches){
  check();
  for(const item of batch){
   if(count===maxDataRows){endSheet();sheet=newSheet();count=0}
   const row=sheet.addRow(format(item));
   if(count%2===1)row.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF7F3FC'}};
   row.alignment={vertical:'top',wrapText:true};
   row.commit();
   count++;
  }
 }
 endSheet();
}

async function* masterRows(client:PoolClient,sql:string){
 // Only fixed queries below reach this cursor. Each sheet finishes before the next opens.
 await client.query('DECLARE report_master_rows NO SCROLL CURSOR FOR '+sql);
 try{
  while(true){
   const {rows}=await client.query('FETCH FORWARD 1000 FROM report_master_rows');
   if(!rows.length)break;
   yield rows;
  }
 }finally{await client.query('CLOSE report_master_rows')}
}

const groupColumns:Columns=[
 ['Name','name',35],['Recorded hours','hours'],['Employees','employeeCount'],['Projects','projectCount'],
];

type MasterSheet={name:string;columns:Columns;sql:string;format?:(row:DataRow)=>DataRow};
const masterSheets:MasterSheet[]=[
 {name:'Employees',columns:[['Name','display_name'],['Email','email',35],['Employee ID','employee_number'],['Department','department'],
  ['Job title','job_title'],['Location','location'],['Phone','phone'],['Primary skill','primary_skill'],['Additional skills','additional_skills',40],
  ['Roles','roles'],['Status','employment_status'],['Identity source','auth_source']],
  sql:`SELECT display_name,email,employee_number,department,job_title,location,phone,primary_skill,additional_skills,
    array_to_string(roles,', ') AS roles,employment_status,auth_source FROM employees ORDER BY display_name,id`},
 {name:'Projects',columns:[['Client','client'],['Code','code'],['Project','name'],['Location','location'],['Description','description',40],
  ['Active','active'],['Deleted on','deleted_on']],
  sql:`SELECT c.name AS client,p.code,p.name,p.location,p.description,p.active AND p.deleted_on IS NULL AS active,p.deleted_on
    FROM projects p LEFT JOIN companies c ON c.id=p.company_id ORDER BY p.name,p.id`},
 {name:'Assignments',columns:[['Employee','employee'],['Client','client'],['Project','project'],['Start','starts_on'],['End','ends_on'],
  ['Removed or deleted on','cutoff']],
  sql:`SELECT e.display_name AS employee,p.name AS project,c.name AS client,a.starts_on,a.ends_on,
    LEAST(a.removed_on,p.deleted_on) AS cutoff FROM project_assignments a
    JOIN employees e ON e.id=a.employee_id JOIN projects p ON p.id=a.project_id LEFT JOIN companies c ON c.id=p.company_id`},
 {name:'Hierarchy',columns:[['Employee','employee'],['Manager','manager'],['Leave approver','leave_approver'],['HR Manager','hr_partner'],['Hierarchy defined','defined']],
  sql:`SELECT e.display_name AS employee,m.display_name AS manager,CASE WHEN ${hierarchyReady} THEN m.display_name END AS leave_approver,
    hr.display_name AS hr_partner,${hierarchyReady} AS defined
    FROM employees e LEFT JOIN employee_hierarchy h ON h.employee_id=e.id ${hierarchyPeople}`},
 {name:'Entitlements',columns:[['Leave type','leave_type'],['Annual days','annual_days'],['Active','active']],
  sql:`SELECT name AS leave_type,CASE WHEN requires_balance THEN default_days::float8 END AS annual_days,active
    FROM leave_types WHERE removed_at IS NULL ORDER BY name`},
 {name:'Holidays',columns:[['Date','day'],['Name','name']],sql:'SELECT day,name FROM holidays ORDER BY day'},
 {name:'Clients',columns:[['Name','name'],['Registration','registration_number'],['Active','active']],
  sql:'SELECT name,registration_number,active FROM companies ORDER BY name'},
 {name:'Leave balances',columns:[['Employee','employee'],['Leave type','leave_type'],['Year','year'],['Entitled days','entitled'],
  ['Used days','used'],['Pending days','pending'],['Available days','available']],
  sql:`WITH used AS (
     SELECT employee_id,leave_type_id,year,sum(-units)::float8/2 AS days FROM leave_ledger GROUP BY employee_id,leave_type_id,year
    ), pending AS (
     SELECT employee_id,leave_type_id,extract(year FROM starts_on)::int AS year,sum(requested_units)::float8/2 AS days
     FROM leave_requests WHERE status='Pending' GROUP BY employee_id,leave_type_id,extract(year FROM starts_on)
    ), balance_keys AS (
     SELECT e.id AS employee_id,l.id AS leave_type_id,EXTRACT(YEAR FROM now() AT TIME ZONE wp.timezone)::int AS year
     FROM employees e CROSS JOIN leave_types l CROSS JOIN work_policies wp
     WHERE e.employment_status='Active' AND l.active AND wp.id=1
     UNION
     SELECT employee_id,leave_type_id,year FROM used
     UNION
     SELECT employee_id,leave_type_id,year FROM pending
    )
    SELECT e.display_name AS employee,l.name AS leave_type,b.year,
     CASE WHEN l.requires_balance THEN l.default_days::float8 END AS entitled,
     COALESCE(u.days,0) AS used,COALESCE(p.days,0) AS pending,
     CASE WHEN l.requires_balance THEN l.default_days::float8-COALESCE(u.days,0)-COALESCE(p.days,0) END AS available
    FROM balance_keys b JOIN employees e ON e.id=b.employee_id JOIN leave_types l ON l.id=b.leave_type_id
    LEFT JOIN used u USING(employee_id,leave_type_id,year) LEFT JOIN pending p USING(employee_id,leave_type_id,year)
    ORDER BY e.display_name,l.name,b.year`},
];
const adminSheets:MasterSheet[]=[
 {name:'Audit events',columns:[['Time','created_at'],['Actor','actor'],['Action','action'],['Record type','entity_type'],['Record ID','entity_id',40]],
  sql:`SELECT a.created_at,e.display_name AS actor,a.action,a.entity_type,a.entity_id FROM audit_events a
    LEFT JOIN employees e ON e.id=a.actor_id ORDER BY a.id DESC`},
 {name:'Leave types',columns:[['Code','code'],['Name','name'],['Default days','default_days'],['Balance required','requires_balance'],
  ['Half days','allow_half_day'],['Paid','paid'],['Active','active'],['Auto approval','auto_approve'],['Approval wait (hours)','approval_wait_hours'],['Removed at','removed_at']],
  sql:'SELECT code,name,default_days,requires_balance,allow_half_day,paid,active,auto_approve,approval_wait_hours,removed_at FROM leave_types ORDER BY name'},
];
const leaveMasterNames=new Set(['Employees','Hierarchy','Entitlements','Holidays','Leave balances']);
const timeMasterNames=new Set(['Employees','Projects','Assignments','Holidays','Clients']);
const leaveGroupColumns:Columns=[['Name','name',35],['Days in period','days'],['Requests','requests'],['Employees','employee_count']];

async function workbookFile(actor:Actor,params:URLSearchParams,signal?:AbortSignal){
 if(!hr(actor))throw new AppError('HR or Administrator access is required.',403);
 signal?.throwIfAborted();
 const path=join(tmpdir(),`infocus-report-${randomUUID()}.xlsx`);
 const output=createWriteStream(path,{flags:'wx',mode:0o600});
 let writeError:Error|undefined;
 const closed=finished(output).catch(error=>{writeError=error});
 function check(){signal?.throwIfAborted();if(writeError)throw writeError}
 try{
  const book=new ExcelJS.stream.xlsx.WorkbookWriter({stream:output,useStyles:true,useSharedStrings:false});
  book.creator='INFOCUS Company Portal';
  const add=(name:string,columns:Columns,rows:Batches,format?:(row:DataRow)=>DataRow)=>writeRows(book,name,columns,rows,check,format);
  const isLeave=params.get('kind')==='leave',full=params.get('scope')==='all';
  const addMaster=async(client:PoolClient)=>{
   for(const sheet of masterSheets.filter(sheet=>(isLeave?leaveMasterNames:timeMasterNames).has(sheet.name))){
    await add(sheet.name,sheet.columns,masterRows(client,sheet.sql),sheet.format);
   }
   if(admin(actor)){
    const [events,types]=adminSheets;
    const auditTypes=isLeave?"'leave','leave_type','leave_balance','holiday'":"'timesheet','project','assignment','company'";
    await add(events.name,events.columns,masterRows(client,events.sql.replace('ORDER BY a.id DESC',`WHERE a.entity_type IN (${auditTypes}) ORDER BY a.id DESC`)));
    if(isLeave)await add(types.name,types.columns,masterRows(client,types.sql));
   }
  };
  const meta=isLeave?await withLeaveReportExport(actor,params,async({report,batches,client})=>{
   await add('Read me',[['Setting','setting'],['Value','value',100]],[[
    {setting:'Period',value:report.from+' to '+report.to},
    {setting:'Generated',value:new Date().toISOString()},
    {setting:'Data',value:report.source?'November 2026 test data':'All portal records'},
    {setting:'Scope',value:'Days in period follow the current work calendar and project assignment dates. Requested days are the original request totals.'},
   ]]);
   await add('Summary',[['Days in period','days'],['Requests','requests'],['Employees','employees'],['Approved days','approvedDays']],[[report.summary]]);
   await add('Leave requests',[['Employee','employee'],['Email','email',32],['Type','leave_type'],['Start','starts_on'],['End','ends_on'],
    ['Days in period','days'],['Requested days','requested_days'],['Status','status'],['Approver','approver'],['Decision source','decision_source']],batches('leaves'));
   await add('By employee',leaveGroupColumns,batches('leaveEmployees'));
   await add('By leave type',leaveGroupColumns,batches('leaveTypes'));
   await add('By status',leaveGroupColumns,batches('leaveStatuses'));
   await add('Leave over time',[['Period starting','date'],['Leave type','type'],['Days in period','days']],
    report.trendByType.map(series=>series.points.map(point=>({...point,type:series.name}))));
   if(full)await addMaster(client);
   return {from:report.from,to:report.to,entries:report.summary.requests};
  }):await withReportExport(actor,params,async({report,batches,client})=>{
   await add('Read me',[['Setting','setting'],['Value','value',85]],[[
    {setting:'Period',value:report.from+' to '+report.to},
    {setting:'Generated',value:new Date().toISOString()},
    {setting:'Data',value:report.source?'November 2026 test data':'All portal records'},
    {setting:'Scope',value:'Effort and project members follow the selected filters. The full workbook also includes authorised timesheet reference data.'},
   ]]);
   await add('Effort entries',[['Employee','employee'],['Email','email',32],['Client','client'],['Project','project',32],
    ['Date','work_date'],['Hours','hours'],['Activity','activity',35],['Work location','work_location'],['Data source','data_origin']],
    batches('entries'),r=>({...r,hours:Number(r.minutes)/60}));
   await add('By employee',groupColumns,batches('employees'));
   await add('By project',groupColumns,batches('projects'));
   await add('By month',[['Month','month'],['Recorded hours','hours']],[report.byMonth]);
   await add('Project members',[['Project','project'],['Client','client'],['Employee','employee'],['Email','email',32],
    ['Role','role'],['Recorded hours','hours']],batches('members'));
   if(full){
    await addMaster(client);
    if(admin(actor)){
     const {rows:[policy]}=await client.query('SELECT * FROM work_policies WHERE id=1');
     await add('Configuration',[['Setting','setting',35],['Value','value',55]],[Object.entries(policy).filter(([setting])=>!['auto_approve_time','auto_approve_leave','auto_approve_after_hours','enforce_expected_hours','allow_reopen_approved'].includes(setting)).map(([setting,value])=>
      ({setting,value:Array.isArray(value)?value.join(', '):String(value)}))]);
    }
   }
   return {from:report.from,to:report.to,entries:report.summary.entries};
  });
  check();
  await book.commit();
  await closed;
  check();
  await transaction(c=>audit(c,actor.id,'ReportExported','report',meta.from+':'+meta.to,
   {scope:params.get('scope')||'filtered',kind:isLeave?'leave':'time',entries:meta.entries}));
  return path;
 }catch(error){
  output.destroy();
  await closed;
  await unlink(path).catch(()=>{});
  throw error;
 }
}

export async function exportWorkbook(actor:Actor,params:URLSearchParams){
 const path=await workbookFile(actor,params);
 try{return await readFile(path)}finally{await unlink(path)}
}

export async function downloadWorkbook(actor:Actor,params:URLSearchParams,signal:AbortSignal){
 const path=await workbookFile(actor,params,signal);
 const file=createReadStream(path,{signal});
 file.once('close',()=>{void unlink(path).catch(()=>{})});
 return new Response(Readable.toWeb(file) as ReadableStream<Uint8Array>,{headers:{
  'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'Content-Disposition':`attachment; filename="INFOCUS-${params.get('kind')==='leave'?'leave':'timesheet'}-report.xlsx"`,
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
 }});
}
