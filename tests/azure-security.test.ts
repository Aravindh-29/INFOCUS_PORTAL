import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,readFileSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pool,schema} from '../src/server/db.ts';
import {connection,storeConnection,credentials} from '../src/server/entra-settings.ts';
import {setSsoEnabled} from '../src/server/azure-access.ts';
import {syncDirectory} from '../src/server/entra-sync.ts';
import {configuration} from '../src/server/configuration.ts';
import type {Actor} from '../src/domain/rules.ts';

if(schema!=='infocus_portal_test')throw Error('Azure tests require the isolated test schema.');
test('Azure settings, Graph sync and administrator protections',async t=>{
 const originalDirectory=process.cwd(),originalFetch=globalThis.fetch;
 const scratch=mkdtempSync(join(tmpdir(),'infocus-azure-security-'));
 const tenant=randomUUID(),objectId=randomUUID(),employeeId=randomUUID(),actorId=randomUUID();
 const settings={tenant,client:randomUUID(),secret:'fake-test-secret',ssoEnabled:false};
 const actor:Actor={id:actorId,display_name:'Security test Admin',email:actorId+'@test.invalid',department:'',job_title:'',location:'',roles:['Admin']};
 process.chdir(scratch);
 try{
  await pool.query("INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles) VALUES($1,$2,$3,'Security test Admin',$4,'local',ARRAY['Admin'])",[actorId,randomUUID(),randomUUID(),actor.email]);
  storeConnection(settings);
  await t.test('connection IDs are normalized and secrets stay in server settings',()=>{
   assert.equal(credentials.parse({...settings,tenant:tenant.toUpperCase()}).tenant,tenant);
   assert.equal(connection()?.secret,'fake-test-secret');
  });
  await t.test('non-admins cannot switch SSO',async()=>{
   await assert.rejects(setSsoEnabled({...actor,roles:['Employee']},true),{status:403});
  });
  await t.test('SSO requires an active Microsoft administrator',async()=>{
   await assert.rejects(setSsoEnabled(actor,true),/Activate an Entra administrator/);
   assert.equal(connection()?.ssoEnabled,false);
  });
  await pool.query("INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles) VALUES($1,$2,$3,'Microsoft test Admin',$4,'entra',ARRAY['Admin'])",[employeeId,tenant,objectId,employeeId+'@test.invalid']);
  await t.test('sync and SSO changes cannot race',async()=>{
   const client=await pool.connect();
   try{
    await client.query("SELECT pg_advisory_lock(hashtext(current_schema()||':entra'))");
    await assert.rejects(setSsoEnabled(actor,true),{status:409});
    assert.equal(connection()?.ssoEnabled,false);
   }finally{await client.query("SELECT pg_advisory_unlock(hashtext(current_schema()||':entra'))");client.release();}
  });
  await t.test('enabling SSO revokes local sessions and audits without secrets',async()=>{
   await pool.query("INSERT INTO sessions(token_hash,employee_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[randomUUID(),actorId]);
   await setSsoEnabled(actor,true);
   assert.equal(connection()?.ssoEnabled,true);
   assert.equal((await pool.query('SELECT 1 FROM sessions WHERE employee_id=$1',[actorId])).rowCount,0);
   const log=(await pool.query("SELECT details FROM audit_events WHERE actor_id=$1 AND action='SsoSettingChanged'",[actorId])).rows;
   assert.equal(log.length,1);assert.deepEqual(log[0].details,{enabled:true});
  });
  await t.test('a local Admin cannot count as the remaining Admin in SSO mode',async()=>{
   await assert.rejects(configuration(actor,{action:'user',id:employeeId,displayName:'Microsoft test Admin',employeeNumber:'',department:'',jobTitle:'',location:'',employmentStatus:'Inactive',roles:['Admin'],joinedOn:null,employmentType:'Permanent',workArrangement:'Office'}),/administrator who can sign in/);
  });
  await t.test('Graph pagination cannot send the bearer token to another host',async()=>{
   let calls=0;
   globalThis.fetch=async()=>{calls++;return Response.json(calls===1?{access_token:'fake-token'}:{value:[],'@odata.nextLink':'https://untrusted.invalid/steal'});};
   await assert.rejects(syncDirectory(),/Invalid Microsoft Graph page/);
   assert.equal(calls,2);
   assert.equal((await pool.query('SELECT employment_status FROM employees WHERE id=$1',[employeeId])).rows[0].employment_status,'Active');
  });
  await t.test('successful sync preserves portal roles and SSO and imports users inactive',async()=>{
   const newObject=randomUUID();let calls=0;
   globalThis.fetch=async()=>Response.json(++calls===1?{access_token:'fake-token'}:{value:[
    {id:objectId,displayName:'Microsoft test Admin',userPrincipalName:employeeId+'@test.invalid',userType:'Member',accountEnabled:true},
    {id:newObject,displayName:'New test member',userPrincipalName:newObject+'@test.invalid',userType:'Member',accountEnabled:true}
   ]});
   await syncDirectory({...settings,ssoEnabled:false});
   assert.equal(connection()?.ssoEnabled,true);
   const rows=(await pool.query('SELECT roles,employment_status FROM employees WHERE tenant_id=$1 ORDER BY employment_status',[tenant])).rows;
   assert.deepEqual(rows,[{roles:['Admin'],employment_status:'Active'},{roles:['Employee'],employment_status:'Inactive'}]);
   assert.equal(readFileSync('.env.entra.json','utf8').includes('fake-token'),false);
  });
 }finally{
  globalThis.fetch=originalFetch;
  process.chdir(originalDirectory);
  unlinkSync(join(scratch,'.env.entra.json'));rmdirSync(scratch);
  await pool.query('DELETE FROM audit_events WHERE actor_id=$1',[actorId]);
  await pool.query('DELETE FROM sessions WHERE employee_id=$1 OR employee_id IN (SELECT id FROM employees WHERE tenant_id=$2)',[actorId,tenant]);
  await pool.query('DELETE FROM employees WHERE id=$1 OR tenant_id=$2',[actorId,tenant]);
  await pool.end();
 }
});
