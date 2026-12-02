import pg from 'pg';
import {readFileSync} from 'node:fs';
// PostgreSQL DATE is a calendar date, not a local-midnight instant.
pg.types.setTypeParser(1082,value=>value);
export const schema=process.env.DATABASE_SCHEMA||'infocus_portal';
if(!/^infocus_portal(?:_test)?$/.test(schema))throw Error('Invalid portal database schema.');
const globalDb=globalThis as unknown as {infocusPool?:pg.Pool};
export const pool=globalDb.infocusPool??new pg.Pool({
 connectionString:process.env.DATABASE_URL,
 options:`-c search_path=${schema},pg_catalog`,max:10,connectionTimeoutMillis:8000,idleTimeoutMillis:30000,
 ssl:process.env.DATABASE_SSL_CA_FILE?{ca:readFileSync(process.env.DATABASE_SSL_CA_FILE,'utf8'),rejectUnauthorized:true}:undefined,
});
if(process.env.NODE_ENV!=='production')globalDb.infocusPool=pool;
export async function transaction<T>(fn:(client:pg.PoolClient)=>Promise<T>){const client=await pool.connect();try{await client.query('BEGIN');await client.query("SET LOCAL lock_timeout='5s'");const value=await fn(client);await client.query('COMMIT');return value;}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}}
export async function audit(client:pg.PoolClient,actor:string|null,action:string,type:string,id:string,details:unknown={}){await client.query('INSERT INTO audit_events(actor_id,action,entity_type,entity_id,details) VALUES($1,$2,$3,$4,$5)',[actor,action,type,id,JSON.stringify(details)]);}

