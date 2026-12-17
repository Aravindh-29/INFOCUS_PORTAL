import pg from 'pg';
import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {migrationChecksumsMatch} from './migration-checksums.mjs';
const schema=process.env.DATABASE_SCHEMA||'infocus_portal';
if(!/^infocus_portal(?:_test)?$/.test(schema))throw Error('Invalid portal schema.');
const ssl=process.env.DATABASE_SSL_CA_FILE?{ca:await readFile(process.env.DATABASE_SSL_CA_FILE,'utf8'),rejectUnauthorized:true}:undefined;
const client=new pg.Client({connectionString:process.env.DATABASE_URL,ssl});
try {
 await client.connect();
 const migrations=await client.query(`SELECT name,checksum FROM "${schema}"._migrations ORDER BY name`);
 const applied=new Map(migrations.rows.map(row=>[row.name,row.checksum]));
 const files=(await readdir('database/migrations')).filter(name=>name.endsWith('.sql')).sort();
 for(const name of files){
  if(!applied.has(name))throw Error('Pending migration: '+name);
  const sql=await readFile('database/migrations/'+name);
  const checksum=createHash('sha256').update(sql).digest('hex');
  if(!migrationChecksumsMatch(name,checksum,applied.get(name)))throw Error('Migration checksum mismatch: '+name);
  applied.delete(name);
 }
 if(applied.size)throw Error('Database contains migrations from a different release: '+[...applied.keys()].join(', '));
 const tables=await client.query('SELECT count(*)::int AS count FROM information_schema.tables WHERE table_schema=$1',[schema]);
 const roles=await client.query(`SELECT roles,count(*)::int FROM "${schema}".employees WHERE auth_source='local' GROUP BY roles`);
 console.log(JSON.stringify({schema,migrations:files.length,tables:tables.rows[0].count,localAccountsByRole:roles.rows},null,2));
} finally {await client.end()}
