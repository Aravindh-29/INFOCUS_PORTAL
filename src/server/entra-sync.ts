import {z} from 'zod';
import {connection,storeConnection,type Credentials} from './entra-settings.ts';
import {pool,transaction} from './db.ts';
import {AppError} from '../domain/rules.ts';

const directoryUser=z.object({id:z.uuid(),displayName:z.string(),userPrincipalName:z.string(),mail:z.string().nullable().optional(),userType:z.string().nullable(),accountEnabled:z.boolean()});
async function directory(config:Credentials){
 const token=await fetch('https://login.microsoftonline.com/'+config.tenant+'/oauth2/v2.0/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),body:new URLSearchParams({grant_type:'client_credentials',client_id:config.client,client_secret:config.secret,scope:'https://graph.microsoft.com/.default'})});
 if(!token.ok)throw new AppError('Microsoft rejected the connection. Check the tenant, application ID and secret value.');
 const {access_token}=await token.json();
 if(typeof access_token!=='string')throw new AppError('Microsoft did not issue an access token.');
 let url='https://graph.microsoft.com/v1.0/users?$select=id,displayName,mail,userPrincipalName,userType,accountEnabled&$top=999';
 const users=[];
 while(url){
  if(new URL(url).origin!=='https://graph.microsoft.com')throw new AppError('Invalid Microsoft Graph page.');
  const response=await fetch(url,{headers:{Authorization:'Bearer '+access_token},redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new AppError('Microsoft Graph returned '+response.status+'. Check User.Read.All application consent or try again later.');
  const page=await response.json();
  users.push(...directoryUser.array().parse(page.value).filter(u=>u.userType==='Member'&&u.accountEnabled));
  url=page['@odata.nextLink']||'';
 }
 return users;
}

const intervalMs=5*60*1000;
const host=globalThis as typeof globalThis & {infocusDirectorySchedule?:{nextRun:number;syncing:boolean}};
export const schedule=host.infocusDirectorySchedule??={nextRun:0,syncing:false};

export async function syncDirectory(proposed?:Credentials){
 const c=await pool.connect();
 let acquired=false;
 try{
  const lock=await c.query("SELECT pg_try_advisory_lock(hashtext(current_schema()||':entra')) AS ok");
  if(!lock.rows[0].ok)throw new AppError('A sync is already running.',409);
  acquired=true; schedule.syncing=true;
  const current=connection(), config=proposed||current;
  if(!config)throw new AppError('Enter your Microsoft Entra connection details.');
  if(current&&current.tenant.toLowerCase()!==config.tenant.toLowerCase())throw new AppError('This portal is already linked to another tenant.');
  try{
   const users=await directory(config);
   await transaction(async db=>{
    await db.query(`INSERT INTO employees(tenant_id,entra_object_id,display_name,email,auth_source,roles,employment_status)
     SELECT $1,x.id,x.name,x.email,'entra',ARRAY['Employee'],'Inactive'
     FROM jsonb_to_recordset($2::jsonb) AS x(id uuid,name text,email text)
     ON CONFLICT(tenant_id,entra_object_id) DO UPDATE SET display_name=excluded.display_name,email=excluded.email
     WHERE employees.auth_source='entra'`,[config.tenant,JSON.stringify(users.map(u=>({id:u.id,name:u.displayName,email:u.mail||u.userPrincipalName})))]);
    await db.query("UPDATE employees SET employment_status='Inactive',access_verified_at=NULL WHERE tenant_id=$1 AND auth_source='entra' AND NOT (entra_object_id=ANY($2::uuid[]))",[config.tenant,users.map(u=>u.id)]);
    await db.query("DELETE FROM sessions USING employees e WHERE sessions.employee_id=e.id AND e.tenant_id=$1 AND e.auth_source='entra' AND e.employment_status='Inactive'",[config.tenant]);
    await db.query("INSERT INTO sync_runs(status,processed,message,finished_at) VALUES('Succeeded',$1,'Entra directory',now())",[users.length]);
   });
   if(proposed)storeConnection({...config,ssoEnabled:current?.ssoEnabled??false});
   return {processed:users.length};
  }catch(e){
   const message=e instanceof AppError?e.message:'Directory sync failed. Check connectivity and directory permissions.';
   await c.query("INSERT INTO sync_runs(status,message,finished_at) VALUES('Failed',$1,now())",[message]);
   throw new AppError(message,502);
  }
 }finally{if(acquired)schedule.syncing=false;try{await c.query("SELECT pg_advisory_unlock(hashtext(current_schema()||':entra'))")}finally{c.release()}}
}
export function startDirectorySync(){
 if(schedule.nextRun)return;
 schedule.nextRun=Date.now()+intervalMs;
 const tick=async()=>{schedule.nextRun=Date.now()+intervalMs;try{if(connection())await syncDirectory()}catch{ /* The next scheduled run retries. */ }};
 const timer=setInterval(tick,intervalMs);timer.unref();
}
