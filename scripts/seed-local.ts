import {readFile,writeFile} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import {pool,transaction} from '../src/server/db.ts';
import {hashPassword} from '../src/server/password.ts';
if(process.env.AUTH_MODE!=='local'||!['localhost','127.0.0.1'].includes(new URL(process.env.APP_URL||'http://localhost:3200').hostname))throw Error('Local fixtures are allowed only in explicit localhost authentication mode.');
const definitions=[{name:'Portal Administrator',email:'admin@infocus.local',role:'Admin',department:'Operations'},{name:'HR Manager',email:'hr@infocus.local',role:'HR',department:'People & culture'},{name:'Ramu',email:'ramu@infocus.local',role:'Employee',department:'Consulting'}];
const credentials:string[]=[];
try{
await transaction(async client=>{
 for(const user of definitions){
  const existing=await client.query('SELECT employee_id FROM local_credentials WHERE login_email=$1',[user.email]);
  if(existing.rowCount){credentials.push(user.email+' — existing account, password preserved');continue;}
  const password=randomBytes(15).toString('base64url');const hash=await hashPassword(password);
  const result=await client.query(`INSERT INTO employees(tenant_id,entra_object_id,display_name,email,auth_source,department,job_title,location,roles,access_verified_at)
  VALUES($1,$2,$3,$4,'local',$5,$6,'Singapore',$7,now()) RETURNING id`,['00000000-0000-0000-0000-000000000001',randomUUID(),user.name,user.email,user.department,user.role==='Employee'?'Consultant':user.role,[user.role]]);
  await client.query('INSERT INTO local_credentials(employee_id,login_email,password_hash) VALUES($1,$2,$3)',[result.rows[0].id,user.email,hash]);
  credentials.push(user.email+'\nPassword: '+password+'\nRole: '+user.role+'\n');
 }
});
let exists=false;try{await readFile('.local-credentials.txt');exists=true;}catch{}
if(!exists)await writeFile('.local-credentials.txt','LOCALHOST TEST ACCOUNTS ONLY\nDo not commit or deploy this file.\n\n'+credentials.join('\n')+'\n');
console.log('Local accounts ready. Credentials are in the ignored .local-credentials.txt file. No passwords were printed.');
}finally{await pool.end();}
