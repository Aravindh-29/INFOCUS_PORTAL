import {transaction,audit} from './db.ts';
import {verifyPassword} from './password.ts';
import {localAccountAllowed} from './login-policy.ts';
import {AppError,recognisedRoles} from '../domain/rules.ts';

type SessionOptions={tokenHash:string;previousTokenHash?:string;seconds:number;mode:string|undefined;attemptKey:string};
export async function createLocalLoginSession(email:string,password:string,options:SessionOptions){
 return transaction(async client=>{
  // Keep the same credential/employee locks used by password changes until the
  // session exists. A concurrent password change then either precedes validation
  // or revokes this session; an old password can never create a session afterward.
  const user=(await client.query(`SELECT c.password_hash,e.* FROM local_credentials c JOIN employees e ON e.id=c.employee_id
   WHERE c.login_email=$1 AND e.auth_source='local' FOR UPDATE OF c,e`,[email.toLowerCase()])).rows[0];
  const placeholder='scrypt:00000000000000000000000000000000:'+('00'.repeat(64));
  const valid=await verifyPassword(password,user?.password_hash||placeholder);
  if(!valid||!user||user.employment_status!=='Active'||!recognisedRoles(user.roles).length||!localAccountAllowed(options.mode,user.email,user.roles))throw new AppError('Email or password is incorrect.',401);
  if(options.previousTokenHash)await client.query('DELETE FROM sessions WHERE token_hash=$1',[options.previousTokenHash]);
  await client.query('DELETE FROM sessions WHERE expires_at<now()');
  await client.query("INSERT INTO sessions(token_hash,employee_id,expires_at) VALUES($1,$2,now()+$3*interval '1 second')",[options.tokenHash,user.id,options.seconds]);
  await client.query('DELETE FROM login_attempts WHERE identifier=$1',[options.attemptKey]);
  await audit(client,user.id,'SignedIn','employee',user.id,{method:'local'});
 });
}
