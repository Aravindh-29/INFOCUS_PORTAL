import {z} from 'zod';
import {pool,transaction,audit} from './db.ts';
import {AppError,ownOrHR,weekDates,type Actor} from '../domain/rules.ts';
import {localToday} from '../domain/policy.ts';
const bodySchema=z.object({weekStart:z.string(),version:z.number().int().min(0),notes:z.string().trim().max(2000).default(''),entries:z.array(z.object({assignmentId:z.uuid().nullable(),activityCode:z.enum(['training','meetings','planning','reporting','others']).optional(),date:z.string(),minutes:z.number().int().min(1).max(1440),workLocation:z.enum(['Office','Home','Client office']),activity:z.string().trim().min(1).max(200)}).refine(e=>e.assignmentId?!e.activityCode:!!e.activityCode,'Choose a project or an internal activity.')).max(100)});
export async function getTimesheet(actor:Actor,weekStart:string,employeeId=actor.id){
 ownOrHR(actor,employeeId);const days=weekDates(weekStart);
 const sheets=await pool.query('SELECT * FROM timesheets WHERE employee_id=$1 AND week_start=$2',[employeeId,weekStart]);
 const sheet=sheets.rows[0];
 const [assignments,entries,holidays,leave]=await Promise.all([
 pool.query(`SELECT a.id,a.employee_id,a.project_id,a.starts_on,a.ends_on,a.removed_on,p.code,p.name,COALESCE(c.name,'No client company') AS company_name,
 p.active AS project_active,LEAST(a.removed_on,p.deleted_on) AS entry_cutoff
 FROM project_assignments a JOIN projects p ON p.id=a.project_id LEFT JOIN companies c ON c.id=p.company_id
 WHERE a.employee_id=$1 AND a.starts_on<=$3 AND (a.ends_on IS NULL OR a.ends_on>=$2)
  AND (LEAST(a.removed_on,p.deleted_on)>GREATEST($2::date,a.starts_on)
   OR (a.removed_on IS NULL AND p.deleted_on IS NULL)
   OR EXISTS(SELECT 1 FROM time_entries te WHERE te.timesheet_id=$4 AND te.assignment_id=a.id))
 ORDER BY p.name`,[employeeId,days[0],days[6],sheet?.id??null]),
 sheet?pool.query('SELECT * FROM time_entries WHERE timesheet_id=$1 ORDER BY work_date',[sheet.id]):Promise.resolve({rows:[]}),
 pool.query('SELECT * FROM holidays WHERE day BETWEEN $1 AND $2',[days[0],days[6]]),
 pool.query(`SELECT starts_on,ends_on,half_day,status,requested_units FROM leave_requests WHERE employee_id=$1 AND status IN ('Pending','Approved') AND starts_on<=$3 AND ends_on>=$2`,[employeeId,days[0],days[6]])]);
 return {sheet:sheet||{id:null,week_start:weekStart,notes:'',version:0},days,assignments:assignments.rows,entries:entries.rows,holidays:holidays.rows,leave:leave.rows};
}
export async function saveTimesheet(actor:Actor,input:unknown){
 const body=bodySchema.parse(input),days=weekDates(body.weekStart);
 return transaction(async client=>{
  await client.query('SELECT id FROM employees WHERE id=$1 FOR UPDATE',[actor.id]);
  const current=(await client.query('SELECT * FROM timesheets WHERE employee_id=$1 AND week_start=$2 FOR UPDATE',[actor.id,body.weekStart])).rows[0];
  if((current?.version||0)!==body.version)throw new AppError('This week changed in another window. Reload before saving.',409);
  const policy=(await client.query('SELECT * FROM work_policies WHERE id=1')).rows[0];
  const today=localToday(policy.timezone);
  if(body.weekStart>today)throw new AppError('Effort can only be saved for today or an earlier date.');
  const leaves=(await client.query(`SELECT *,starts_on::text AS start_key,ends_on::text AS end_key FROM leave_requests
  WHERE employee_id=$1 AND status='Approved' AND starts_on<=$3 AND ends_on>=$2`,[actor.id,days[0],days[6]])).rows;
  await client.query(`SELECT id FROM projects WHERE id IN (SELECT project_id FROM project_assignments WHERE employee_id=$1) ORDER BY id FOR SHARE`,[actor.id]);
  const assignments=(await client.query(`SELECT a.id,a.starts_on::text AS start_key,a.ends_on::text AS end_key,p.active AS project_active,
  COALESCE(c.active,true) AS company_active,LEAST(a.removed_on,p.deleted_on)::text AS entry_cutoff FROM project_assignments a JOIN projects p ON p.id=a.project_id
  LEFT JOIN companies c ON c.id=p.company_id
  WHERE a.employee_id=$1`,[actor.id])).rows;
  const previous=(await client.query<{assignment_id:string|null;activity_code:string|null;work_date:string;minutes:number;work_location:string;activity:string}>(
   'SELECT assignment_id,activity_code,work_date,minutes,work_location,activity FROM time_entries WHERE timesheet_id=$1',[current?.id??null]
  )).rows;
  const entryKey=(id:string|null,code:string|null|undefined,date:string)=>(id??code)+':'+date;
  const savedEntries=new Map(previous.map(entry=>[entryKey(entry.assignment_id,entry.activity_code,entry.work_date),entry]));
  const savedDaily=new Map(days.map(day=>[day,0]));
  for(const entry of previous)savedDaily.set(entry.work_date,(savedDaily.get(entry.work_date)??0)+entry.minutes);
  const workingDays:number[]=policy.working_days||[1,2,3,4,5];
  const daily=new Map(days.map(day=>[day,0])),seen=new Set<string>();
  for(const entry of body.entries){
   if(!days.includes(entry.date))throw new AppError('Every entry must belong to this week.');
   const key=entryKey(entry.assignmentId,entry.activityCode,entry.date);
   if(seen.has(key))throw new AppError('A project can have only one entry per day.');
   seen.add(key);
   const saved=savedEntries.get(key);
   if(entry.date>today){
    if(!saved||entry.minutes!==saved.minutes||entry.workLocation!==saved.work_location||entry.activity!==saved.activity){
     throw new AppError('Effort can only be saved for today or an earlier date.');
    }
    continue;
   }
   const savedMinutes=saved?.minutes??0;
   if(entry.minutes>savedMinutes&&!policy.weekend_entry_enabled&&!workingDays.includes(new Date(entry.date+'T12:00:00Z').getUTCDay()))throw new AppError('Optional non-working-day effort entry is disabled in company configuration.');
   const a=assignments.find(a=>a.id===entry.assignmentId);
   const alreadySaved=savedMinutes>0;
   if(entry.assignmentId&&(!a||(!alreadySaved&&(!a.project_active||!a.company_active||entry.date<a.start_key||(a.end_key&&entry.date>a.end_key)||(a.entry_cutoff&&entry.date>=a.entry_cutoff)))))throw new AppError('A selected project is not assigned to you on that date.',403);
   const fullLeave=leaves.some(l=>entry.date>=l.start_key&&entry.date<=l.end_key&&!l.half_day);
   if(fullLeave&&entry.minutes>savedMinutes)throw new AppError('Hours cannot be entered on a day of approved full-day leave.');
   daily.set(entry.date,daily.get(entry.date)!+entry.minutes);
  }
  for(const day of days){
   const leaveUnits=leaves.filter(l=>day>=l.start_key&&day<=l.end_key).reduce((sum,l)=>sum+(l.half_day?1:2),0);
   if(leaveUnits&&daily.get(day)!>Math.max(savedDaily.get(day)!,0,policy.daily_minutes-leaveUnits*policy.daily_minutes/2))throw new AppError('Hours exceed the working time remaining after approved leave.');
  }
  if([...daily.values()].some(minutes=>minutes>1440))throw new AppError('Combined effort across all projects and activities cannot exceed 24 hours per day.');
  let id=current?.id;
  if(!id)id=(await client.query('INSERT INTO timesheets(employee_id,week_start) VALUES($1,$2) RETURNING id',[actor.id,body.weekStart])).rows[0].id;
  // Preserve previously saved future entries until their dates become editable.
  await client.query('DELETE FROM time_entries WHERE timesheet_id=$1 AND work_date<=$2',[id,today]);
  for(const e of body.entries.filter(entry=>entry.date<=today))await client.query('INSERT INTO time_entries(timesheet_id,assignment_id,work_date,minutes,work_location,activity,activity_code) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,e.assignmentId,e.date,e.minutes,e.workLocation,e.activity,e.activityCode||null]);
  await client.query('UPDATE timesheets SET notes=$2,version=version+1,updated_at=now() WHERE id=$1',[id,body.notes]);
  const preservedMinutes=previous.reduce((sum,entry)=>sum+(entry.work_date>today?entry.minutes:0),0);
  await audit(client,actor.id,'TimesheetSaved','timesheet',id,{week:body.weekStart,minutes:[...daily.values()].reduce((a,b)=>a+b,preservedMinutes)});
  return {id,status:'Saved'};
 });
}
