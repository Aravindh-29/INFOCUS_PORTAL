import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,readdirSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pool,schema} from '../src/server/db.ts';
import {resetTenant,tenantResetPreview} from '../src/server/tenant-reset.ts';
import {connection,storeConnection} from '../src/server/entra-settings.ts';
import {hashPassword} from '../src/server/password.ts';
import type {Actor} from '../src/domain/rules.ts';
if(schema!=='infocus_portal_test')throw Error('Tenant tests require test environment.');
test('tenant change keeps only setup Admin, clears workflow data and blocks old environment credentials',async()=>{
 const root=process.cwd(),scratch=mkdtempSync(join(tmpdir(),'infocus-tenant-'));
 const name='tenant_test_'+randomUUID().replaceAll('-','');
 const db=new pg.Client({connectionString:process.env.DATABASE_URL});await db.connect();
 const saved={AUTH_MODE:process.env.AUTH_MODE,APP_URL:process.env.APP_URL,ENTRA_TENANT_ID:process.env.ENTRA_TENANT_ID,ENTRA_CLIENT_ID:process.env.ENTRA_CLIENT_ID,ENTRA_CLIENT_SECRET:process.env.ENTRA_CLIENT_SECRET};
 try{
  await db.query(`CREATE SCHEMA "${name}"`);await db.query(`SET search_path TO "${name}",pg_catalog`);
  for(const file of readdirSync(join(root,'database/migrations')).filter(f=>f.endsWith('.sql')).sort())await db.query(readFileSync(join(root,'database/migrations',file),'utf8'));
  pool.options.options=`-c search_path=${name},pg_catalog`;
  process.chdir(scratch);process.env.AUTH_MODE='bootstrap';process.env.APP_URL='https://portal.example.test';
  const tenant=randomUUID(),config={tenant,client:randomUUID(),secret:'test-secret',ssoEnabled:true};storeConnection(config);
  process.env.ENTRA_TENANT_ID=tenant;process.env.ENTRA_CLIENT_ID=config.client;process.env.ENTRA_CLIENT_SECRET=config.secret;
  const keep=randomUUID(),employee=randomUUID(),oldAdmin=randomUUID();
  await db.query(`INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles) VALUES
   ($1,$4,gen_random_uuid(),'Admin','admin@infocus.local','local',ARRAY['Admin']),
   ($2,$4,gen_random_uuid(),'Employee','employee@test.invalid','entra',ARRAY['Employee']),
   ($3,$4,gen_random_uuid(),'Old Admin','old@test.invalid','entra',ARRAY['Admin'])`,[keep,employee,oldAdmin,tenant]);
  const password='Chosen-setup-password-123';
  await db.query('INSERT INTO local_credentials(employee_id,login_email,password_hash) VALUES($1,$2,$3)',[keep,'admin@infocus.local',await hashPassword(password)]);
  const actor:Actor={id:oldAdmin,display_name:'Old Admin',email:'old@test.invalid',roles:['Admin'],department:'',job_title:'',location:''};
  const company=(await db.query("INSERT INTO companies(name) VALUES('Keep Company') RETURNING id")).rows[0].id;
  const project=(await db.query("INSERT INTO projects(company_id,code,name,time_approver_id) VALUES($1,'KEEP','Keep Project',$2) RETURNING id",[company,oldAdmin])).rows[0].id;
  const assignment=(await db.query('INSERT INTO project_assignments(employee_id,project_id,approver_id,starts_on) VALUES($1,$2,$3,current_date) RETURNING id',[employee,project,oldAdmin])).rows[0].id;
  const sheet=(await db.query("INSERT INTO timesheets(employee_id,week_start) VALUES($1,date_trunc('week',current_date)::date) RETURNING id",[employee])).rows[0].id;
  await db.query("INSERT INTO time_entries(timesheet_id,assignment_id,work_date,minutes,work_location) VALUES($1,$2,current_date,60,'Office')",[sheet,assignment]);
  await db.query('INSERT INTO employee_hierarchy(employee_id,manager_id,hr_partner_id) VALUES($1,$2,$2)',[employee,oldAdmin]);
  const type=(await db.query("SELECT id FROM leave_types WHERE code='ANNUAL'")).rows[0].id;
  const leave=(await db.query("INSERT INTO leave_requests(employee_id,leave_type_id,approver_id,starts_on,ends_on,requested_units,reason) VALUES($1,$2,$3,current_date,current_date,2,'Test') RETURNING id",[employee,type,oldAdmin])).rows[0].id;
  await db.query("INSERT INTO leave_ledger(request_id,employee_id,leave_type_id,year,units,event) VALUES($1,$2,$3,2026,2,'Taken')",[leave,employee,type]);
  await db.query("INSERT INTO audit_events(actor_id,action,entity_type,entity_id) VALUES($1::uuid,'Test','employee',$1::text)",[oldAdmin]);
  await db.query("UPDATE mailbox_settings SET enabled=true,sender='old@test.invalid'");
  await db.query("INSERT INTO sessions(token_hash,employee_id,expires_at) VALUES('old',$1,now()+interval '1 hour')",[oldAdmin]);
  await db.query("INSERT INTO login_transactions(state_hash,browser_hash,verifier,nonce,expires_at) VALUES('s','b','v','n',now()+interval '1 hour')");
  const body={confirmation:'CHANGE TENANT',tenant,password};
  assert.equal((await tenantResetPreview(actor)).users,2);
  await db.query('UPDATE local_credentials SET must_change_password=true WHERE employee_id=$1',[keep]);
  assert.equal((await tenantResetPreview(actor)).setupAdminReady,false);
  await assert.rejects(resetTenant(actor,body),{status:403});
  await db.query('UPDATE local_credentials SET must_change_password=false WHERE employee_id=$1',[keep]);
  await db.query("UPDATE employees SET employment_status='Inactive' WHERE id=$1",[oldAdmin]);
  await assert.rejects(resetTenant(actor,body),{status:403});
  await db.query("UPDATE employees SET employment_status='Active' WHERE id=$1",[oldAdmin]);
  await assert.rejects(resetTenant({...actor,roles:['Employee']},body),/Administrator/);
  await assert.rejects(resetTenant(actor,{...body,confirmation:'yes'}));
  await assert.rejects(resetTenant(actor,{...body,password:'wrong'}),/incorrect/);
  assert.equal((await db.query('SELECT count(*)::int n FROM employees')).rows[0].n,3);
  process.env.AUTH_MODE='entra';await assert.rejects(resetTenant(actor,body),/AUTH_MODE/);process.env.AUTH_MODE='bootstrap';
  await db.query("SELECT pg_advisory_lock(hashtext(current_schema()||':entra'))");
  await assert.rejects(resetTenant(actor,body),/running/);await db.query('SELECT pg_advisory_unlock_all()');
  assert.equal((await resetTenant(actor,body)).removedUsers,2);
  assert.deepEqual((await db.query('SELECT id FROM employees')).rows,[{id:keep}]);
  for(const table of ['time_entries','timesheets','leave_requests','leave_ledger','project_assignments','employee_hierarchy','notifications','mail_outbox','sessions','login_transactions'])assert.equal((await db.query(`SELECT count(*)::int n FROM ${table}`)).rows[0].n,0,table);
  assert.equal((await db.query('SELECT count(*)::int n FROM projects')).rows[0].n,1);
  assert.equal((await db.query('SELECT enabled FROM mailbox_settings')).rows[0].enabled,false);
  assert.equal(connection(),null,'environment credentials must not reconnect old tenant');
  assert.equal((await db.query("SELECT count(*)::int n FROM audit_events WHERE action='TenantDisconnected'")).rows[0].n,1);
  storeConnection({...config,tenant:randomUUID(),ssoEnabled:false});assert.ok(connection(),'new tenant can be configured');
 }finally{
  process.chdir(root);for(const [key,value] of Object.entries(saved)){if(value===undefined)delete process.env[key];else process.env[key]=value}
  await pool.end();await db.query(`DROP SCHEMA IF EXISTS "${name}" CASCADE`);await db.end();rmSync(scratch,{recursive:true,force:true});
 }
});
