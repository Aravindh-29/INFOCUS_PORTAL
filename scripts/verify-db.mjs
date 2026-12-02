import pg from 'pg';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const schema=process.env.DATABASE_SCHEMA||'infocus_portal';
if(!/^infocus_portal(?:_test)?$/.test(schema))throw Error('Invalid portal schema.');
const ssl=process.env.DATABASE_SSL_CA_FILE?{ca:await readFile(process.env.DATABASE_SSL_CA_FILE,'utf8'),rejectUnauthorized:true}:undefined;
const client=new pg.Client({connectionString:process.env.DATABASE_URL,ssl});
try{await client.connect();const migrations=await client.query(`SELECT name,checksum FROM "${schema}"._migrations ORDER BY name`);for(const row of migrations.rows){const sql=await readFile('database/migrations/'+row.name);if(createHash('sha256').update(sql).digest('hex')!==row.checksum)throw Error('Migration checksum mismatch: '+row.name)}const tables=await client.query('SELECT count(*)::int AS count FROM information_schema.tables WHERE table_schema=$1',[schema]);const roles=await client.query(`SELECT roles,count(*)::int FROM "${schema}".employees WHERE auth_source='local' GROUP BY roles`);console.log(JSON.stringify({schema,migrations:migrations.rowCount,tables:tables.rows[0].count,localAccountsByRole:roles.rows},null,2));}finally{await client.end()}
