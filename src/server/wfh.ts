import {z} from 'zod';
import type {PoolClient} from 'pg';
import {pool,transaction,audit} from './db.ts';
import {AppError,hr,canApprove,workingDates,validDate,type Actor} from '../domain/rules.ts';
import {localToday} from '../domain/policy.ts';
import type {WfhEmployeeDays} from '../domain/report-table.ts';

type RequestRow={id:string;employee_id:string;employee_name:string;starts_on:string;ends_on:string;working_dates:string[];status:string;decision_by?:string;decided_at?:Date|string|null};
export type WfhSummary=WfhEmployeeDays & {
 employee_number:string|null;department:string;
 approved_elapsed_days:number;home_days:number;home_minutes:number;
};
const detail=`SELECT r.*,ARRAY(SELECT day::text FROM unnest(r.working_dates) day ORDER BY day) AS working_dates,
 e.display_name AS employee_name,e.employee_number,e.department,
 d.display_name AS decision_by,cardinality(r.working_dates) AS days,
 COALESCE((SELECT json_agg(json_build_object('id',p.id,'name',p.display_name) ORDER BY a.position)
 FROM wfh_request_approvers a JOIN employees p ON p.id=a.approver_id WHERE a.request_id=r.id),'[]'::json) AS approvers
 FROM wfh_requests r JOIN employees e ON e.id=r.employee_id LEFT JOIN employees d ON d.id=r.decided_by`;

// Completed snapshots remain history; pending access also requires the current internal hierarchy.
export function wfhReviewerSql(parameter:string){return `EXISTS(SELECT 1 FROM wfh_request_approvers a
 WHERE a.request_id=r.id AND a.approver_id=${parameter}
 AND (r.status<>'Pending' OR EXISTS(SELECT 1 FROM portal_wfh_reviewers(r.employee_id) current_reviewer WHERE current_reviewer.person=${parameter})))`;}

async function eligible(c:PoolClient,employeeId:string,ids:string[]){
 if(!ids.length||ids.length>2||new Set(ids).size!==ids.length)throw new AppError('Assign an eligible Manager and HR Manager in Define hierarchy.');
 const people=await c.query(`SELECT id FROM employees WHERE id=ANY($1::uuid[]) AND id<>$2 AND employment_status='Active'
 AND roles && ARRAY['Approver','HR','Admin']::text[]`,[ids,employeeId]);
 if(people.rowCount!==ids.length)throw new AppError('Assign active internal reviewers. You cannot approve your own request.');
}

export async function notifyWfh(c:PoolClient,r:RequestRow,event:string,actionText:string){
 const recipients=(await c.query('SELECT approver_id FROM wfh_request_approvers WHERE request_id=$1 ORDER BY position',[r.id])).rows.map(p=>p.approver_id as string);
 for(const id of new Set([r.employee_id,...recipients])){
  const mine=id===r.employee_id,action=r.status==='Pending'&&(event==='submitted'||event.startsWith('rerouted:'))&&!mine;
  const owner=mine?'Your work from home request':r.employee_name+"'s work from home request";
  const message=event.startsWith('rerouted:')?'The reviewers for '+(mine?'your':r.employee_name+"'s")+' work from home request have changed. The request is still waiting for approval.':event==='submitted'?(mine?'Your work from home request has been created and is waiting for approval.':r.employee_name+' has submitted a work from home request for your review.'):owner+' has been '+r.status.toLowerCase()+'.';
  const context={employee_name:r.employee_name,start_date:r.starts_on,end_date:r.ends_on,days:r.working_dates.length,status:r.status,
   message,decision_by:r.status==='Cancelled'?r.employee_name:r.decision_by??'',decision_at:r.status!=='Cancelled'&&r.decided_at?new Date(r.decided_at).toISOString():'',action_text:action?'Please sign in to approve or reject this request. '+actionText:event==='submitted'?'You will receive an email when a decision is recorded. You can view the current status in INFOCUS.':actionText,
   action_path:mine?'/?section=myTime&view=Work+from+home':'/?section=Approvals&view=WFH+approvals',request_id:r.id};
  const key=`wfh:${r.id}:${event}`;
  await c.query(`INSERT INTO notifications(recipient_id,event_key,kind,target_type,target_id,title,message)
   VALUES($1,$2,$3,'wfh',$4,$5,$6) ON CONFLICT(recipient_id,event_key) DO NOTHING`,
   [id,key,action?'approval':'update',r.id,action?'Work-from-home approval requested':`Work-from-home request ${r.status.toLowerCase()}`,
    `${r.employee_name} · ${r.starts_on} – ${r.ends_on} · ${r.working_dates.length} day(s). ${actionText}`]);
  await c.query('SELECT portal_queue_templated_mail($1,$2,$3,$4,$5::jsonb)',
   [id,key,'other',action?'wfh_action':event==='submitted'?'wfh_received':'wfh_update',JSON.stringify(context)]);
 }
 if(!event.startsWith('rerouted:'))await c.query('SELECT portal_queue_client_mail($1,$2,$3,$4,$5::jsonb)',
  [r.employee_id,`wfh-client:${r.id}:${event}`,'other','wfh_client_update',JSON.stringify({employee_name:r.employee_name,
   start_date:r.starts_on,end_date:r.ends_on,days:r.working_dates.length,status:r.status,request_id:r.id,
   message:event==='submitted'?r.employee_name+' has submitted a work from home request. It is waiting for approval.':r.employee_name+"'s work from home request has been "+r.status.toLowerCase()+'.'})]);
}

export async function setWfhApprovers(c:PoolClient,employeeId:string,ids:string[]){
 // Serialize reviewer changes with submissions and decisions for this employee.
 await c.query('SELECT id FROM employees WHERE id=$1 FOR UPDATE',[employeeId]);
 const hierarchyIds=(await c.query('SELECT person FROM portal_wfh_reviewers($1) ORDER BY reviewer_position',[employeeId])).rows.map(p=>p.person as string);
 if(ids.length!==hierarchyIds.length||ids.some(id=>!hierarchyIds.includes(id)))throw new AppError('WFH approvals use the assigned Manager and HR Manager.');
 if(ids.length)await eligible(c,employeeId,ids);
 const pending=(await c.query(`${detail} WHERE r.employee_id=$1 AND r.status='Pending' ORDER BY r.id FOR UPDATE OF r`,[employeeId])).rows;
 if(!ids.length&&pending.length)throw new AppError('Keep at least one WFH approver while requests are pending.');
 const before=(await c.query('SELECT approver_id FROM wfh_approvers WHERE employee_id=$1 ORDER BY position',[employeeId])).rows.map(p=>p.approver_id);
 if(before.join()===ids.join())return;
 await c.query('DELETE FROM wfh_approvers WHERE employee_id=$1',[employeeId]);
 for(const [i,id] of ids.entries())await c.query('INSERT INTO wfh_approvers(employee_id,approver_id,position) VALUES($1,$2,$3)',[employeeId,id,i+1]);
 for(const r of pending){
  // A changed hierarchy reroutes only pending requests. Completed decisions retain their reviewers.
  const removed=(await c.query('SELECT approver_id FROM wfh_request_approvers WHERE request_id=$1 AND NOT(approver_id=ANY($2::uuid[]))',[r.id,ids])).rows;
  await c.query("UPDATE notifications SET read_at=now() WHERE target_type='wfh' AND target_id=$1 AND read_at IS NULL",[r.id]);
  await c.query('DELETE FROM wfh_request_approvers WHERE request_id=$1',[r.id]);
  for(const [i,id] of ids.entries())await c.query('INSERT INTO wfh_request_approvers(request_id,approver_id,position) VALUES($1,$2,$3)',[r.id,id,i+1]);
  const event='rerouted:'+crypto.randomUUID();
  await notifyWfh(c,r,event,'The first approval or rejection from an assigned reviewer is final. A cancelled request no longer requires review.');
  for(const {approver_id:id} of removed)await c.query('SELECT portal_queue_templated_mail($1,$2,$3,$4,$5::jsonb)',[id,`wfh:${r.id}:${event}`,'other','wfh_update',JSON.stringify({employee_name:r.employee_name,start_date:r.starts_on,end_date:r.ends_on,days:r.days,status:r.status,message:'The reviewers for '+r.employee_name+"'s work from home request have changed. This request is no longer assigned to you.",action_text:'No approval action is required from you.',action_path:'/',request_id:r.id})]);
 }
}

export async function requestWfh(actor:Actor,input:unknown){
 const b=z.object({startsOn:z.string(),endsOn:z.string(),reason:z.string().trim().min(3).max(1000)}).parse(input);
 validDate(b.startsOn);validDate(b.endsOn);
 return transaction(async c=>{
  await c.query('SELECT id FROM employees WHERE id=$1 FOR UPDATE',[actor.id]);
  const policy=(await c.query('SELECT timezone,working_days FROM work_policies WHERE id=1')).rows[0];
  if(b.startsOn<localToday(policy.timezone))throw new AppError('Choose today or a future date for a WFH request.');
  const holidays=(await c.query('SELECT day::text FROM holidays WHERE day BETWEEN $1 AND $2',[b.startsOn,b.endsOn])).rows.map(r=>r.day);
  const days=workingDates(b.startsOn,b.endsOn,holidays,policy.working_days);
  if(!days.length)throw new AppError('Choose at least one working day.');
  if((await c.query("SELECT 1 FROM wfh_requests WHERE employee_id=$1 AND status IN ('Pending','Approved') AND working_dates && $2::date[]",[actor.id,days])).rowCount)throw new AppError('These dates overlap an existing WFH request.',409);
  await assertNoLeave(c,actor.id,days);
  const ids=(await c.query('SELECT person FROM portal_wfh_reviewers($1) ORDER BY reviewer_position',[actor.id])).rows.map(r=>r.person as string);
  if(!ids.length)throw new AppError('Ask an Admin to assign an active Manager and HR Manager in Define hierarchy.');
  await eligible(c,actor.id,ids);
  const r=(await c.query(`INSERT INTO wfh_requests(employee_id,starts_on,ends_on,working_dates,reason) VALUES($1,$2,$3,$4,$5) RETURNING *`,[actor.id,b.startsOn,b.endsOn,days,b.reason])).rows[0];
  for(const [i,id] of ids.entries())await c.query('INSERT INTO wfh_request_approvers(request_id,approver_id,position) VALUES($1,$2,$3)',[r.id,id,i+1]);
  await notifyWfh(c,{...r,working_dates:days,employee_name:actor.display_name},'submitted','The first approval or rejection from an assigned reviewer is final. A cancelled request no longer requires review.');
  await audit(c,actor.id,'WfhRequested','wfh',r.id,{days:days.length,approvers:ids});
  return {id:r.id,status:r.status};
 });
}
async function assertNoLeave(c:PoolClient,id:string,days:string[]){
 if((await c.query(`SELECT 1 FROM leave_requests WHERE employee_id=$1 AND status IN ('Pending','Approved')
 AND EXISTS(SELECT 1 FROM unnest($2::date[]) d WHERE d BETWEEN starts_on AND ends_on)`,[id,days])).rowCount)throw new AppError('These dates conflict with a pending or approved leave request.',409);
}
export async function assertNoWfh(c:PoolClient,id:string,days:string[]){
 if((await c.query("SELECT 1 FROM wfh_requests WHERE employee_id=$1 AND status IN ('Pending','Approved') AND working_dates && $2::date[]",[id,days])).rowCount)throw new AppError('These dates conflict with a pending or approved work-from-home request.',409);
}
export async function decideWfh(actor:Actor,input:unknown){
 const b=z.object({id:z.uuid(),decision:z.enum(['Approved','Rejected']),comment:z.string().trim().max(1000).default('')}).parse(input);
 if(!canApprove(actor))throw new AppError('Approval permission is required.',403);
 if(b.decision==='Rejected'&&!b.comment)throw new AppError('Add a reason when rejecting the request.');
 return transaction(async c=>{
  const lookup=(await c.query('SELECT employee_id FROM wfh_requests WHERE id=$1',[b.id])).rows[0];
  if(!lookup)throw new AppError('WFH request not found.',404);
  await c.query('SELECT id FROM employees WHERE id=$1 FOR UPDATE',[lookup.employee_id]);
  const r=(await c.query(`${detail} WHERE r.id=$1 FOR UPDATE OF r`,[b.id])).rows[0];
  if(r.employee_id===actor.id||!(await c.query('SELECT 1 FROM wfh_request_approvers WHERE request_id=$1 AND approver_id=$2',[r.id,actor.id])).rowCount)throw new AppError('This request is not assigned to you.',403);
  if(r.status!=='Pending')throw new AppError('This request has already been decided. Refresh to see the outcome.',409);
  if(!(await c.query('SELECT 1 FROM portal_wfh_reviewers($1) WHERE person=$2',[r.employee_id,actor.id])).rowCount)throw new AppError('You are no longer an eligible Manager or HR Manager for this request.',403);
  if(b.decision==='Approved')await assertNoLeave(c,r.employee_id,r.working_dates);
  await c.query('UPDATE wfh_requests SET status=$2,decided_by=$3,decided_at=now(),decision_comment=$4,updated_at=now() WHERE id=$1',[r.id,b.decision,actor.id,b.comment]);
  await c.query("UPDATE notifications SET read_at=now() WHERE target_type='wfh' AND target_id=$1 AND read_at IS NULL",[r.id]);
  await notifyWfh(c,{...r,status:b.decision,decision_by:actor.display_name,decided_at:new Date()},b.decision,'No further approval action is required. Please sign in to view the decision details.');
  await audit(c,actor.id,'Wfh'+b.decision,'wfh',r.id,{comment:b.comment});
  return {ok:true,status:b.decision};
 });
}
export async function cancelWfh(actor:Actor,id:string){
 z.uuid().parse(id);
 return transaction(async c=>{
  await c.query('SELECT id FROM employees WHERE id=$1 FOR UPDATE',[actor.id]);
  const r=(await c.query(`${detail} WHERE r.id=$1 AND r.employee_id=$2 FOR UPDATE OF r`,[id,actor.id])).rows[0];
  if(!r)throw new AppError('WFH request not found.',404);
  if(!['Pending','Approved'].includes(r.status))throw new AppError('This request cannot be cancelled.',409);
  const policy=(await c.query('SELECT timezone FROM work_policies WHERE id=1')).rows[0];
  if(r.status==='Approved'&&r.starts_on<=localToday(policy.timezone))throw new AppError('Approved WFH can only be cancelled before it starts.');
  await c.query("UPDATE wfh_requests SET status='Cancelled',updated_at=now() WHERE id=$1",[id]);
  await c.query("UPDATE notifications SET read_at=now() WHERE target_type='wfh' AND target_id=$1 AND read_at IS NULL",[id]);
  await notifyWfh(c,{...r,status:'Cancelled'},'Cancelled','No approval action is required. Please sign in to view the current request status.');
  await audit(c,actor.id,'WfhCancelled','wfh',id);return {ok:true};
 });
}

export async function wfhList(actor:Actor,params:URLSearchParams,exporting=false){
 const mode=z.enum(['mine','approvals','report']).parse(params.get('mode')||'mine');
 if(mode==='report'&&!hr(actor))throw new AppError('HR or Administrator access is required.',403);
 if(mode==='approvals'&&!canApprove(actor))throw new AppError('Approval permission is required.',403);
 const policy=(await pool.query('SELECT timezone FROM work_policies WHERE id=1')).rows[0];
 const today=localToday(policy.timezone),year=today.slice(0,4);
 const from=validDate(params.get('from')||year+'-01-01'),to=validDate(params.get('to')||year+'-12-31');
 workingDates(from,to);
 const status=z.enum(['','Pending','Approved','Rejected','Cancelled']).parse(params.get('status')||'');
 const employee=params.get('employeeId')?z.uuid().parse(params.get('employeeId')):null;
 if(employee&&mode!=='report'&&employee!==actor.id)throw new AppError('You cannot access this employee’s records.',403);
 const page=z.coerce.number().int().min(1).max(100000).parse(params.get('page')||1),limit=exporting?10001:50;
 const values=[actor.id,mode,from,to,status,employee];
 const where=`r.starts_on<=$4::date AND r.ends_on>=$3::date AND ($5='' OR r.status=$5)
 AND ($6::uuid IS NULL OR r.employee_id=$6)
 AND ($2='report' OR ($2='mine' AND r.employee_id=$1) OR ($2='approvals' AND r.employee_id<>$1 AND ${wfhReviewerSql('$1')}))`;
 const rows=(await pool.query(`${detail} WHERE ${where} ORDER BY r.created_at DESC,r.id LIMIT $7 OFFSET $8`,[...values,limit,exporting?0:(page-1)*limit])).rows;
 if(exporting&&rows.length>10000)throw new AppError('Narrow the date or employee filters to export at most 10,000 requests.');
 const total=(await pool.query(`SELECT count(*)::int AS n FROM wfh_requests r WHERE ${where}`,values)).rows[0].n;
 const summary=(await pool.query<WfhSummary>(`WITH counts AS (
 SELECT r.employee_id,
 count(*) FILTER(WHERE r.status='Approved')::int AS approved_days,
 count(*) FILTER(WHERE r.status='Pending')::int AS pending_days,
 count(*) FILTER(WHERE r.status='Rejected')::int AS rejected_days,
 count(*) FILTER(WHERE r.status='Cancelled')::int AS cancelled_days,
 count(*) FILTER(WHERE r.status='Approved' AND day<=$7::date)::int AS approved_elapsed_days
 FROM wfh_requests r CROSS JOIN LATERAL unnest(r.working_dates) day WHERE ${where} AND day BETWEEN $3::date AND $4::date GROUP BY r.employee_id
 ), home AS (
 SELECT t.employee_id,count(DISTINCT te.work_date)::int AS home_days,sum(te.minutes)::int AS home_minutes
 FROM time_entries te JOIN timesheets t ON t.id=te.timesheet_id
 WHERE te.work_location='Home' AND te.work_date BETWEEN $3::date AND LEAST($4::date,$7::date)
 AND ($6::uuid IS NULL OR t.employee_id=$6) AND ($2<>'mine' OR t.employee_id=$1)
 GROUP BY t.employee_id
 )
 SELECT e.id,e.display_name,e.employee_number,e.department,COALESCE(c.approved_days,0) AS approved_days,COALESCE(c.pending_days,0) AS pending_days,
 COALESCE(c.rejected_days,0) AS rejected_days,COALESCE(c.cancelled_days,0) AS cancelled_days,
 COALESCE(c.approved_elapsed_days,0) AS approved_elapsed_days,COALESCE(h.home_days,0) AS home_days,COALESCE(h.home_minutes,0) AS home_minutes
 FROM employees e LEFT JOIN counts c ON c.employee_id=e.id LEFT JOIN home h ON h.employee_id=e.id
 WHERE ($6::uuid IS NULL OR e.id=$6) AND ($2='report' OR ($2='mine' AND e.id=$1) OR ($2='approvals' AND c.employee_id IS NOT NULL))
 AND (c.employee_id IS NOT NULL OR h.employee_id IS NOT NULL OR e.id=$1) ORDER BY e.display_name,e.id`,[...values,today])).rows;
 const approvers=mode==='mine'?(await pool.query(`SELECT p.id,p.display_name,p.employment_status,p.roles FROM portal_wfh_reviewers($1) a JOIN employees p ON p.id=a.person ORDER BY a.reviewer_position`,[actor.id])).rows:[];
 return {requests:rows,summary,total,page,pageSize:limit,from,to,today,approvers};
}
