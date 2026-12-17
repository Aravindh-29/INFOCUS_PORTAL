import {z} from 'zod';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {pool,transaction,audit} from './db.ts';
import {connection,storeConnection} from './entra-settings.ts';
import {AppError,requireAdmin,type Actor} from '../domain/rules.ts';
import {setupAdminEmail} from './login-policy.ts';
import {verifyPassword} from './password.ts';

export const revealConnectionInput=z.object({tenant:z.uuid().toLowerCase(),client:z.uuid().toLowerCase()});
const revealInput=revealConnectionInput.extend({method:z.literal('local').optional(),password:z.string().min(1).max(200)});
// An Entra administrator can also confirm with the preserved local setup Admin credential.
const revealCredentialSql=`SELECT e.id,c.password_hash FROM local_credentials c
 JOIN employees e ON e.id=c.employee_id JOIN employees viewer ON viewer.id=$1
 WHERE viewer.employment_status='Active' AND 'Admin'=ANY(viewer.roles)
 AND e.auth_source='local' AND e.employment_status='Active' AND 'Admin'=ANY(e.roles) AND NOT c.must_change_password
 AND (e.id=viewer.id OR (viewer.auth_source='entra' AND lower(e.email)=$2 AND c.login_email=$2))
 ORDER BY (e.id=viewer.id) DESC LIMIT 1`;

export async function readVerifiedClientSecret(db:PoolClient,actor:Actor,target:z.infer<typeof revealConnectionInput>,verification:{method:'local'|'microsoft';verifiedBy:string}){
 requireAdmin(actor);
 const config=connection();
 if(!config)throw new AppError('No Azure connection is saved.',404);
 if(config.tenant!==target.tenant||config.client!==target.client)throw new AppError('The Azure connection changed. Refresh the page and try again.',409);
 await audit(db,actor.id,'AzureClientSecretRevealed','configuration','azure',{tenant:target.tenant,client:target.client,...verification});
 return {secret:config.secret};
}

export async function revealClientSecret(actor:Actor,input:unknown){
 requireAdmin(actor);
 const body=revealInput.parse(input);
 const credential=(await pool.query(revealCredentialSql,[actor.id,setupAdminEmail])).rows[0];
 if(!credential)throw new AppError('An active local Admin with a changed initial password is required to reveal the client secret.',403);
 const identifier=createHash('sha256').update('azure-secret-reveal:'+credential.id).digest('hex');
 // Failed confirmations persist even if the reveal transaction rolls back.
 const attempt=await pool.query(`INSERT INTO login_attempts(identifier,attempts) VALUES($1,1)
  ON CONFLICT(identifier) DO UPDATE SET
  attempts=CASE WHEN login_attempts.window_started_at<now()-interval '15 minutes' THEN 1 ELSE login_attempts.attempts+1 END,
  window_started_at=CASE WHEN login_attempts.window_started_at<now()-interval '15 minutes' THEN now() ELSE login_attempts.window_started_at END
  RETURNING attempts`,[identifier]);
 if(attempt.rows[0].attempts>5)throw new AppError('Too many password attempts. Try again in 15 minutes.',429);
 return transaction(async client=>{
  const current=(await client.query(revealCredentialSql+' FOR SHARE OF e,c,viewer',[actor.id,setupAdminEmail])).rows[0];
  if(!current||current.id!==credential.id)throw new AppError('Administrator access changed. Try again.',403);
  if(!await verifyPassword(body.password,current.password_hash))throw new AppError('The Admin password is incorrect.',403);
  const result=await readVerifiedClientSecret(client,actor,body,{method:'local',verifiedBy:current.id});
  await client.query('DELETE FROM login_attempts WHERE identifier=$1',[identifier]);
  return result;
 });
}

export async function setSsoEnabled(actor:Actor,value:unknown){
 requireAdmin(actor);
 const enabled=z.boolean().parse(value);
 return transaction(async client=>{
  // Same lock as directory sync: a credential save cannot overwrite an SSO toggle.
  const lock=await client.query("SELECT pg_try_advisory_xact_lock(hashtext(current_schema()||':entra')) AS ok");
  if(!lock.rows[0].ok)throw new AppError('Directory sync is running. Wait for it to finish, then change SSO settings.',409);
  await client.query("SELECT pg_advisory_xact_lock(hashtext('infocus-access-management'))");
  const config=connection();
  if(!config)throw new AppError('Save the Azure connection first.');
  if(enabled){
   const count=await client.query("SELECT 1 FROM employees WHERE auth_source='entra' AND tenant_id=$1 AND employment_status='Active' AND 'Admin'=ANY(roles) LIMIT 1",[config.tenant]);
   if(!count.rowCount)throw new AppError('Activate an Entra administrator first.');
  }
  // File persistence fails closed: when enabling, the flag blocks local sessions immediately.
  storeConnection({...config,ssoEnabled:enabled});
  if(enabled)await client.query("DELETE FROM sessions USING employees WHERE sessions.employee_id=employees.id AND employees.auth_source='local'");
  await audit(client,actor.id,'SsoSettingChanged','configuration','azure',{enabled});
  return {ssoEnabled:enabled};
 });
}
