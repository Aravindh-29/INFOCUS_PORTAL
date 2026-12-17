import {z} from 'zod';
import {pool,transaction,audit} from './db.ts';
import {connection,disconnectConnection} from './entra-settings.ts';
import {localLoginAllowed,setupAdminEmail} from './login-policy.ts';
import {verifyPassword} from './password.ts';
import {AppError,requireAdmin,type Actor} from '../domain/rules.ts';

export async function tenantResetPreview(actor:Actor){
 requireAdmin(actor);
 const result=await pool.query(`SELECT
  (SELECT count(*)::int FROM employees WHERE NOT(auth_source='local' AND lower(email)=$1)) AS users,
  (SELECT count(*)::int FROM timesheets) AS timesheets,
  (SELECT count(*)::int FROM leave_requests) AS leaves,
  EXISTS(SELECT 1 FROM employees e JOIN local_credentials c ON c.employee_id=e.id
    WHERE e.auth_source='local' AND lower(e.email)=$1 AND c.login_email=$1
    AND e.employment_status='Active' AND 'Admin'=ANY(e.roles) AND NOT c.must_change_password) AS "setupAdminReady"`,[setupAdminEmail]);
 return {...result.rows[0],tenant:connection()?.tenant??null};
}

export async function resetTenant(actor:Actor,input:unknown){
 requireAdmin(actor);
 const body=z.object({confirmation:z.literal('CHANGE TENANT'),tenant:z.uuid().nullable(),password:z.string().min(1).max(200)}).parse(input);
 const url=new URL(process.env.APP_URL||'http://localhost:3200');
 if(!localLoginAllowed(process.env.AUTH_MODE,url,false,process.env.ALLOW_INSECURE_HTTP_LOGIN==='true'))
  throw new AppError('Set AUTH_MODE=bootstrap and use HTTPS before changing tenancy, so the setup Admin can sign in afterwards.');
 // Failed password checks must survive rollback of the reset transaction.
 const identifier='tenant-reset:'+actor.id;
 const attempt=await pool.query(`INSERT INTO login_attempts(identifier,attempts) VALUES($1,1) ON CONFLICT(identifier) DO UPDATE SET
  attempts=CASE WHEN login_attempts.window_started_at<now()-interval '15 minutes' THEN 1 ELSE login_attempts.attempts+1 END,
  window_started_at=CASE WHEN login_attempts.window_started_at<now()-interval '15 minutes' THEN now() ELSE login_attempts.window_started_at END RETURNING attempts`,[identifier]);
 if(attempt.rows[0].attempts>5)throw new AppError('Too many confirmation attempts. Try again in 15 minutes.',429);
 return transaction(async db=>{
  for(const name of [':entra',':mailbox-worker']){
   const lock=await db.query('SELECT pg_try_advisory_xact_lock(hashtext(current_schema()||$1)) AS ok',[name]);
   if(!lock.rows[0].ok)throw new AppError('Directory sync or mail delivery is running. Wait for it to finish and try again.',409);
  }
  await db.query("SELECT pg_advisory_xact_lock(hashtext('infocus-access-management'))");
  const viewer=await db.query("SELECT id FROM employees WHERE id=$1 AND employment_status='Active' AND 'Admin'=ANY(roles) FOR SHARE",[actor.id]);
  if(!viewer.rowCount)throw new AppError('Active administrator access is required to change tenancy.',403);
  const tenant=connection()?.tenant??null;
  if(body.tenant!==tenant)throw new AppError('The tenant changed. Reload the confirmation before continuing.',409);
  const setup=(await db.query(`SELECT e.id,c.password_hash FROM employees e JOIN local_credentials c ON c.employee_id=e.id
   WHERE e.auth_source='local' AND lower(e.email)=$1 AND c.login_email=$1 AND e.employment_status='Active' AND 'Admin'=ANY(e.roles) AND NOT c.must_change_password
   FOR UPDATE OF e,c`,[setupAdminEmail])).rows[0];
  if(!setup)throw new AppError('An active setup Admin with a completed password setup is required before changing tenancy.',403);
  if(!await verifyPassword(body.password,setup.password_hash))throw new AppError('The setup Admin password is incorrect.',403);
  const count=(await db.query('SELECT count(*)::int AS count FROM employees WHERE id<>$1',[setup.id])).rows[0].count;
  await db.query("UPDATE mailbox_settings SET enabled=false,sender='',enabled_at=NULL,updated_at=now() WHERE id=1");
  await db.query('DELETE FROM mail_outbox');
  await db.query('DELETE FROM employee_client_contacts');
  await db.query('DELETE FROM wfh_requests');
  await db.query('DELETE FROM wfh_approvers');
  await db.query('DELETE FROM notifications');
  await db.query('DELETE FROM leave_ledger');
  await db.query('DELETE FROM leave_requests');
  await db.query('DELETE FROM timesheets');
  await db.query('DELETE FROM timesheet_approvals');
  await db.query('DELETE FROM project_assignments');
  await db.query('DELETE FROM employee_hierarchy');
  await db.query('DELETE FROM leave_entitlements');
  await db.query('UPDATE projects SET time_approver_id=NULL');
  await db.query('DELETE FROM sessions');
  await db.query('DELETE FROM login_transactions');
  await db.query('DELETE FROM local_credentials WHERE employee_id<>$1',[setup.id]);
  await db.query('UPDATE audit_events SET actor_id=NULL WHERE actor_id<>$1',[setup.id]);
  await db.query('DELETE FROM employees WHERE id<>$1',[setup.id]);
  await db.query('DELETE FROM sync_runs');
  await db.query('DELETE FROM login_attempts');
  await audit(db,setup.id,'TenantDisconnected','configuration','azure',{oldTenant:tenant,removedUsers:count,requestedBy:actor.id});
  // If commit fails or the process stops here, remain disconnected, never
  // silently resume the old directory. Database changes roll back as one unit.
  disconnectConnection();
  return {removedUsers:count,redirect:'/login'};
 });
}
