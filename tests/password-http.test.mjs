import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import ExcelJS from 'exceljs';
import {pool,schema} from '../src/server/db.ts';
import {hashPassword} from '../src/server/password.ts';

// Run against a separate server started with .env.test.local, AUTH_MODE=local,
// APP_URL=http://localhost:3217 and Microsoft SSO disabled. Never run against
// a server using the real application schema.
const base=process.env.HTTP_TEST_URL||'http://localhost:3217';
if(schema!=='infocus_portal_test'||!['localhost','127.0.0.1'].includes(new URL(base).hostname))throw Error('Password HTTP checks require the local test server and isolated test schema.');
const routes=['/api/workspace','/api/notifications','/api/configuration','/api/audit-history','/api/audit-history/retention','/api/azure','/api/mailbox','/api/overview','/api/efforts','/api/reports','/api/reports/export','/api/timesheets?week=2026-11-30'];

test('default-password login is restricted until password changes, then routes and workbook exports work',async()=>{
 const id=randomUUID(),email=id+'@test.invalid',nextPassword='HTTP-test-'+randomUUID();
 const post=(path,body,cookie,origin=base)=>fetch(base+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body),redirect:'manual'});
 const login=password=>post('/api/auth/local',{email,password});
 const cookie=response=>response.headers.get('set-cookie')?.split(';')[0];
 try{
  await pool.query("INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,auth_source,roles,employment_status) VALUES($1,$2,$3,'Password HTTP check',$4,'local',ARRAY['Admin'],'Active')",[id,randomUUID(),randomUUID(),email]);
  await pool.query('INSERT INTO local_credentials(employee_id,login_email,password_hash,must_change_password) VALUES($1,$2,$3,true)',[id,email,await hashPassword('Admin@123')]);
  for(const path of routes)assert.equal((await fetch(base+path)).status,401,path+' anonymous');
  const initial=await login('Admin@123');assert.equal(initial.status,200);
  const restrictedCookie=cookie(initial);assert.ok(restrictedCookie);
  const restrictedHeaders={Cookie:restrictedCookie};
  const home=await fetch(base+'/',{headers:restrictedHeaders,redirect:'manual'});
  assert.equal(home.status,307);assert.equal(home.headers.get('location'),'/change-password');
  assert.equal((await fetch(base+'/change-password',{headers:restrictedHeaders})).status,200);
  for(const path of routes)assert.equal((await fetch(base+path,{headers:restrictedHeaders})).status,403,path+' default password');
  assert.equal((await post('/api/azure',{action:'tenantPreview'},restrictedCookie)).status,403);
  const input={currentPassword:'Admin@123',newPassword:nextPassword,confirmPassword:nextPassword};
  assert.equal((await post('/api/auth/password',input,restrictedCookie,'https://untrusted.invalid')).status,403);
  assert.equal((await post('/api/auth/password',{...input,currentPassword:'wrong'},restrictedCookie)).status,400);
  assert.equal((await post('/api/auth/password',input,restrictedCookie)).status,200);
  assert.equal((await fetch(base+'/api/workspace',{headers:restrictedHeaders})).status,401);
  assert.equal((await login('Admin@123')).status,401);
  const signedIn=await login(nextPassword);assert.equal(signedIn.status,200);
  const activeCookie=cookie(signedIn),headers={Cookie:activeCookie};
  assert.match(signedIn.headers.get('set-cookie'),/HttpOnly/i);
  assert.match(signedIn.headers.get('set-cookie'),/SameSite=lax/i);
  for(const path of routes){
   const response=await fetch(base+path,{headers});assert.equal(response.status,200,path);
   if(!path.includes('/export'))assert.equal((await response.text()).includes('password_hash'),false,path);
  }
  for(const kind of ['time','leave']){
   const response=await fetch(base+'/api/reports/export?scope=all&kind='+kind,{headers});
   assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/spreadsheetml/);
   const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()));
   assert.ok(workbook.getWorksheet(kind==='time'?'Effort entries':'Leave requests'));
  }
  for(const path of ['/api/admin','/api/configuration','/api/audit-history/retention','/api/azure','/api/mailbox','/api/leaves','/api/timesheets'])assert.equal((await post(path,{},activeCookie,'https://untrusted.invalid')).status,403,path+' CSRF');
  assert.equal((await post('/api/auth/logout',{},activeCookie)).status,200);
  assert.equal((await fetch(base+'/api/workspace',{headers})).status,401);
 }finally{
  await pool.query('DELETE FROM audit_events WHERE actor_id=$1',[id]);
  await pool.query('DELETE FROM sessions WHERE employee_id=$1',[id]);
  await pool.query('DELETE FROM local_credentials WHERE employee_id=$1',[id]);
  await pool.query('DELETE FROM employees WHERE id=$1',[id]);
  const keys=[email,'password-change:'+id].map(value=>createHash('sha256').update(value).digest('hex'));
  await pool.query('DELETE FROM login_attempts WHERE identifier=ANY($1::text[])',[keys]);
  await pool.end();
 }
});
