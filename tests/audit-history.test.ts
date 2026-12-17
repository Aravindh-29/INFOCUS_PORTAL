import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {auditHistory} from '../src/server/audit-history.ts';
import {pool, schema} from '../src/server/db.ts';
import type {Actor} from '../src/domain/rules.ts';

if (schema !== 'infocus_portal_test') throw Error('Audit history tests require the isolated portal test schema.');

test('audit history filters all retained events in the configured calendar timezone', async t => {
 const id = randomUUID();
 const admin: Actor = {id, display_name: 'Audit reviewer ' + id, email: id + '@test.invalid',
  department: '', job_title: '', location: '', roles: ['Admin']};
 const params = (extra: Record<string, string> = {}) => new URLSearchParams({search: id, ...extra});

 try {
  const {rows: [policy]} = await pool.query('SELECT timezone FROM work_policies WHERE id=1');
  const zone = policy.timezone;
  await pool.query('INSERT INTO employees(id,tenant_id,entra_object_id,display_name,email,roles) VALUES($1,$2,$3,$4,$5,$6)',
   [id, randomUUID(), randomUUID(), admin.display_name, admin.email, admin.roles]);
  await pool.query(`INSERT INTO audit_events(actor_id,action,entity_type,entity_id,created_at)
    SELECT $1,'BulkEntry',$2,n::text,'2025-01-01T12:00Z'::timestamptz FROM generate_series(1,520) n`,
   [id, id]);
  await pool.query(`INSERT INTO audit_events(action,entity_type,entity_id,created_at)
    SELECT label,$1,label,date_boundary::timestamp AT TIME ZONE $2 FROM (VALUES
     ('before','2026-03-07 23:59:59.999999'),('day_start','2026-03-08 00:00:00'),
     ('day_end','2026-03-08 23:59:59.999999'),('day_after','2026-03-09 00:00:00'),
     ('month_end','2026-03-31 23:59:59.999999'),('after_month','2026-04-01 00:00:00')
    ) entries(label,date_boundary)`, [id, zone]);

  await t.test('entire history is paged and equal timestamps have a stable tie-breaker', async () => {
   const first = await auditHistory(admin, params({pageSize: '50'}));
   assert.equal(first.total, 526);
   assert.equal(first.rows.length, 50);
   assert.equal(first.page, 1);
   assert.equal(first.pageSize, 50);
   assert.equal(first.timeZone, zone);
   const last = await auditHistory(admin, params({page: '99', pageSize: '50'}));
   assert.equal(last.page, 11);
   assert.equal(last.rows.length, 26);
   assert.equal(last.rows.at(-1)?.entity_id, '1');
   assert.ok(last.rows.every((row, i) => i === 0 || BigInt(row.id) < BigInt(last.rows[i - 1].id)));
  });
  await t.test('inclusive day, month, arbitrary range and open ends honor company midnight', async () => {
   const day = await auditHistory(admin, params({from: '2026-03-08', to: '2026-03-08'}));
   assert.deepEqual(day.rows.map(row => row.action), ['day_end', 'day_start']);
   assert.ok(day.rows.every(row => row.created_at.endsWith('Z')));
   const month = await auditHistory(admin, params({from: '2026-03-01', to: '2026-03-31'}));
   assert.equal(month.total, 5);
   assert.equal((await auditHistory(admin, params({from: '2026-03-08', to: '2026-03-09'}))).total, 3);
   assert.equal((await auditHistory(admin, params({to: '2026-03-07'}))).total, 521);
   assert.equal((await auditHistory(admin, params({from: '2026-03-31'}))).total, 2);
  });
  await t.test('text search includes actor and record ID and treats wildcards literally', async () => {
   assert.equal((await auditHistory(admin, params({search: admin.display_name.toUpperCase()}))).total, 520);
   assert.equal((await auditHistory(admin, params({search: id + ' day_end'}))).total, 1);
   assert.equal((await auditHistory(admin, params({search: id + ' day%'}))).total, 0);
   const empty = await auditHistory(admin, params({search: id + ' day_end_', page: '5'}));
   assert.equal(empty.page, 1);
   assert.deepEqual(empty.rows, []);
  });
  await t.test('only admins can read and malformed date ranges or pages are rejected', async () => {
   await assert.rejects(auditHistory({...admin, roles: ['HR']}, params()), {status: 403});
   for (const query of [{from:'2026-02-30'}, {from:'0000-01-01'}, {from:'2026-03-10',to:'2026-03-09'},
     {page:'0'}, {pageSize:'201'}, {search:'x'.repeat(201)}]) {
    await assert.rejects(auditHistory(admin, new URLSearchParams(Object.entries(query))), {status: 400});
   }
  });
 } finally {
  try {
   await pool.query('DELETE FROM audit_events WHERE entity_type=$1', [id]);
   await pool.query('DELETE FROM employees WHERE id=$1', [id]);
  } finally {await pool.end();}
 }
});
