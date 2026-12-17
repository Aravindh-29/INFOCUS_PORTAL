import pg from 'pg';
import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {migrationChecksumsMatch} from './migration-checksums.mjs';
const schema=process.env.DATABASE_SCHEMA||'infocus_portal';
if(!/^infocus_portal(?:_test)?$/.test(schema))throw Error('Use the isolated infocus_portal or infocus_portal_test schema.');
if(!process.env.DATABASE_URL)throw Error('DATABASE_URL is required.');
const ssl=process.env.DATABASE_SSL_CA_FILE?{ca:readFileSync(process.env.DATABASE_SSL_CA_FILE,'utf8'),rejectUnauthorized:true}:undefined;
const client=new pg.Client({connectionString:process.env.DATABASE_URL,ssl,connectionTimeoutMillis:8000});
try {
 await client.connect();await client.query('SELECT pg_advisory_lock(hashtext($1))',['infocus-migrations-'+schema]);
 await client.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);await client.query(`SET search_path TO "${schema}",pg_catalog`);
 await client.query('CREATE TABLE IF NOT EXISTS _migrations(name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
 for(const file of (await readdir('database/migrations')).filter(f=>f.endsWith('.sql')).sort()) {
  const sql=await readFile('database/migrations/'+file),checksum=createHash('sha256').update(sql).digest('hex');
  const existing=await client.query('SELECT checksum FROM _migrations WHERE name=$1',[file]);
  if(!migrationChecksumsMatch(file,checksum,existing.rowCount ? existing.rows[0].checksum : checksum))throw Error('Migration checksum mismatch: '+file);
  if(existing.rowCount)continue;
  await client.query('BEGIN');try{await client.query(sql.toString('utf8'));await client.query('INSERT INTO _migrations(name,checksum) VALUES($1,$2)',[file,checksum]);await client.query('COMMIT');console.log('Applied '+file+' to '+schema);}catch(error){await client.query('ROLLBACK');throw error;}
 }
 console.log('Portal schema is current. Existing public tables were not changed.');
}finally{await client.end();}
