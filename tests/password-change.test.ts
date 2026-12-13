import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {pool,schema} from '../src/server/db.ts';
import {changeOwnPassword} from '../src/server/password-change.ts';
import {createLocalLoginSession} from '../src/server/local-login-session.ts';
import {hashPassword,verifyPassword} from '../src/server/password.ts';
import {bootstrapPassword} from '../src/server/bootstrap-password.ts';
import type {Actor} from '../src/domain/rules.ts';
if(schema!=='infocus_portal_test')throw Error('Password tests require the isolated test schema.');

test('bootstrap defaults require a change and configured passwords are preserved',()=>{
 assert.deepEqual(bootstrapPassword(undefined),{password:'Admin@123',mustChange:true});
 assert.deepEqual(bootstrapPassword(''),{password:'Admin@123',mustChange:true});
 assert.deepEqual(bootstrapPassword('Custom-secret-2026'),{password:'Custom-secret-2026',mustChange:false});
 assert.throws(()=>bootstrapPassword('REPLACE_WITH_PASSWORD'));
});
test('self-service password changes validate ownership, revoke sessions and clear the required flag',async t=>{
 const id=randomUUID(),entraId=randomUUID();
 const actor:Actor={id,email:id+'@test.invalid',display_name:'Password test',roles:['Admin'],department:'',job_title:'',location:'',password_change_required:true};
 const key=createHash('sha256').update('password-change:'+id).digest('hex');
 const newPassword='A-new-password-2026!';
 try{
  await pool.query("INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles) VALUES($1,$2,$3,'Password test',$4,'local',ARRAY['Admin'])",[id,randomUUID(),randomUUID(),actor.email]);
  await pool.query("INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles) VALUES($1,$2,$3,'Entra password test',$4,'entra',ARRAY['Employee'])",[entraId,randomUUID(),randomUUID(),entraId+'@test.invalid']);
  await pool.query('INSERT INTO local_credentials(employee_id,login_email,password_hash,must_change_password) VALUES($1,$2,$3,true)',[id,actor.email,await hashPassword('Admin@123')]);
  await pool.query("INSERT INTO sessions(token_hash,employee_id,expires_at) VALUES($1,$2,now()+interval '1 hour'),($3,$2,now()+interval '1 hour')",[randomUUID(),id,randomUUID()]);
  await t.test('incorrect current password, confirmation mismatch and short password fail',async()=>{
   await assert.rejects(changeOwnPassword(actor,{currentPassword:'wrong',newPassword,confirmPassword:newPassword}),/current password is incorrect/);
   await assert.rejects(changeOwnPassword(actor,{currentPassword:'Admin@123',newPassword,confirmPassword:'mismatch'}));
   await assert.rejects(changeOwnPassword(actor,{currentPassword:'Admin@123',newPassword:'short',confirmPassword:'short'}));
   assert.equal((await pool.query('SELECT count(*)::int AS n FROM sessions WHERE employee_id=$1',[id])).rows[0].n,2);
  });
  await t.test('Microsoft accounts cannot set local passwords',async()=>{
   await assert.rejects(changeOwnPassword({...actor,id:entraId},{currentPassword:'Admin@123',newPassword,confirmPassword:newPassword}),{status:403});
  });
  await t.test('valid change hashes password, revokes all sessions and does not expose passwords in audit',async()=>{
   await changeOwnPassword(actor,{currentPassword:'Admin@123',newPassword,confirmPassword:newPassword});
   const credential=(await pool.query('SELECT password_hash,must_change_password FROM local_credentials WHERE employee_id=$1',[id])).rows[0];
   assert.equal(credential.must_change_password,false);
   assert.equal(await verifyPassword(newPassword,credential.password_hash),true);
   assert.equal(await verifyPassword('Admin@123',credential.password_hash),false);
   assert.equal((await pool.query('SELECT count(*)::int AS n FROM sessions WHERE employee_id=$1',[id])).rows[0].n,0);
   const events=JSON.stringify((await pool.query('SELECT * FROM audit_events WHERE actor_id=$1',[id])).rows);
   assert.equal(events.includes(newPassword),false);assert.equal(events.includes('Admin@123'),false);
  });
  await t.test('a password change racing a sign-in cannot leave an old-password session',async()=>{
   const tokenHash=randomUUID(),nextPassword='Concurrent-password-2026!';
   const results=await Promise.allSettled([
    createLocalLoginSession(actor.email,newPassword,{tokenHash,seconds:3600,mode:'local',attemptKey:key}),
    changeOwnPassword(actor,{currentPassword:newPassword,newPassword:nextPassword,confirmPassword:nextPassword}),
   ]);
   assert.equal(results[1].status,'fulfilled');
   if(results[0].status==='rejected')assert.equal(results[0].reason.status,401);
   assert.equal((await pool.query('SELECT count(*)::int AS n FROM sessions WHERE token_hash=$1',[tokenHash])).rows[0].n,0);
   // A login queued behind an in-progress credential update must verify the new
   // locked row, rather than trusting a hash read before the password change.
   const client=await pool.connect();
   try{
    await client.query('BEGIN');
    await client.query('SELECT employee_id FROM local_credentials WHERE employee_id=$1 FOR UPDATE',[id]);
    const stale=createLocalLoginSession(actor.email,nextPassword,{tokenHash:randomUUID(),seconds:3600,mode:'local',attemptKey:key});
    const rejected=assert.rejects(stale,{status:401});
    await client.query('UPDATE local_credentials SET password_hash=$2 WHERE employee_id=$1',[id,await hashPassword(newPassword)]);
    await client.query('COMMIT');await rejected;
   }finally{await client.query('ROLLBACK');client.release()}
  });
  await t.test('repeated incorrect password attempts are limited',async()=>{
   for(let attempt=0;attempt<8;attempt++)await assert.rejects(changeOwnPassword(actor,{currentPassword:'wrong',newPassword:'Another-secret-2026',confirmPassword:'Another-secret-2026'}),{status:400});
   await assert.rejects(changeOwnPassword(actor,{currentPassword:newPassword,newPassword:'Another-secret-2026',confirmPassword:'Another-secret-2026'}),{status:429});
  });
 }finally{
  await pool.query('DELETE FROM audit_events WHERE actor_id=ANY($1::uuid[])',[[id,entraId]]);
  await pool.query('DELETE FROM sessions WHERE employee_id=ANY($1::uuid[])',[[id,entraId]]);
  await pool.query('DELETE FROM local_credentials WHERE employee_id=ANY($1::uuid[])',[[id,entraId]]);
  await pool.query('DELETE FROM employees WHERE id=ANY($1::uuid[])',[[id,entraId]]);
  await pool.query('DELETE FROM login_attempts WHERE identifier=ANY($1::text[])',[[key,createHash('sha256').update('password-change:'+entraId).digest('hex')]]);
  await pool.end();
 }
});
