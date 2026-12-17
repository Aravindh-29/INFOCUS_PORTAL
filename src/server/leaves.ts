import {z} from 'zod';
import type {PoolClient} from 'pg';
import {pool,transaction,audit} from './db.ts';
import {AppError,workingDates,validDate,requireReview,type Actor} from '../domain/rules.ts';
import {hierarchyPeople,hierarchyReady} from './hierarchy.ts';
import {assertNoWfh} from './wfh.ts';
// Every approval entry point checks current reviewer eligibility against the database.
export const leaveReviewerSql=(parameter:string)=>`r.employee_id<>${parameter} AND EXISTS (
 SELECT 1 FROM employees reviewer WHERE reviewer.id=${parameter} AND reviewer.employment_status='Active'
 AND ((r.approver_id=reviewer.id AND reviewer.roles && ARRAY['Approver','HR','Admin']::text[])
 OR (r.hr_approver_id=reviewer.id AND 'HR'=ANY(reviewer.roles))))`;
export const leaveDetailsSql=`SELECT r.*,lt.name AS leave_name,e.display_name AS employee_name,e.email AS employee_email,
 ap.display_name AS manager_name,hp.display_name AS hr_approver_name,decider.display_name AS decided_by_name,
 CASE WHEN r.status='Pending' THEN concat_ws(' / ',ap.display_name,CASE WHEN hp.id<>ap.id THEN hp.display_name END)
 WHEN r.decision_source='Automatic' THEN 'Automatic approval policy'
 ELSE COALESCE(decider.display_name,CASE WHEN r.status='Cancelled' THEN e.display_name ELSE ap.display_name END) END AS approver_name
 FROM leave_requests r JOIN leave_types lt ON lt.id=r.leave_type_id JOIN employees e ON e.id=r.employee_id
 JOIN employees ap ON ap.id=r.approver_id LEFT JOIN employees hp ON hp.id=r.hr_approver_id
 LEFT JOIN employees decider ON decider.id=r.decided_by`;
export async function balances(employeeId:string,year:number,client:Pick<typeof pool,'query'>=pool,includeType?:string){return (await client.query(`SELECT lt.*,(CASE WHEN lt.requires_balance THEN lt.default_days*2 ELSE 0 END)::int AS entitled_units,
 COALESCE((SELECT sum(-l.units) FROM leave_ledger l WHERE l.employee_id=$1 AND l.leave_type_id=lt.id AND l.year=$2),0)::int AS used_units,
 COALESCE((SELECT sum(r.requested_units) FROM leave_requests r WHERE r.employee_id=$1 AND r.leave_type_id=lt.id AND r.status='Pending' AND extract(year FROM r.starts_on)=$2),0)::int AS pending_units
 FROM leave_types lt WHERE lt.active OR lt.id=$3 ORDER BY lt.name`,[employeeId,year,includeType??null])).rows.map(r=>({...r,available_units:r.entitled_units-r.used_units-r.pending_units}));}
export async function recordLeaveTaken(client:PoolClient,request:{id:string;employee_id:string;leave_type_id:string;start_key:string;requested_units:number}){
 await client.query("INSERT INTO leave_ledger(request_id,employee_id,leave_type_id,year,units,event) VALUES($1,$2,$3,$4,$5,'Taken')",
  [request.id,request.employee_id,request.leave_type_id,Number(request.start_key.slice(0,4)),-request.requested_units]);
}
export async function requestLeave(actor:Actor,input:unknown){const body=z.object({leaveTypeId:z.uuid(),startsOn:z.string(),endsOn:z.string(),halfDay:z.boolean().default(false),period:z.enum(['AM','PM']).optional(),reason:z.string().trim().min(3).max(1000)}).parse(input);return transaction(async client=>{
 validDate(body.startsOn);validDate(body.endsOn);
 await client.query('SELECT id FROM employees WHERE id=$1 FOR UPDATE',[actor.id]);
 const holidays=(await client.query('SELECT day::text FROM holidays WHERE day BETWEEN $1 AND $2',[body.startsOn,body.endsOn])).rows.map(r=>r.day);
 const leavePolicy=(await client.query('SELECT * FROM work_policies WHERE id=1')).rows[0];const days=workingDates(body.startsOn,body.endsOn,holidays,leavePolicy.working_days),year=Number(body.startsOn.slice(0,4));
 if(body.startsOn.slice(0,4)!==body.endsOn.slice(0,4))throw new AppError('Submit separate requests for each calendar year.');
 if(!days.length)throw new AppError('Choose at least one working day.');
 await assertNoWfh(client,actor.id,days);
 if(body.halfDay&&(body.startsOn!==body.endsOn||!body.period))throw new AppError('Half-day leave needs one date and an AM or PM selection.');
 const units=body.halfDay?1:days.length*2;
 const type=(await client.query('SELECT * FROM leave_types WHERE id=$1 AND active FOR SHARE',[body.leaveTypeId])).rows[0];if(!type)throw new AppError('Choose an active leave type.');if(body.halfDay&&!type.allow_half_day)throw new AppError('Half-day requests are disabled for this leave type.');
 const duplicate=await client.query(`SELECT id FROM leave_requests WHERE employee_id=$1 AND status IN ('Pending','Approved') AND starts_on<=$3 AND ends_on>=$2
 AND (NOT half_day OR NOT $4::boolean OR half_day_period=$5)`,[actor.id,body.startsOn,body.endsOn,body.halfDay,body.period||null]);
 if(duplicate.rowCount)throw new AppError('These dates overlap an existing request.',409);
 const times=await client.query(`SELECT te.work_date::text AS day,sum(te.minutes)::int AS minutes FROM time_entries te JOIN timesheets t ON t.id=te.timesheet_id
 WHERE t.employee_id=$1 AND te.work_date BETWEEN $2 AND $3 GROUP BY te.work_date`,[actor.id,body.startsOn,body.endsOn]);
 if(times.rows.some(r=>days.includes(r.day)&&r.minutes>(body.halfDay?leavePolicy.daily_minutes/2:0)))throw new AppError('These dates conflict with saved work hours. Resolve the timesheet first.',409);
 const available=(await balances(actor.id,year,client as unknown as Pick<typeof pool,'query'>)).find(b=>b.id===type.id);
 if(type.requires_balance&&available.available_units<units)throw new AppError('This request exceeds your available balance for this leave type.');
 const hierarchy=(await client.query(`SELECT h.manager_id,h.hr_partner_id FROM employee_hierarchy h ${hierarchyPeople}
  WHERE h.employee_id=$1 AND ${hierarchyReady}`,[actor.id])).rows[0];
 if(!hierarchy)throw new AppError('Ask an Admin to set your Manager and HR Manager before requesting leave.');
 const immediate=type.auto_approve&&type.approval_wait_hours===0;
 const status=immediate?'Approved':'Pending';
 const {rows:[result]}=await client.query(`INSERT INTO leave_requests(
  employee_id,leave_type_id,approver_id,starts_on,ends_on,half_day,half_day_period,requested_units,reason,status,decision_source,decision_comment,decided_at,hr_approver_id)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,CASE WHEN $10='Approved' THEN now() END,$13)
  RETURNING id,employee_id,leave_type_id,starts_on::text AS start_key,requested_units`,
  [actor.id,type.id,hierarchy.manager_id,body.startsOn,body.endsOn,body.halfDay,body.period||null,units,body.reason,status,
   immediate?'Automatic':'Manual',immediate?'Automatically approved on submission.':'',hierarchy.hr_partner_id]);
 await audit(client,actor.id,'LeaveRequested','leave',result.id,{units,type:type.code});
 if(immediate){
  await recordLeaveTaken(client,result);
  await audit(client,null,'LeaveAutoApproved','leave',result.id,{waitHours:0});
 }
 return {id:result.id,requestedUnits:units,status};
 });}
export async function reviewLeave(actor:Actor,input:unknown){requireReview(actor);const body=z.object({id:z.uuid(),decision:z.enum(['Approved','Declined','Cancelled']),comment:z.string().trim().max(1000).default('')}).parse(input);if(body.decision!=='Approved'&&!body.comment)throw new AppError('Add a reason when declining or cancelling leave.');return transaction(async client=>{
 const lookup=(await client.query('SELECT employee_id FROM leave_requests WHERE id=$1',[body.id])).rows[0];if(!lookup)throw new AppError('Leave request not found.',404);
 await client.query('SELECT id FROM employees WHERE id=$1 FOR UPDATE',[lookup.employee_id]);
 const request=(await client.query('SELECT *,starts_on::text AS start_key,ends_on::text AS end_key FROM leave_requests WHERE id=$1 FOR UPDATE',[body.id])).rows[0];
 if(!(await client.query(`SELECT 1 FROM leave_requests r WHERE r.id=$2 AND ${leaveReviewerSql('$1')}`,[actor.id,request.id])).rowCount)throw new AppError('This request is not assigned to you.',403);
 if(request.status!=='Pending')throw new AppError('This request has already been processed.',409);
 if(body.decision==='Approved'){
  await client.query('SELECT id FROM leave_types WHERE id=$1 FOR SHARE',[request.leave_type_id]);
  const current=(await balances(request.employee_id,Number(request.start_key.slice(0,4)),client as unknown as Pick<typeof pool,'query'>,request.leave_type_id)).find(b=>b.id===request.leave_type_id);
  if(current.requires_balance&&current.available_units<0)throw new AppError('This request exceeds the current company allowance.',409);
  const conflicts=await client.query(`SELECT 1 FROM time_entries te JOIN timesheets t ON t.id=te.timesheet_id WHERE t.employee_id=$1 AND te.work_date BETWEEN $2 AND $3 GROUP BY te.work_date HAVING sum(te.minutes)>$4`,[request.employee_id,request.start_key,request.end_key,request.half_day?(await client.query('SELECT daily_minutes/2 AS half FROM work_policies WHERE id=1')).rows[0].half:0]);
  if(conflicts.rowCount)throw new AppError('Saved work hours conflict with this leave request.',409);
  await recordLeaveTaken(client,request);
 }
 await client.query("UPDATE leave_requests SET status=$2,decision_comment=$3,decided_at=now(),decided_by=$4,decision_source='Manual' WHERE id=$1",[request.id,body.decision,body.comment,actor.id]);
 await audit(client,actor.id,'Leave'+body.decision,'leave',request.id,{comment:body.comment});return {ok:true};
 });}
export async function cancelLeave(actor:Actor,id:string){z.uuid().parse(id);return transaction(async client=>{
 await client.query('SELECT id FROM employees WHERE id=$1 FOR UPDATE',[actor.id]);
 const r=(await client.query('SELECT *,starts_on::text AS start_key FROM leave_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
 if(!r||r.employee_id!==actor.id)throw new AppError('Leave request not found.',404);
 if(!['Pending','Approved'].includes(r.status))throw new AppError('This request cannot be cancelled.',409);
 const timezone=(await client.query('SELECT timezone FROM work_policies WHERE id=1')).rows[0].timezone;const today=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 if(r.status==='Approved'&&r.start_key<=today)throw new AppError('Contact HR to correct leave that has already started.');
 if(r.status==='Approved')await client.query("INSERT INTO leave_ledger(request_id,employee_id,leave_type_id,year,units,event) VALUES($1,$2,$3,$4,$5,'Restored')",[r.id,r.employee_id,r.leave_type_id,Number(r.start_key.slice(0,4)),r.requested_units]);
 await client.query("UPDATE leave_requests SET status='Cancelled',decision_source='Manual',decided_by=$2,decided_at=now(),decision_comment='Cancelled by the employee.' WHERE id=$1",[r.id,actor.id]);await audit(client,actor.id,'LeaveCancelled','leave',r.id);return {ok:true};
 });}
