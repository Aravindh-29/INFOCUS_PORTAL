import {z} from 'zod';
import {transaction,audit} from './db.ts';
import {connection,storeConnection} from './entra-settings.ts';
import {AppError,requireAdmin,type Actor} from '../domain/rules.ts';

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
