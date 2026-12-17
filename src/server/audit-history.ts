import {AppError, requireAdmin, validDate, type Actor} from '../domain/rules.ts';
import {transaction} from './db.ts';
import {positiveInt} from './report-query.ts';

function optionalDate(value: string | null) {
 if (!value) return null;
 if (value.startsWith('0000')) throw new AppError('Enter a valid calendar year.');
 return validDate(value);
}

type AuditRecord = {
 id: string;
 actor_name: string | null;
 action: string;
 entity_type: string;
 entity_id: string;
 created_at: Date;
};

export async function auditHistory(actor: Actor, params: URLSearchParams) {
 requireAdmin(actor);
 const from = optionalDate(params.get('from'));
 const to = optionalDate(params.get('to'));
 if (from && to && from > to) throw new AppError('The end date must be on or after the start date.');
 const search = params.get('search')?.trim() || null;
 if (search && search.length > 200) throw new AppError('Keep the search to 200 characters or fewer.');
 const requestedPage = positiveInt(params, 'page', 1, Number.MAX_SAFE_INTEGER);
 const pageSize = positiveInt(params, 'pageSize', 50, 200);

 return transaction(async client => {
  // Count and page must see the same events, even when the cleanup worker runs.
  await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
  const policy = await client.query<{timezone: string}>('SELECT timezone FROM work_policies WHERE id=1');
  const timeZone = policy.rows[0]?.timezone ?? 'UTC';
  const values = [from, to, timeZone, search];
  const matching = `FROM audit_events a LEFT JOIN employees e ON e.id = a.actor_id
   WHERE ($1::date IS NULL OR a.created_at >= ($1::date::timestamp AT TIME ZONE $3::text))
    AND ($2::date IS NULL OR a.created_at < (($2::date + 1)::timestamp AT TIME ZONE $3::text))
    AND ($4::text IS NULL OR strpos(lower(concat_ws(' ', coalesce(e.display_name, 'System automation'),
      a.action, a.entity_type, a.entity_id)), lower($4::text)) > 0)`;
  const count = await client.query<{total: string}>(`SELECT count(*) AS total ${matching}`, values);
  const total = Number(count.rows[0].total);
  const page = Math.min(requestedPage, Math.max(1, Math.ceil(total / pageSize)));
  const result = await client.query<AuditRecord>(`SELECT a.id, e.display_name AS actor_name, a.action,
    a.entity_type, a.entity_id, a.created_at ${matching}
    ORDER BY a.created_at DESC, a.id DESC LIMIT $5 OFFSET $6`,
   [...values, pageSize, (page - 1) * pageSize]);
  const rows = result.rows.map(record => ({...record, created_at: record.created_at.toISOString()}));
  return {rows, total, page, pageSize, timeZone};
 });
}
