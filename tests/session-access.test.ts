import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pool,schema} from '../src/server/db.ts';
import {sessionActor} from '../src/server/session-access.ts';

if(schema!=='infocus_portal_test')throw Error('Session tests require the isolated test schema.');
test('session lifetime, directory rechecks and revocation remain independent',async t=>{
 const originalFetch=globalThis.fetch,originalInterval=process.env.ACCESS_MAX_AGE_SECONDS;
 const employee=randomUUID(),tenant=randomUUID(),objectId=randomUUID(),hash=randomUUID();
 const config={tenant,client:randomUUID(),secret:'fake-session-test-secret',ssoEnabled:true};
 const policy={localAllowed:false,mode:'entra',entra:config};
 process.env.ACCESS_MAX_AGE_SECONDS='900';
 async function session(){await pool.query("INSERT INTO sessions(token_hash,employee_id,created_at,expires_at) VALUES($1,$2,now()-interval '1 hour',now()+interval '1 hour') ON CONFLICT(token_hash) DO UPDATE SET expires_at=excluded.expires_at",[hash,employee]);}
 async function stale(){await pool.query("UPDATE employees SET access_verified_at=now()-interval '16 minutes',employment_status='Active',roles=ARRAY['Admin','Employee'] WHERE id=$1",[employee]);}
 function mockGraph(accountEnabled=true){let calls=0;globalThis.fetch=async()=>Response.json(++calls%2===1?{access_token:'fake-token'}:{id:objectId,accountEnabled,userType:'Member'});return ()=>calls;}
 try{
  await pool.query("INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles,access_verified_at) VALUES($1,$2,$3,'Session regression',$4,'entra',ARRAY['Admin','Employee'],now())",[employee,tenant,objectId,employee+'@test.invalid']);
  await session();
  await t.test('an active session older than 15 minutes works without interactive sign-in',async()=>{
   globalThis.fetch=async()=>{throw Error('Fresh directory state must not call Microsoft');};
   const actor=await sessionActor(hash,policy);assert.equal(actor?.id,employee);assert.deepEqual(actor?.roles,['Admin','Employee']);
  });
  await t.test('a due directory check refreshes verification but not cookie/database expiry or portal roles',async()=>{
   await stale();const before=(await pool.query('SELECT created_at,expires_at FROM sessions WHERE token_hash=$1',[hash])).rows[0];
   const calls=mockGraph();assert.equal((await sessionActor(hash,policy))?.id,employee);assert.equal(calls(),2);
   assert.deepEqual((await pool.query('SELECT created_at,expires_at FROM sessions WHERE token_hash=$1',[hash])).rows[0],before);
   assert.deepEqual((await pool.query('SELECT roles FROM employees WHERE id=$1',[employee])).rows[0].roles,['Admin','Employee']);
  });
  await t.test('a temporary Microsoft failure returns 503 without revoking or renewing the session',async()=>{
   await stale();globalThis.fetch=async()=>new Response(null,{status:503});
   await assert.rejects(sessionActor(hash,policy),{status:503});
   assert.equal((await pool.query('SELECT 1 FROM sessions WHERE token_hash=$1',[hash])).rowCount,1);
   mockGraph();assert.equal((await sessionActor(hash,policy))?.id,employee);
  });
  await t.test('fresh verification from another sign-in cannot revive an expired session',async()=>{
   await pool.query("UPDATE sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1",[hash]);
   await pool.query('UPDATE employees SET access_verified_at=now() WHERE id=$1',[employee]);
   assert.equal(await sessionActor(hash,policy),null);await session();
  });
  await t.test('tenant mismatch, no role and local deactivation still block access',async()=>{
   assert.equal(await sessionActor(hash,{...policy,entra:{...config,tenant:randomUUID()}}),null);
   await pool.query("UPDATE employees SET roles='{}' WHERE id=$1",[employee]);assert.equal(await sessionActor(hash,policy),null);
   await pool.query("UPDATE employees SET roles=ARRAY['Admin'],employment_status='Inactive' WHERE id=$1",[employee]);assert.equal(await sessionActor(hash,policy),null);
   await stale();
  });
  await t.test('confirmed disabled directory accounts revoke every session for that employee',async()=>{
   await session();await pool.query("INSERT INTO sessions(token_hash,employee_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[randomUUID(),employee]);mockGraph(false);
   assert.equal(await sessionActor(hash,policy),null);assert.equal((await pool.query('SELECT 1 FROM sessions WHERE employee_id=$1',[employee])).rowCount,0);
  });
  await t.test('revocation during a slow Microsoft check cannot resurrect the session',async()=>{
   await session();await stale();
   let release!:()=>void,started!:()=>void;
   const waiting=new Promise<void>(resolve=>{release=resolve;}),began=new Promise<void>(resolve=>{started=resolve;});let calls=0;
   globalThis.fetch=async()=>{if(++calls===1)return Response.json({access_token:'fake-token'});started();await waiting;return Response.json({id:objectId,accountEnabled:true,userType:'Member'});};
   const result=sessionActor(hash,policy);await began;
   await pool.query('DELETE FROM sessions WHERE token_hash=$1',[hash]);release();assert.equal(await result,null);
  });
 }finally{
  globalThis.fetch=originalFetch;if(originalInterval===undefined)delete process.env.ACCESS_MAX_AGE_SECONDS;else process.env.ACCESS_MAX_AGE_SECONDS=originalInterval;
  await pool.query('DELETE FROM sessions WHERE employee_id=$1',[employee]);await pool.query('DELETE FROM employees WHERE id=$1',[employee]);await pool.end();
 }
});
