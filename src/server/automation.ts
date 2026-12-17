import {pool,transaction,audit} from './db.ts';
import {balances,recordLeaveTaken} from './leaves.ts';

export async function runAutoApprovals(){
 return transaction(async client=>{
  const {rows:[lock]}=await client.query("SELECT pg_try_advisory_xact_lock(hashtext('infocus-auto-approval')) AS locked");
  if(!lock.locked)return {processed:0,failed:0,busy:true};
  if(!(await client.query('SELECT 1 FROM leave_types WHERE active AND auto_approve LIMIT 1')).rowCount){
   return {processed:0,failed:0,disabled:true};
  }
  const {rows:[policy]}=await client.query('SELECT daily_minutes FROM work_policies WHERE id=1');
  const {rows:[run]}=await client.query('INSERT INTO automation_runs DEFAULT VALUES RETURNING id');
  const {rows:requests}=await client.query(`SELECT r.id,r.employee_id FROM leave_requests r
   JOIN employees e ON e.id=r.employee_id JOIN leave_types lt ON lt.id=r.leave_type_id
   WHERE r.status='Pending' AND e.employment_status='Active' AND lt.active AND lt.auto_approve
   AND r.created_at<=now()-lt.approval_wait_hours*interval '1 hour'
   ORDER BY r.created_at,r.id LIMIT 200`);
  let processed=0,failed=0;
  for(const request of requests){
   await client.query('SAVEPOINT auto_leave');
   try{
    // Manual decisions and requests also lock the employee before changing their leave.
    const employee=await client.query("SELECT id FROM employees WHERE id=$1 AND employment_status='Active' FOR UPDATE",[request.employee_id]);
    const {rows:[pending]}=await client.query(`SELECT *,starts_on::text AS start_key,ends_on::text AS end_key
     FROM leave_requests WHERE id=$1 AND status='Pending' FOR UPDATE`,[request.id]);
    if(employee.rowCount&&pending){
     const {rows:[rule]}=await client.query(`SELECT approval_wait_hours FROM leave_types WHERE id=$1 AND active AND auto_approve
      AND $2::timestamptz<=now()-approval_wait_hours*interval '1 hour' FOR SHARE`,[pending.leave_type_id,pending.created_at]);
     if(rule){
      const current=(await balances(pending.employee_id,Number(pending.start_key.slice(0,4)),client as unknown as Pick<typeof pool,'query'>)).find(balance=>balance.id===pending.leave_type_id);
      if(!current||current.requires_balance&&current.available_units<0)throw Error('Insufficient entitlement');
      const conflicts=await client.query(`SELECT 1 FROM time_entries te JOIN timesheets t ON t.id=te.timesheet_id
       WHERE t.employee_id=$1 AND te.work_date BETWEEN $2 AND $3 GROUP BY te.work_date HAVING sum(te.minutes)>$4`,
       [pending.employee_id,pending.start_key,pending.end_key,pending.half_day?policy.daily_minutes/2:0]);
      if(conflicts.rowCount)throw Error('Conflicting saved hours');
      await recordLeaveTaken(client,pending);
      await client.query("UPDATE leave_requests SET status='Approved',decision_source='Automatic',decided_by=NULL,decision_comment=$2,decided_at=now() WHERE id=$1",
       [pending.id,rule.approval_wait_hours?'Automatically approved after the configured waiting period.':'Automatically approved by the leave type rule.']);
      await audit(client,null,'LeaveAutoApproved','leave',pending.id,{waitHours:rule.approval_wait_hours});
      processed++;
     }
    }
   }catch(error){
    await client.query('ROLLBACK TO SAVEPOINT auto_leave');
    failed++;
    await audit(client,null,'AutoApprovalDeferred','leave',request.id,{reason:error instanceof Error?error.message:'Validation failed'});
   }
   await client.query('RELEASE SAVEPOINT auto_leave');
  }
  await client.query('UPDATE automation_runs SET finished_at=now(),processed=$2,failed=$3,message=$4 WHERE id=$1',[run.id,processed,failed,'Completed']);
  return {processed,failed};
 });
}
