import {pool,transaction} from './db.ts';
import {freshSession,boundedSeconds} from './session-policy.ts';
import {localAccountAllowed} from './login-policy.ts';
import {recognisedRoles,type Actor} from '../domain/rules.ts';
import {verifyEntraAccount} from './entra-verification.ts';
import type {Credentials} from './entra-settings.ts';

type SessionPolicy={localAllowed:boolean;mode:string|undefined;entra:Credentials|null};
const checks=new Map<string,Promise<boolean>>();
const lookup=`SELECT e.*,s.created_at AS session_created_at,s.expires_at AS session_expires_at,c.must_change_password
 FROM sessions s JOIN employees e ON e.id=s.employee_id LEFT JOIN local_credentials c ON c.employee_id=e.id
 WHERE s.token_hash=$1 AND s.expires_at>now() AND e.employment_status='Active'`;

async function recheck(user:{id:string;tenant_id:string;entra_object_id:string},config:Credentials){
 const key=user.tenant_id+':'+user.entra_object_id;
 const existing=checks.get(key);if(existing)return existing;
 const pending=(async()=>{
  const allowed=await verifyEntraAccount(config,user.entra_object_id);
  if(allowed){
   // This is a directory-verification timestamp, not a session renewal. The
   // original session expiry is never extended by this or another login.
   await pool.query("UPDATE employees SET access_verified_at=now() WHERE id=$1 AND tenant_id=$2 AND entra_object_id=$3 AND auth_source='entra' AND employment_status='Active'",[user.id,user.tenant_id,user.entra_object_id]);
  }else{
   await transaction(async db=>{
    await db.query("UPDATE employees SET access_verified_at=NULL WHERE id=$1 AND tenant_id=$2 AND auth_source='entra'",[user.id,user.tenant_id]);
    await db.query('DELETE FROM sessions WHERE employee_id=$1',[user.id]);
   });
  }
  return allowed;
 })();
 checks.set(key,pending);
 try{return await pending;}finally{if(checks.get(key)===pending)checks.delete(key);}
}

export async function sessionActor(tokenHash:string,policy:SessionPolicy):Promise<Actor|null>{
 let user=(await pool.query(lookup,[tokenHash])).rows[0];if(!user)return null;
 if(user.auth_source==='entra'){
  if(!policy.entra||user.tenant_id!==policy.entra.tenant.toLowerCase())return null;
  if(!freshSession(user.access_verified_at,boundedSeconds(process.env.ACCESS_MAX_AGE_SECONDS,900,60,43200))){
   if(!await recheck(user,policy.entra))return null;
   // A local administrator, directory sync, password change or another request
   // may have revoked this session while Microsoft was being contacted.
   user=(await pool.query(lookup,[tokenHash])).rows[0];if(!user)return null;
   if(user.auth_source!=='entra'||user.tenant_id!==policy.entra.tenant.toLowerCase())return null;
  }
 }else if(user.auth_source!=='local'||!policy.localAllowed||!localAccountAllowed(policy.mode,user.email,user.roles))return null;
 const roles=recognisedRoles(user.roles);if(!roles.length)return null;
 return {id:user.id,display_name:user.display_name,email:user.email,department:user.department,job_title:user.job_title,location:user.location,roles,password_change_required:user.auth_source==='local'&&!!user.must_change_password};
}
