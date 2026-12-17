import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {existsSync,mkdtempSync,readdirSync,readFileSync,rmdirSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pool} from '../src/server/db.ts';
import {connection,storeConnection} from '../src/server/entra-settings.ts';
import {revealClientSecret} from '../src/server/azure-access.ts';
import {hashPassword} from '../src/server/password.ts';
import {setupAdminEmail} from '../src/server/login-policy.ts';
import type {Actor} from '../src/domain/rules.ts';

test('Azure secret reveal requires an active administrator, password confirmation and an audit entry',async()=>{
 const root=process.cwd(),scratch=mkdtempSync(join(tmpdir(),'infocus-secret-reveal-'));
 const schema='secret_reveal_test_'+randomUUID().replaceAll('-','');
 const db=new pg.Client({connectionString:process.env.DATABASE_URL});
 const config={tenant:randomUUID(),client:randomUUID(),secret:'disposable-test-secret',ssoEnabled:true};
 const password='disposable-test-password',setupPassword='disposable-setup-password';
 await db.connect();
 try{
  await db.query(`CREATE SCHEMA "${schema}"`);
  await db.query(`SET search_path TO "${schema}",pg_catalog`);
  for(const file of readdirSync(join(root,'database/migrations')).filter(file=>file.endsWith('.sql')).sort()){
   await db.query(readFileSync(join(root,'database/migrations',file),'utf8'));
  }
  pool.options.options=`-c search_path=${schema},pg_catalog`;
  process.chdir(scratch);
  storeConnection(config);
  async function admin(email:string,source:'local'|'entra',credential?:string):Promise<Actor>{
   const id=randomUUID();
   await db.query("INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles) VALUES($1,$2,$3,'Test administrator',$4,$5,ARRAY['Admin'])",[id,config.tenant,randomUUID(),email,source]);
   if(credential)await db.query('INSERT INTO local_credentials(employee_id,login_email,password_hash) VALUES($1,$2,$3)',[id,email,await hashPassword(credential)]);
   return {id,email,display_name:'Test administrator',department:'',job_title:'',location:'',roles:['Admin']};
  }
  const local=await admin('local@example.invalid','local',password);
  const setup=await admin(setupAdminEmail,'local',setupPassword);
  const microsoft=await admin('microsoft@example.invalid','entra');
  const body={tenant:config.tenant,client:config.client,password};
  await assert.rejects(revealClientSecret({...local,roles:['Employee']},body),{status:403});
  await assert.rejects(revealClientSecret(local,{...body,password:'incorrect'}),{status:403});
  await assert.rejects(revealClientSecret(local,{...body,client:randomUUID()}),{status:409});
  assert.deepEqual(await revealClientSecret(local,body),{secret:config.secret});
  await assert.rejects(revealClientSecret(microsoft,body),{status:403});
  assert.deepEqual(await revealClientSecret(microsoft,{...body,password:setupPassword}),{secret:config.secret});
  await db.query('UPDATE local_credentials SET must_change_password=true WHERE employee_id=$1',[setup.id]);
  await assert.rejects(revealClientSecret(microsoft,{...body,password:setupPassword}),{status:403});
  for(let i=0;i<5;i++)await assert.rejects(revealClientSecret(local,{...body,password:'incorrect'}),{status:403});
  await assert.rejects(revealClientSecret(local,body),{status:429});
  const events=(await db.query("SELECT actor_id,details FROM audit_events WHERE action='AzureClientSecretRevealed' ORDER BY actor_id")).rows;
  assert.equal(events.length,2);
  assert.deepEqual(new Set(events.map(event=>event.actor_id)),new Set([local.id,microsoft.id]));
  for(const event of events)assert.deepEqual(event.details,{
   tenant:config.tenant,client:config.client,method:'local',verifiedBy:event.actor_id===local.id?local.id:setup.id,
  });
  assert.deepEqual(connection(),config);
 }finally{
  process.chdir(root);
  await pool.end();
  await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await db.end();
  const file=join(scratch,'.env.entra.json');
  if(existsSync(file))unlinkSync(file);
  rmdirSync(scratch);
 }
});
