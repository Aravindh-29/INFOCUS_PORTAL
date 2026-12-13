import {createHash} from 'node:crypto';
import {z} from 'zod';
import {pool,transaction,audit} from './db.ts';
import {hashPassword,verifyPassword} from './password.ts';
import {defaultBootstrapPassword} from './bootstrap-password.ts';
import {AppError,type Actor} from '../domain/rules.ts';

const inputSchema=z.object({currentPassword:z.string().min(1).max(200),newPassword:z.string().min(12,'Use at least 12 characters for your new password.').max(200),confirmPassword:z.string().max(200)})
 .refine(value=>value.newPassword===value.confirmPassword,'The new passwords do not match.')
 .refine(value=>value.newPassword!==value.currentPassword,'Choose a different password.')
 .refine(value=>value.newPassword!==defaultBootstrapPassword,'Choose a password other than the default password.');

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
  await client.query('UPDATE local_credentials SET password_hash=$2,must_change_password=false WHERE employee_id=$1',[actor.id,await hashPassword(body.newPassword)]);
  await client.query('DELETE FROM sessions WHERE employee_id=$1',[actor.id]);
  await client.query('DELETE FROM login_attempts WHERE identifier=$1',[key]);
  await audit(client,actor.id,'PasswordChanged','employee',actor.id,{method:'self-service',sessionsRevoked:true});
  return {ok:true};
 });
}
