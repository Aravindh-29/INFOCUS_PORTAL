import {localLoginAllowed,localAccountAllowed,loginEmail} from './login-policy.ts';
import {boundedSeconds,freshSession} from './session-policy.ts';
import {connection} from './entra-settings.ts';
import {cookies} from 'next/headers';
import {createHash,randomBytes} from 'node:crypto';
import {pool,transaction,audit} from './db.ts';
import {AppError,recognisedRoles,type Actor} from '../domain/rules.ts';
export const cookieName='infocus_session';
export const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
export const appUrl=()=>new URL(process.env.APP_URL||'http://localhost:3200');
export const localEnabled=()=>localLoginAllowed(process.env.AUTH_MODE,appUrl(),!!connection()?.ssoEnabled,process.env.ALLOW_INSECURE_HTTP_LOGIN==='true');
export const entraConfigured=()=>!!connection();
export async function currentActor():Promise<Actor|null>{
 const token=(await cookies()).get(cookieName)?.value;if(!token||token.length>200)return null;
 const {rows}=await pool.query(`SELECT e.*,s.created_at AS session_created_at FROM sessions s JOIN employees e ON e.id=s.employee_id
 WHERE s.token_hash=$1 AND s.expires_at>now() AND e.employment_status='Active'`,[digest(token)]);
 const user=rows[0];if(!user)return null;
 if(user.auth_source==='local'&&(!localEnabled()||!localAccountAllowed(process.env.AUTH_MODE,user.email,user.roles)))return null;
 if(user.auth_source==='entra'){
  if(user.tenant_id!==connection()?.tenant.toLowerCase())return null;
  if(!freshSession(user.session_created_at,boundedSeconds(process.env.ACCESS_MAX_AGE_SECONDS,900,60,43200)))return null;
 }
 const roles=recognisedRoles(user.roles);if(!roles.length)return null;
 return {id:user.id,display_name:user.display_name,email:user.email,department:user.department,job_title:user.job_title,location:user.location,roles};
}
export async function requireActor(){const actor=await currentActor();if(!actor)throw new AppError('Please sign in to continue.',401);return actor;}
export async function issueSession(employeeId:string){
 const token=randomBytes(32).toString('base64url');const maxAge=boundedSeconds(process.env.SESSION_HOURS,8,1,12)*3600;
 // Replacing this browser's cookie must also revoke the old server-side session.
 await revokeSession();
 await pool.query('DELETE FROM sessions WHERE expires_at<now()');
 await pool.query('INSERT INTO sessions(token_hash,employee_id,expires_at) VALUES($1,$2,now()+$3*interval \'1 second\')',[digest(token),employeeId,maxAge]);
 (await cookies()).set(cookieName,token,{httpOnly:true,secure:appUrl().protocol==='https:',sameSite:'lax',path:'/',maxAge});
}
export async function revokeSession(){const jar=await cookies();const token=jar.get(cookieName)?.value;if(token)await pool.query('DELETE FROM sessions WHERE token_hash=$1',[digest(token)]);jar.delete(cookieName);}
export async function localSignIn(email:string,password:string){
 if(!localEnabled())throw new AppError('Local sign-in is disabled.',403);
 email=loginEmail(email);
 const key=digest(email);
 const attempt=await pool.query(`INSERT INTO login_attempts(identifier,attempts) VALUES($1,1) ON CONFLICT(identifier) DO UPDATE SET
 attempts=CASE WHEN login_attempts.window_started_at<now()-interval '15 minutes' THEN 1 ELSE login_attempts.attempts+1 END,
 window_started_at=CASE WHEN login_attempts.window_started_at<now()-interval '15 minutes' THEN now() ELSE login_attempts.window_started_at END RETURNING attempts`,[key]);
 if(attempt.rows[0].attempts>8)throw new AppError('Too many attempts. Try again in 15 minutes.',429);
 const {rows}=await pool.query(`SELECT c.password_hash,e.* FROM local_credentials c JOIN employees e ON e.id=c.employee_id WHERE c.login_email=$1 AND e.auth_source='local'`,[email.toLowerCase()]);
 const {verifyPassword}=await import('./password.ts');
 const placeholder='scrypt:00000000000000000000000000000000:'+('00'.repeat(64));
 const valid=await verifyPassword(password,rows[0]?.password_hash||placeholder);
 if(!valid||!rows[0]||rows[0].employment_status!=='Active'||!recognisedRoles(rows[0].roles).length||!localAccountAllowed(process.env.AUTH_MODE,rows[0].email,rows[0].roles))throw new AppError('Email or password is incorrect.',401);
 await transaction(async client=>{await client.query('DELETE FROM login_attempts WHERE identifier=$1',[key]);await audit(client,rows[0].id,'SignedIn','employee',rows[0].id,{method:'local'});});
 await issueSession(rows[0].id);
}

