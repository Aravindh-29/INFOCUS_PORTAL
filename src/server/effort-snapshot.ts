import {pool} from './db.ts';
import {ownOrHR,type Actor} from '../domain/rules.ts';
export async function effortSnapshot(actor:Actor,employee=actor.id){ownOrHR(actor,employee);const [entries,leave]=await Promise.all([
 pool.query(`SELECT te.assignment_id,te.activity_code,te.work_date,te.minutes FROM time_entries te JOIN timesheets t ON t.id=te.timesheet_id WHERE t.employee_id=$1 ORDER BY te.work_date`,[employee]),
 pool.query("SELECT starts_on,ends_on,half_day FROM leave_requests WHERE employee_id=$1 AND status='Approved'",[employee])]);return {entries:entries.rows,leave:leave.rows};}
