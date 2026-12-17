import type {PoolClient} from 'pg';
import {z} from 'zod';
import {AppError, requireAdmin, type Actor} from '../domain/rules.ts';
import {audit, pool, transaction} from './db.ts';

type RetentionPolicy = {retentionDays: number | null; rememberedDays: number | null; version: number};

const policyFields = 'retention_days AS "retentionDays", COALESCE(retention_days, last_retention_days) AS "rememberedDays", version';
const selectPolicy = `SELECT ${policyFields} FROM audit_retention_policy WHERE id = 1`;
const policyInput = z.object({
 retentionDays: z.number().int().min(1).max(36500).nullable(),
 version: z.number().int().positive(),
});

export async function getAuditRetention(actor: Actor): Promise<RetentionPolicy> {
 requireAdmin(actor);
 return (await pool.query<RetentionPolicy>(selectPolicy)).rows[0];
}

async function purgeExpiredBatch(client: PoolClient, retentionDays: number | null) {
 if (retentionDays === null) return 0;
 const result = await client.query(`
  WITH expired AS (
   SELECT id FROM audit_events
   WHERE created_at < statement_timestamp() - $1::integer * interval '24 hours'
   ORDER BY created_at, id LIMIT 1000 FOR UPDATE SKIP LOCKED
  )
  DELETE FROM audit_events AS event USING expired WHERE event.id = expired.id`, [retentionDays]);
 return result.rowCount ?? 0;
}

export async function saveAuditRetention(actor: Actor, input: unknown) {
 requireAdmin(actor);
 const {retentionDays, version} = policyInput.parse(input);
 return transaction(async client => {
  const previous = (await client.query<RetentionPolicy>(selectPolicy + ' FOR UPDATE')).rows[0];
  if (previous.version !== version) throw new AppError('The retention policy changed. Refresh before saving.', 409);
  if (previous.retentionDays === retentionDays) return {...previous, deleted: 0};

  const policy = (await client.query<RetentionPolicy>(`
   UPDATE audit_retention_policy
   SET retention_days = $1, last_retention_days = COALESCE($1, retention_days, last_retention_days), version = version + 1
   WHERE id = 1 RETURNING ${policyFields}`, [retentionDays])).rows[0];
  const deleted = await purgeExpiredBatch(client, retentionDays);
  await audit(client, actor.id, 'AuditRetentionChanged', 'configuration', 'audit_retention', {
   previousRetentionDays: previous.retentionDays, retentionDays, deleted,
  });
  return {...policy, deleted};
 });
}

export async function runAuditRetention() {
 return transaction(async client => {
  // A worker and a policy change must agree on which cutoff applies to this batch.
  const policy = (await client.query<RetentionPolicy>(selectPolicy + ' FOR UPDATE')).rows[0];
  return purgeExpiredBatch(client, policy.retentionDays);
 });
}
