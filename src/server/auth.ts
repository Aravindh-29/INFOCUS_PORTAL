import {localIdentifierAllowed,localLoginAllowed,loginEmail} from './login-policy.ts';
import {boundedSeconds} from './session-policy.ts';
import {sessionActor} from './session-access.ts';
import {connection} from './entra-settings.ts';
import {cookies} from 'next/headers';
import {createHash,randomBytes} from 'node:crypto';
import {pool} from './db.ts';
import {createLocalLoginSession} from './local-login-session.ts';
import {AppError,type Actor} from '../domain/rules.ts';
export const cookieName='infocus_session';
export const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
export const appUrl=()=>new URL(process.env.APP_URL||'http://localhost:3200');
export const localEnabled=()=>localLoginAllowed(process.env.AUTH_MODE,appUrl(),!!connection()?.ssoEnabled,process.env.ALLOW_INSECURE_HTTP_LOGIN==='true');
export const entraConfigured=()=>!!connection();
export async function currentActor():Promise<Actor|null>{
 const token=(await cookies()).get(cookieName)?.value;if(!token||token.length>200)return null;
 return sessionActor(digest(token),{localAllowed:localEnabled(),mode:process.env.AUTH_MODE,entra:connection()});
}
export async function requireActor(){const actor=await currentActor();if(!actor)throw new AppError('Please sign in to continue.',401);if(actor.password_change_required)throw new AppError('Change your initial password before accessing the portal.',403);return actor;}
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
 // Bootstrap exposes one setup account. Other identifiers never need a throttle row.
 if(!localIdentifierAllowed(process.env.AUTH_MODE,email))throw new AppError('Email or password is incorrect.',401);
 const key=digest(email);
 const attempt=await pool.query(`INSERT INTO login_attempts(identifier,attempts) VALUES($1,1) ON CONFLICT(identifier) DO UPDATE SET
 attempts=CASE WHEN login_attempts.window_started_at<now()-interval '15 minutes' THEN 1 ELSE login_attempts.attempts+1 END,
 window_started_at=CASE WHEN login_attempts.window_started_at<now()-interval '15 minutes' THEN now() ELSE login_attempts.window_started_at END RETURNING attempts`,[key]);
 if(attempt.rows[0].attempts>8)throw new AppError('Too many attempts. Try again in 15 minutes.',429);
 const jar=await cookies(),previous=jar.get(cookieName)?.value;
 const token=randomBytes(32).toString('base64url'),maxAge=boundedSeconds(process.env.SESSION_HOURS,8,1,12)*3600;
 await createLocalLoginSession(email,password,{tokenHash:digest(token),previousTokenHash:previous?digest(previous):undefined,seconds:maxAge,mode:process.env.AUTH_MODE,attemptKey:key});
 jar.set(cookieName,token,{httpOnly:true,secure:appUrl().protocol==='https:',sameSite:'lax',path:'/',maxAge});
}

