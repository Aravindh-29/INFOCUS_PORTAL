import {randomUUID} from 'node:crypto';
import {pool,transaction,audit} from '../src/server/db.ts';
import {hashPassword} from '../src/server/password.ts';
import {setupAdminEmail} from '../src/server/login-policy.ts';
import {bootstrapPassword} from '../src/server/bootstrap-password.ts';

// Explicit deployment step; never seed credentials during a page request.
try {
 await transaction(async client=>{
  await client.query("SELECT pg_advisory_xact_lock(hashtext('infocus-bootstrap-admin'))");
  const existing=await client.query('SELECT id,auth_source,roles FROM employees WHERE lower(email)=$1',[setupAdminEmail]);
  if(existing.rowCount){
   const account=existing.rows[0];
   const credential=await client.query('SELECT 1 FROM local_credentials WHERE employee_id=$1 AND login_email=$2',[account.id,setupAdminEmail]);
   if(existing.rowCount!==1||account.auth_source!=='local'||!account.roles.includes('Admin')||!credential.rowCount)throw Error('The setup email is already in use by a different account. No changes made.');
   console.log('Setup Admin already exists. Password, status and roles were preserved.');return;
  }
  const {password,mustChange}=bootstrapPassword(process.env.BOOTSTRAP_ADMIN_PASSWORD);
  const id=randomUUID();
  await client.query(`INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles,employment_status,access_verified_at)
   VALUES($1,$2,$3,'Admin',$4,'local',ARRAY['Admin'],'Active',now())`,[id,'00000000-0000-0000-0000-000000000001',randomUUID(),setupAdminEmail]);
  await client.query('INSERT INTO local_credentials(employee_id,login_email,password_hash,must_change_password) VALUES($1,$2,$3,$4)',[id,setupAdminEmail,await hashPassword(password),mustChange]);
  await audit(client,id,'SetupAdminCreated','employee',id,{method:'deployment'});
  console.log('Created setup Admin. Username: '+(process.env.BOOTSTRAP_ADMIN_USERNAME||'admin')+'. Password stored as a salted hash.');
  if(mustChange)console.log('The initial default password must be changed in the portal before accessing application data.');
 });
} finally {await pool.end();}
