import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import pg from 'pg';
import {
 storeMicrosoftRevealGrant, takeMicrosoftRevealGrant, verifiedRevealObjectId, type RevealBinding,
} from '../src/server/secret-reveal-grants.ts';

const randomHash=()=>createHash('sha256').update(randomUUID()).digest('hex');

test('Microsoft reveal requires a fresh authentication for the configured tenant',()=>{
 const tenant=randomUUID(),objectId=randomUUID();
 const now=Date.UTC(2026,11,18,10),startedAt=new Date(now-20_000);
 const claims={tid:tenant,oid:objectId,auth_time:Math.floor(now/1000)-10};
 assert.equal(verifiedRevealObjectId(claims,tenant,startedAt,now),objectId);
 for(const invalid of [
  undefined, {...claims,tid:randomUUID()}, {...claims,oid:'invalid-object-id'},
  {...claims,auth_time:undefined}, {...claims,auth_time:String(claims.auth_time)},
  {...claims,auth_time:Math.floor(startedAt.getTime()/1000)-10},
  {...claims,auth_time:claims.auth_time-300}, {...claims,auth_time:claims.auth_time+300},
 ]){
  assert.throws(()=>verifiedRevealObjectId(invalid,tenant,startedAt,now));
 }
});

test('Microsoft reveal grants are bound to the admin, connection and session',async t=>{
 const database=new pg.Pool({connectionString:process.env.DATABASE_URL});
 const db=await database.connect();
 const schema='microsoft_reveal_test_'+randomUUID().replaceAll('-','');
 const tenant=randomUUID(),client=randomUUID();
 try{
  await db.query(`CREATE SCHEMA "${schema}"`);
  await db.query(`SET search_path TO "${schema}",pg_catalog`);
  await db.query(await readFile('database/schema.sql','utf8'));
  async function employee(source:'local'|'entra',role:'Admin'|'Employee'){
   const id=randomUUID(),objectId=randomUUID();
   await db.query(`INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles)
    VALUES($1,$2,$3,'Test user',$4,$5,ARRAY[$6]::text[])`,[id,tenant,objectId,id+'@example.invalid',source,role]);
   return {id,objectId};
  }
  async function session(actorId:string):Promise<RevealBinding>{
   const sessionHash=randomHash();
   await db.query("INSERT INTO sessions(token_hash,employee_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[sessionHash,actorId]);
   return {actorId,sessionHash,tenant,client};
  }
  const entraAdmin=await employee('entra','Admin');
  const secondAdmin=await employee('entra','Admin');
  const localAdmin=await employee('local','Admin');
  const employeeVerifier=await employee('entra','Employee');
  const entraSession=await session(entraAdmin.id);
  const localSession=await session(localAdmin.id);

  await t.test('an Entra admin can verify only their own Microsoft account',async()=>{
   await assert.rejects(storeMicrosoftRevealGrant(db,entraSession,secondAdmin.objectId,randomHash()));
   const proof=randomHash();
   await storeMicrosoftRevealGrant(db,entraSession,entraAdmin.objectId,proof);
   assert.equal(await takeMicrosoftRevealGrant(db,entraSession,proof),entraAdmin.id);
   await assert.rejects(takeMicrosoftRevealGrant(db,entraSession,proof));
  });
  await t.test('a local admin can verify with an active Entra admin for this tenant',async()=>{
   await assert.rejects(storeMicrosoftRevealGrant(db,localSession,employeeVerifier.objectId,randomHash()));
   await assert.rejects(storeMicrosoftRevealGrant(db,localSession,localAdmin.objectId,randomHash()));
   await assert.rejects(storeMicrosoftRevealGrant(db,{...localSession,tenant:randomUUID()},entraAdmin.objectId,randomHash()));
   const proof=randomHash();
   await storeMicrosoftRevealGrant(db,localSession,entraAdmin.objectId,proof);
   assert.equal(await takeMicrosoftRevealGrant(db,localSession,proof),entraAdmin.id);
  });
  await t.test('only the initiating account, session, connection and proof can redeem',async()=>{
   const anotherSession=await session(entraAdmin.id);
   const proof=randomHash();
   for(const [binding,hash] of [
    [anotherSession,proof], [{...entraSession,actorId:localAdmin.id},proof],
    [{...entraSession,tenant:randomUUID()},proof], [{...entraSession,client:randomUUID()},proof],
    [entraSession,randomHash()],
   ] as const){
    await storeMicrosoftRevealGrant(db,entraSession,entraAdmin.objectId,proof);
    await assert.rejects(takeMicrosoftRevealGrant(db,binding,hash));
   }
  });
  await t.test('expired proof and revoked verifier roles deny disclosure',async()=>{
   const proof=randomHash();
   await storeMicrosoftRevealGrant(db,localSession,secondAdmin.objectId,proof);
   await db.query("UPDATE azure_secret_reveal_grants SET expires_at=now()-interval '1 second' WHERE session_hash=$1",[localSession.sessionHash]);
   await assert.rejects(takeMicrosoftRevealGrant(db,localSession,proof));
   await storeMicrosoftRevealGrant(db,localSession,secondAdmin.objectId,proof);
   await db.query("UPDATE employees SET roles=ARRAY['Employee'] WHERE id=$1",[secondAdmin.id]);
   await assert.rejects(takeMicrosoftRevealGrant(db,localSession,proof));
  });
  await t.test('revoking the initiating session invalidates its grant',async()=>{
   const proof=randomHash();
   await storeMicrosoftRevealGrant(db,entraSession,entraAdmin.objectId,proof);
   await db.query('DELETE FROM sessions WHERE token_hash=$1',[entraSession.sessionHash]);
   await assert.rejects(takeMicrosoftRevealGrant(db,entraSession,proof));
  });
  await t.test('a local admin losing access cannot redeem an earlier verification',async()=>{
   const proof=randomHash();
   await storeMicrosoftRevealGrant(db,localSession,entraAdmin.objectId,proof);
   await db.query("UPDATE employees SET employment_status='Inactive' WHERE id=$1",[localAdmin.id]);
   await assert.rejects(takeMicrosoftRevealGrant(db,localSession,proof));
  });
 }finally{
  try{await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);}
  finally{db.release();await database.end();}
 }
});
