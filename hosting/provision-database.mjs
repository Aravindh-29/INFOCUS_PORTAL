import {readFileSync,writeFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
const file='.env.local', original=readFileSync(file,'utf8'), env=parseEnv(original);
const {DB_NAME:name,DB_USER:user,DB_PASSWORD:password}=env;
if(!/^[a-z][a-z0-9_]{0,62}$/.test(name||'')||!/^[a-z][a-z0-9_]{0,62}$/.test(user||'')||['postgres','template0','template1'].includes(name)||user==='postgres')throw Error('Use dedicated lowercase DB_NAME and DB_USER values.');
if(!password||password.startsWith('REPLACE_'))throw Error('Fill DB_PASSWORD in .env.local.');
const literal=s=>"'"+s.replaceAll("'","''")+"'";
// Existing credentials are never reset. psql executes buffered SQL without printing secrets.
const sql=`SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', ${literal(user)}, ${literal(password)}) WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname=${literal(user)})
\\gexec
SELECT format('CREATE DATABASE %I OWNER %I', ${literal(name)}, ${literal(user)}) WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname=${literal(name)})
\\gexec
`;
const result=spawnSync('runuser',['-u','postgres','--','psql','-X','-v','ON_ERROR_STOP=1','-q'],{input:sql,encoding:'utf8'});
if(result.status!==0)throw Error('Database provisioning failed. Check PostgreSQL permissions. SQL containing passwords is not printed.');
const url=`postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@127.0.0.1:5432/${name}`;
const db=new pg.Client({connectionString:url,connectionTimeoutMillis:8000});
try{await db.connect();await db.query('SELECT 1');}catch{throw Error('Database login failed. If the role exists, use its existing password in DB_PASSWORD.');}finally{await db.end();}
const line='DATABASE_URL='+JSON.stringify(url);
writeFileSync(file,/^DATABASE_URL=.*$/m.test(original)?original.replace(/^DATABASE_URL=.*$/m,()=>line):original+'\n'+line+'\n',{mode:0o600});
console.log('Database ready. Full connection URL saved in .env.local (password hidden below):');
console.log(`postgresql://${user}:<your-password>@127.0.0.1:5432/${name}`);
