import {endpoint,readBody,requireActor} from '@/server/http';
import {requireAdmin} from '@/domain/rules';
import {connection,credentials} from '@/server/entra-settings';
import {schedule,syncDirectory} from '@/server/entra-sync';
import {pool} from '@/server/db';
import {revealClientSecret,setSsoEnabled} from '@/server/azure-access';
import {beginMicrosoftReveal,revealWithMicrosoft} from '@/server/secret-reveal-oidc';
import {appUrl} from '@/server/auth';
import {resetTenant,tenantResetPreview} from '@/server/tenant-reset';

export async function GET(){return endpoint(async()=>{
 requireAdmin(await requireActor());
 const config=connection();
 const last=(await pool.query('SELECT status,processed,message,finished_at FROM sync_runs ORDER BY started_at DESC LIMIT 1')).rows[0];
 return {ssoEnabled:!!config?.ssoEnabled,nextRun:config?schedule.nextRun:0,syncing:schedule.syncing,tenant:config?.tenant,client:config?.client,redirect:new URL('/auth/callback',appUrl()).href,last};
})}
export async function POST(request:Request){return endpoint(async()=>{
 const actor=await requireActor();requireAdmin(actor);
 const body=await readBody(request);
 if(body.action==='tenantPreview')return tenantResetPreview(actor);
 if(body.action==='changeTenant')return resetTenant(actor,body);
 if(body.action==='sso')return setSsoEnabled(actor,body.enabled);
 if(body.action==='beginMicrosoftReveal')return beginMicrosoftReveal(actor,body);
 if(body.action==='revealSecret'){
  if(body.method==='microsoft')return revealWithMicrosoft(actor,body);
  return revealClientSecret(actor,body);
 }
 return syncDirectory(body.action==='sync'?undefined:credentials.parse(body));
})}
