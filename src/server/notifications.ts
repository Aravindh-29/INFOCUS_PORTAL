import {z} from 'zod';
import {pool,transaction} from './db.ts';
import {AppError,canApprove,type Actor} from '../domain/rules.ts';
import {leaveDetailsSql,leaveReviewerSql} from './leaves.ts';
import {wfhReviewerSql} from './wfh.ts';
const targetType=z.enum(['leave','profile','leave_balance','wfh']);

export async function notifications(actor:Actor,offset=0){
 if(!Number.isSafeInteger(offset)||offset<0)throw new AppError('Invalid notification page.');
 const visibleWfh=`(n.target_type<>'wfh' OR n.kind<>'approval' OR EXISTS(SELECT 1 FROM wfh_requests r
  WHERE r.id=n.target_id AND r.status='Pending' AND ${wfhReviewerSql('$1')}))`;
 const [items,count]=await Promise.all([
  pool.query(`SELECT id,kind,target_type,target_id,title,message,created_at FROM notifications n WHERE recipient_id=$1 AND read_at IS NULL AND ${visibleWfh} ORDER BY created_at DESC,id DESC LIMIT 40 OFFSET $2`,[actor.id,offset]),
  pool.query(`SELECT count(*)::int AS count, (count(DISTINCT target_id) FILTER (WHERE kind='approval' AND target_type='leave'))::int AS approvals, (count(DISTINCT target_id) FILTER (WHERE kind='update' AND target_type='leave'))::int AS decisions, (count(DISTINCT target_id) FILTER(WHERE kind='approval' AND target_type='wfh'))::int AS wfh_approvals, (count(DISTINCT target_id) FILTER(WHERE kind='update' AND target_type='wfh'))::int AS wfh_updates FROM notifications n WHERE recipient_id=$1 AND read_at IS NULL AND ${visibleWfh}`,[actor.id]),
 ]);
 return {items:items.rows,count:count.rows[0].count,approvalCount:count.rows[0].approvals,requestCount:count.rows[0].decisions,wfhApprovalCount:count.rows[0].wfh_approvals,wfhRequestCount:count.rows[0].wfh_updates,hasMore:offset+items.rowCount!<count.rows[0].count};
}
export async function markTargetOpened(actor:Actor,input:unknown){
 const b=z.object({targetType,targetId:z.uuid()}).parse(input);
 await pool.query(`UPDATE notifications SET read_at=COALESCE(read_at,now()) WHERE recipient_id=$1 AND read_at IS NULL AND target_type=$2 AND target_id=$3`,[actor.id,b.targetType,b.targetId]);
 return {ok:true};
}
export async function openNotification(actor:Actor,id:string){z.uuid().parse(id);return transaction(async c=>{
 const n=(await c.query('SELECT * FROM notifications WHERE id=$1 AND recipient_id=$2 FOR UPDATE',[id,actor.id])).rows[0];
 if(!n)throw new AppError('Notification not found.',404);
 let result:Record<string,unknown>={type:'retired',title:n.title,message:'This request has changed or is no longer assigned to you. No action is required from this notification.'};
 if(n.target_type==='leave'){
  const leave=(await c.query(`${leaveDetailsSql} WHERE r.id=$1 AND (r.employee_id=$2 OR ($3::boolean AND ${leaveReviewerSql('$2')}))`,[n.target_id,actor.id,canApprove(actor)])).rows[0];
  if(leave)result={type:'leave',leave};
 }else if(n.target_type==='wfh'){
  const r=(await c.query(`SELECT employee_id,starts_on::text,ends_on::text FROM wfh_requests r WHERE id=$1 AND
   (employee_id=$2 OR ($3::boolean AND ${wfhReviewerSql('$2')}))`,[n.target_id,actor.id,canApprove(actor)])).rows[0];
  if(r)result={type:'wfh',own:r.employee_id===actor.id,startsOn:r.starts_on,endsOn:r.ends_on};
 }else if(['profile','leave_balance'].includes(n.target_type)&&n.target_id===actor.id)result={type:n.target_type};
 // Opening is an acknowledgement only; it never approves or declines a request.
 await c.query('UPDATE notifications SET read_at=COALESCE(read_at,now()) WHERE recipient_id=$1 AND (id=$2 OR (target_type=$3 AND target_id=$4))',[actor.id,id,n.target_type,n.target_id]);
 return result;
});}
