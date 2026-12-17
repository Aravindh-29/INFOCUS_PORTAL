import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readdir, readFile} from 'node:fs/promises';
import test from 'node:test';
import pg from 'pg';
import {pool} from '../src/server/db.ts';
import {getAuditRetention, runAuditRetention, saveAuditRetention} from '../src/server/audit-retention.ts';
import type {Actor} from '../src/domain/rules.ts';

test('audit retention upgrades existing records and prunes by the active policy', async t => {
 const schema = 'audit_retention_test_' + randomUUID().replaceAll('-', '');
 const db = new pg.Client({connectionString: process.env.DATABASE_URL});
 await db.connect();
 try {
  await db.query(`CREATE SCHEMA "${schema}"`);
  await db.query(`SET search_path TO "${schema}",pg_catalog`);
  pool.options.options = `-c search_path=${schema},pg_catalog`;
  const migrations = (await readdir('database/migrations')).filter(f => f.endsWith('.sql')).sort();
  for (const file of migrations) {
   const sql = await readFile('database/migrations/' + file, 'utf8');
   if (file === '023_audit_retention.sql') {
    await db.query(`INSERT INTO audit_events(action,entity_type,entity_id,created_at)
     VALUES ('Legacy','workflow','existing',now() - interval '5 years')`);
   }
   if (file === '024_audit_retention_switch.sql') {
    await t.test('upgrading an active policy preserves its period and version', async () => {
     await db.query('BEGIN');
     try {
      await db.query('UPDATE audit_retention_policy SET retention_days=45, version=8 WHERE id=1');
      await db.query(sql);
      const upgraded = await db.query('SELECT retention_days, version FROM audit_retention_policy WHERE id=1');
      assert.deepEqual(upgraded.rows[0], {retention_days:45, version:8});
     } finally {await db.query('ROLLBACK');}
    });
   }
   await db.query(sql);
  }
  const employee = await db.query(`INSERT INTO employees(tenant_id,entra_object_id,display_name,email,roles)
   VALUES(gen_random_uuid(),gen_random_uuid(),'Admin','admin@example.invalid',ARRAY['Admin']) RETURNING id`);
  const admin: Actor = {id: employee.rows[0].id, display_name:'Admin', email:'admin@example.invalid',
   department:'', job_title:'', location:'', roles:['Admin']};

  await t.test('upgrades retain all history until an Admin enables cleanup', async () => {
   assert.deepEqual(await getAuditRetention(admin), {retentionDays:null, rememberedDays:null, version:1});
   assert.equal(await runAuditRetention(), 0);
   assert.equal((await db.query("SELECT id FROM audit_events WHERE action='Legacy'")).rowCount, 1);
   const hr: Actor = {...admin, roles:['HR']};
   await assert.rejects(getAuditRetention(hr), {status:403});
   await assert.rejects(saveAuditRetention(hr, {version:1, retentionDays:1}), {status:403});
   for (const days of [0,-1,1.5,36501,'30']) {
    await assert.rejects(saveAuditRetention(admin, {version:1, retentionDays:days}), {name:'ZodError'});
   }
  });

  await t.test('save and scheduled runs prune bounded batches and preserve in-window events', async () => {
   await db.query(`INSERT INTO audit_events(action,entity_type,entity_id,created_at)
    SELECT 'Expired','fixture',n::text,now() - interval '30 days 1 hour' FROM generate_series(1,1005) n`);
   await db.query(`INSERT INTO audit_events(action,entity_type,entity_id,created_at)
    VALUES ('Current','fixture','keep',now() - interval '29 days 23 hours')`);
   assert.deepEqual(await saveAuditRetention(admin, {retentionDays:30,version:1}),
    {retentionDays:30,rememberedDays:30,version:2,deleted:1000});
   await assert.rejects(saveAuditRetention(admin, {retentionDays:1,version:1}), {status:409});
   assert.equal(await runAuditRetention(), 6);
   assert.equal(await runAuditRetention(), 0);
   const actions = await db.query('SELECT action,actor_id,details FROM audit_events ORDER BY id');
   assert.deepEqual(actions.rows.map(row => row.action), ['Current','AuditRetentionChanged']);
   assert.equal(actions.rows[1].actor_id, admin.id);
   assert.deepEqual(actions.rows[1].details, {previousRetentionDays:null,retentionDays:30,deleted:1000});
   assert.equal((await db.query('SELECT id FROM employees WHERE id=$1', [admin.id])).rowCount, 1);
  });

  await t.test('concurrent policy saves accept one version', async () => {
   const results = await Promise.allSettled([10,20].map(retentionDays =>
    saveAuditRetention(admin, {retentionDays,version:2})));
   assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
   const failed = results.find(r => r.status === 'rejected');
   assert.equal(failed?.reason.status, 409);
  });

  await t.test('switching off remembers the saved period and switching on resumes cleanup', async () => {
   const active = await getAuditRetention(admin);
   const days = active.retentionDays;
   assert.ok(days === 10 || days === 20);
   const paused = {retentionDays:null, rememberedDays:days, version:active.version + 1};
   assert.deepEqual(await saveAuditRetention(admin, {retentionDays:null,version:active.version}), {...paused,deleted:0});
   assert.deepEqual(await getAuditRetention(admin), paused);
   assert.deepEqual(await saveAuditRetention(admin, {retentionDays:null,version:paused.version}), {...paused,deleted:0});
   await db.query(`INSERT INTO audit_events(action,entity_type,entity_id,created_at)
    VALUES ('LateImport','workflow','preserve',now() - interval '5 years')`);
   assert.equal(await runAuditRetention(), 0);
   assert.equal((await db.query("SELECT id FROM audit_events WHERE action='LateImport'")).rowCount, 1);
   const resumed = {retentionDays:days, rememberedDays:days, version:paused.version + 1};
   assert.deepEqual(await saveAuditRetention(admin, {retentionDays:paused.rememberedDays,version:paused.version}), {...resumed,deleted:1});
   assert.deepEqual(await getAuditRetention(admin), resumed);
   await db.query(`INSERT INTO audit_events(action,entity_type,entity_id,created_at)
    VALUES ('LateImport','workflow','after-resume',now() - interval '5 years')`);
   assert.equal(await runAuditRetention(), 1);
   assert.equal((await db.query("SELECT id FROM audit_events WHERE action='LateImport'")).rowCount, 0);
  });
 } finally {
  await pool.end();
  await db.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await db.end();
 }
});
