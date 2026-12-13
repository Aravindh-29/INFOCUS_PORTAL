import {test} from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';

const base=process.env.HTTP_TEST_URL||'http://localhost:3200';
if(!['localhost','127.0.0.1'].includes(new URL(base).hostname))throw Error('Smoke tests require localhost.');
const routes=['/api/workspace','/api/notifications','/api/configuration','/api/azure','/api/mailbox','/api/overview','/api/efforts','/api/reports','/api/reports/export','/api/timesheets?week=2026-11-30'];

test('protected HTTP routes reject anonymous access',async()=>{
 for(const route of routes)assert.equal((await fetch(base+route)).status,401,route);
});

test('administrator routes, Excel exports, CSRF protection and logout',async()=>{
 assert.ok(process.env.HTTP_TEST_PASSWORD,'Set HTTP_TEST_PASSWORD to a local administrator password.');
 const login=await fetch(base+'/api/auth/local',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({email:process.env.HTTP_TEST_USERNAME||'admin',password:process.env.HTTP_TEST_PASSWORD})});
 assert.equal(login.status,200);
 const setCookie=login.headers.get('set-cookie');
 assert.match(setCookie,/HttpOnly/i);assert.match(setCookie,/SameSite=lax/i);
 const cookie=setCookie.split(';')[0];
 const headers={Cookie:cookie};
 try{
  for(const route of routes){
   const response=await fetch(base+route,{headers});assert.equal(response.status,200,route);
   if(!route.includes('/export')){const data=await response.text();assert.equal(data.includes('password_hash'),false,route);}
  }
  for(const kind of ['time','leave']){
   const response=await fetch(base+'/api/reports/export?scope=all&kind='+kind,{headers});
   assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/spreadsheetml/);
   const book=new ExcelJS.Workbook();await book.xlsx.load(Buffer.from(await response.arrayBuffer()));
   assert.ok(book.getWorksheet(kind==='time'?'Effort entries':'Leave requests'));
   assert.equal(JSON.stringify(book.model).includes('password_hash'),false);
  }
  for(const route of ['/api/admin','/api/configuration','/api/azure','/api/mailbox','/api/leaves','/api/timesheets']){
   const response=await fetch(base+route,{method:'POST',headers:{...headers,Origin:'https://untrusted.invalid','Content-Type':'application/json'},body:'{}'});
   assert.equal(response.status,403,route);
  }
 }finally{
  const logout=await fetch(base+'/api/auth/logout',{method:'POST',headers:{...headers,Origin:base,'Content-Type':'application/json'},body:'{}'});assert.equal(logout.status,200);
 }
 assert.equal((await fetch(base+'/api/workspace',{headers})).status,401);
});
