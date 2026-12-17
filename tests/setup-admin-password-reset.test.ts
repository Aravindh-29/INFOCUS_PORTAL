import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import pg from 'pg';
import type {Actor,Role} from '../src/domain/rules.ts';
import {administration} from '../src/server/administration.ts';
import {pool} from '../src/server/db.ts';
import {setupAdminEmail} from '../src/server/login-policy.ts';
import {hashPassword,verifyPassword} from '../src/server/password.ts';
import {resetSetupAdminPassword} from '../src/server/password-change.ts';

test('portal Admin password recovery is restricted to the local setup account',async t=>{
 const db=new pg.Client({connectionString:process.env.DATABASE_URL});
 const schema='setup_admin_reset_test_'+randomUUID().replaceAll('-','');
 await db.connect();
 try{
  await db.query(`CREATE SCHEMA "${schema}"`);
  await db.query(`SET search_path TO "${schema}",pg_catalog`);
  await db.query(await readFile(new URL('../database/schema.sql',import.meta.url),'utf8'));
  pool.options.options=`-c search_path=${schema},pg_catalog`;
  assert.equal((await pool.query('SELECT current_schema() AS schema')).rows[0].schema,schema);
  const originalPassword='Initial fixture password';
  const originalHash=await hashPassword(originalPassword);
  async function employee(email:string,source:'local'|'entra',role:Role):Promise<Actor>{
   const id=randomUUID();
   await db.query(`INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles)
    VALUES($1,$2,$3,'Fixture user',$4,$5,ARRAY[$6]::text[])`,[id,randomUUID(),randomUUID(),email,source,role]);
   if(source==='local'){
    await db.query('INSERT INTO local_credentials(employee_id,login_email,password_hash) VALUES($1,$2,$3)',[id,email,originalHash]);
   }
   return {id,email,display_name:'Fixture user',roles:[role],department:'',location:'',job_title:''};
  }
  async function addSession(id:string){
   await db.query("INSERT INTO sessions(token_hash,employee_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[randomUUID(),id]);
  }
  const setup=await employee(setupAdminEmail,'local','Admin');
  const local=await employee('other-admin@example.invalid','local','Admin');
  const entra=await employee('microsoft-admin@example.invalid','entra','Admin');
  const replacement='New password with spaces & punctuation!';
  const request={action:'resetSetupAdminPassword',employeeId:setup.id,newPassword:replacement,confirmPassword:replacement};

  await t.test('non-admin and demoted or inactive Admin accounts cannot reset the password',async()=>{
   for(const role of ['Employee','Approver','HR'] as const){
    const staff=await employee(role+'@example.invalid','local',role);
    await assert.rejects(resetSetupAdminPassword(staff,request),{status:403});
   }
   await db.query("UPDATE employees SET roles=ARRAY['Employee'] WHERE id=$1",[entra.id]);
   await assert.rejects(resetSetupAdminPassword(entra,request),{status:403});
   await db.query("UPDATE employees SET roles=ARRAY['Admin'], employment_status='Inactive' WHERE id=$1",[entra.id]);
   await assert.rejects(resetSetupAdminPassword(entra,request),{status:403});
   await db.query("UPDATE employees SET employment_status='Active' WHERE id=$1",[entra.id]);
  });
  await t.test('the selected employee must be the local setup Admin with its matching credential',async()=>{
   for(const employeeId of [local.id,entra.id,randomUUID()]){
    await assert.rejects(resetSetupAdminPassword(entra,{...request,employeeId}));
   }
   await db.query("UPDATE local_credentials SET login_email='mismatched@example.invalid' WHERE employee_id=$1",[setup.id]);
   await assert.rejects(resetSetupAdminPassword(entra,request));
   await db.query('UPDATE local_credentials SET login_email=$2 WHERE employee_id=$1',[setup.id,setupAdminEmail]);
   await db.query("UPDATE employees SET auth_source='entra' WHERE id=$1",[setup.id]);
   await assert.rejects(resetSetupAdminPassword(entra,request));
   await db.query("UPDATE employees SET auth_source='local', roles=ARRAY['Employee'] WHERE id=$1",[setup.id]);
   await assert.rejects(resetSetupAdminPassword(entra,request));
   await db.query("UPDATE employees SET roles=ARRAY['Admin'] WHERE id=$1",[setup.id]);
  });
  await t.test('requires a matching password of 12–200 characters',async()=>{
   for(const value of ['', 'x'.repeat(11),'x'.repeat(201)]){
    await assert.rejects(resetSetupAdminPassword(entra,{...request,newPassword:value,confirmPassword:value}));
   }
   await assert.rejects(resetSetupAdminPassword(entra,{...request,confirmPassword:'A different password'}));
   assert.equal((await db.query('SELECT password_hash FROM local_credentials WHERE employee_id=$1',[setup.id])).rows[0].password_hash,originalHash);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM audit_events')).rows[0].n,0);
  });
  await t.test('Microsoft Admin resets only the selected account, invalidates its sessions, and records the actor',async()=>{
   for(const id of [setup.id,setup.id,entra.id,local.id])await addSession(id);
   const keys=[setupAdminEmail,'password-change:'+setup.id,'azure-secret-reveal:'+setup.id,local.email]
    .map(key=>createHash('sha256').update(key).digest('hex'));
   for(const key of keys)await db.query('INSERT INTO login_attempts(identifier,attempts) VALUES($1,9)',[key]);
   await db.query('UPDATE local_credentials SET must_change_password=true WHERE employee_id=$1',[setup.id]);
   assert.deepEqual(await resetSetupAdminPassword(entra,request),{ok:true,signInRequired:false});
   const saved=(await db.query('SELECT password_hash,must_change_password FROM local_credentials WHERE employee_id=$1',[setup.id])).rows[0];
   assert.ok(await verifyPassword(replacement,saved.password_hash));
   assert.equal(await verifyPassword(originalPassword,saved.password_hash),false);
   assert.equal(saved.must_change_password,false);
   assert.equal((await db.query('SELECT password_hash FROM local_credentials WHERE employee_id=$1',[local.id])).rows[0].password_hash,originalHash);
   assert.deepEqual((await db.query('SELECT employee_id FROM sessions')).rows.map(row=>row.employee_id).sort(),[local.id,entra.id].sort());
   assert.deepEqual((await db.query('SELECT identifier FROM login_attempts')).rows,[{identifier:keys[3]}]);
   const events=await db.query('SELECT actor_id,entity_id,details FROM audit_events WHERE entity_id=$1',[setup.id]);
   assert.equal(events.rowCount,1);
   assert.equal(events.rows[0].actor_id,entra.id);
   assert.equal(events.rows[0].details.method,'admin-reset');
   assert.equal(events.rows[0].details.sessionsRevoked,true);
   const details=JSON.stringify(events.rows[0].details);
   for(const sensitive of [replacement,originalPassword,originalHash,saved.password_hash])assert.ok(!details.includes(sensitive));
  });
  await t.test('another local Admin can reset it, and a self-reset requests fresh sign-in',async()=>{
   const next='A different local Admin password';
   await db.query("UPDATE employees SET employment_status='Inactive' WHERE id=$1",[setup.id]);
   assert.deepEqual(await administration(local,{...request,newPassword:next,confirmPassword:next}),{ok:true,signInRequired:false});
   assert.equal((await db.query('SELECT employment_status FROM employees WHERE id=$1',[setup.id])).rows[0].employment_status,'Inactive');
   await db.query("UPDATE employees SET employment_status='Active' WHERE id=$1",[setup.id]);
   await addSession(setup.id);
   assert.deepEqual(await administration(setup,request),{ok:true,signInRequired:true});
   assert.equal((await db.query('SELECT 1 FROM sessions WHERE employee_id=$1',[setup.id])).rowCount,0);
  });
 }finally{
  await pool.end();
  await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await db.end();
 }
});
