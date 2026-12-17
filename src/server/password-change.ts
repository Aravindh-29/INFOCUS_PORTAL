import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import {pool,transaction,audit} from './db.ts';
import {hashPassword,verifyPassword} from './password.ts';
import {setupAdminEmail} from './login-policy.ts';
import {AppError,requireAdmin,type Actor} from '../domain/rules.ts';

const newPasswordFields={
 newPassword:z.string().min(12,'Use at least 12 characters for your new password.').max(200),
 confirmPassword:z.string().max(200),
};
const passwordsMatch=(value:{newPassword:string;confirmPassword:string})=>value.newPassword===value.confirmPassword;
const inputSchema=z.object({...newPasswordFields,currentPassword:z.string().min(1).max(200)})
 .refine(passwordsMatch,'The new passwords do not match.')
 .refine(value=>value.newPassword!==value.currentPassword,'Choose a different password.');
const resetSchema=z.object({...newPasswordFields,employeeId:z.uuid()})
 .refine(passwordsMatch,'The new passwords do not match.');

async function replacePassword(db:PoolClient,employeeId:string,password:string,actorId:string,method:'self-service'|'admin-reset'){
 await db.query('UPDATE local_credentials SET password_hash=$2,must_change_password=false WHERE employee_id=$1',[employeeId,await hashPassword(password)]);
 await db.query('DELETE FROM sessions WHERE employee_id=$1',[employeeId]);
 await audit(db,actorId,'PasswordChanged','employee',employeeId,{method,sessionsRevoked:true});
}

export async function changeOwnPassword(actor:Actor,input:unknown){
 const body=inputSchema.parse(input);
 const key=createHash('sha256').update('password-change:'+actor.id).digest('hex');
 // Persist failures outside the password transaction so rollback cannot reset the limit.
 const attempts=await pool.query(`INSERT INTO login_attempts(identifier,attempts) VALUES($1,1) ON CONFLICT(identifier) DO UPDATE SET
 attempts=CASE WHEN login_attempts.window_started_at<now()-interval '15 minutes' THEN 1 ELSE login_attempts.attempts+1 END,
 window_started_at=CASE WHEN login_attempts.window_started_at<now()-interval '15 minutes' THEN now() ELSE login_attempts.window_started_at END RETURNING attempts`,[key]);
 if(attempts.rows[0].attempts>8)throw new AppError('Too many password attempts. Try again in 15 minutes.',429);
 return transaction(async client=>{
  const row=(await client.query(`SELECT c.password_hash FROM local_credentials c JOIN employees e ON e.id=c.employee_id
   WHERE e.id=$1 AND e.auth_source='local' AND e.employment_status='Active' FOR UPDATE OF c,e`,[actor.id])).rows[0];
  if(!row)throw new AppError('Microsoft account passwords are managed by your organisation.',403);
  if(!await verifyPassword(body.currentPassword,row.password_hash))throw new AppError('Your current password is incorrect.',400);
  await replacePassword(client,actor.id,body.newPassword,actor.id,'self-service');
  await client.query('DELETE FROM login_attempts WHERE identifier=$1',[key]);
  return {ok:true};
 });
}

export async function resetSetupAdminPassword(actor:Actor,input:unknown){
 requireAdmin(actor);
 const body=resetSchema.parse(input);
 return transaction(async db=>{
  const target=await db.query(`SELECT c.employee_id FROM local_credentials c
   JOIN employees e ON e.id=c.employee_id JOIN employees viewer ON viewer.id=$1
   WHERE viewer.employment_status='Active' AND 'Admin'=ANY(viewer.roles)
     AND e.id=$2 AND e.auth_source='local' AND 'Admin'=ANY(e.roles)
     AND lower(e.email)=$3 AND c.login_email=$3
   FOR UPDATE OF c,e,viewer`,[actor.id,body.employeeId,setupAdminEmail]);
  if(!target.rowCount)throw new AppError('Only an active administrator can reset the local setup Admin password.',403);
  const employeeId=target.rows[0].employee_id as string;
  await replacePassword(db,employeeId,body.newPassword,actor.id,'admin-reset');
  const keys=[setupAdminEmail,'password-change:'+employeeId,'azure-secret-reveal:'+employeeId]
   .map(identifier=>createHash('sha256').update(identifier).digest('hex'));
  await db.query('DELETE FROM login_attempts WHERE identifier=ANY($1::text[])',[keys]);
  return {ok:true,signInRequired:employeeId===actor.id};
 });
}
