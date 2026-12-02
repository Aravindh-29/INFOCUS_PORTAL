import {localToday} from '../domain/policy.ts';
import {pool} from './db.ts';
import {hr,admin,canApprove,ownOrHR,type Actor} from '../domain/rules.ts';
import {balances} from './leaves.ts';
import {hierarchyPeople,hierarchyReady} from './hierarchy.ts';
const leaveDetails=`SELECT r.*,lt.name AS leave_name,e.display_name AS employee_name,e.email AS employee_email,ap.display_name AS approver_name
 FROM leave_requests r JOIN leave_types lt ON lt.id=r.leave_type_id JOIN employees e ON e.id=r.employee_id JOIN employees ap ON ap.id=r.approver_id`;
export async function workspace(actor:Actor){
 const elevated=hr(actor);
 const [profile,people,projects,companies,assignments,hierarchy,policy,leaveTypes,leave,approvals,holidays,sync]=await Promise.all([
 pool.query('SELECT id,display_name,email,department,job_title,location,phone,emergency_contact,employee_number,joined_on,roles,auth_source,data_origin,employment_type,work_arrangement,primary_skill,additional_skills FROM employees WHERE id=$1',[actor.id]),
 elevated?pool.query('SELECT id,display_name,email,employee_number,department,job_title,location,roles,employment_status,auth_source,data_origin,phone,emergency_contact,joined_on,employment_type,work_arrangement,primary_skill,additional_skills FROM employees ORDER BY display_name '):pool.query(`SELECT id,display_name,email,department,job_title,roles FROM employees WHERE id=$1 OR id IN (SELECT manager_id FROM employee_hierarchy WHERE employee_id=$1 UNION SELECT hr_partner_id FROM employee_hierarchy WHERE employee_id=$1)`,[actor.id]),
 pool.query(`SELECT p.*,COALESCE(c.name,'No client company') AS company_name FROM projects p LEFT JOIN companies c ON c.id=p.company_id WHERE $1::boolean OR p.id IN (SELECT project_id FROM project_assignments WHERE employee_id=$2) ORDER BY p.name`,[elevated,actor.id]),
 elevated?pool.query('SELECT * FROM companies ORDER BY name'):Promise.resolve({rows:[]}),
 pool.query(`SELECT a.id,a.employee_id,a.project_id,a.starts_on,a.ends_on,a.removed_on,p.name AS project_name,p.code,COALESCE(c.name,'No client company') AS company_name,e.display_name AS employee_name,e.email AS employee_email,
 LEAST(a.removed_on,p.deleted_on) AS entry_cutoff
 FROM project_assignments a JOIN projects p ON p.id=a.project_id LEFT JOIN companies c ON c.id=p.company_id
 JOIN employees e ON e.id=a.employee_id
 WHERE $1::boolean OR a.employee_id=$2 ORDER BY a.starts_on DESC`,[elevated,actor.id]),
 pool.query(`SELECT h.employee_id,h.manager_id,h.hr_partner_id,m.display_name AS manager_name,hr.display_name AS hr_name,
  ${hierarchyReady} AS defined FROM employee_hierarchy h ${hierarchyPeople} WHERE $1::boolean OR h.employee_id=$2`,[elevated,actor.id]),
 pool.query('SELECT * FROM work_policies WHERE id=1'),pool.query('SELECT * FROM leave_types ORDER BY name'),
 pool.query(`${leaveDetails} WHERE r.employee_id=$1 ORDER BY r.created_at DESC LIMIT 200`,[actor.id]),
 canApprove(actor)?pool.query(`${leaveDetails} WHERE r.approver_id=$1 AND r.employee_id<>$1 AND r.status='Pending' ORDER BY r.created_at DESC,r.id`,[actor.id]):Promise.resolve({rows:[]}),
 pool.query('SELECT * FROM holidays ORDER BY day LIMIT 200'),
 admin(actor)?pool.query('SELECT status,processed,message,started_at,finished_at FROM sync_runs ORDER BY started_at DESC LIMIT 5'):Promise.resolve({rows:[]}),
 ]);
 const year=Number(localToday(policy.rows[0].timezone).slice(0,4));
 return {actor,profile:profile.rows[0],people:people.rows,projects:projects.rows,companies:companies.rows,assignments:assignments.rows,hierarchy:hierarchy.rows,policy:policy.rows[0],leaveTypes:leaveTypes.rows,leaveRequests:leave.rows,leaveApprovals:approvals.rows,holidays:holidays.rows,syncRuns:sync.rows,balances:await balances(actor.id,year),localAuth:process.env.AUTH_MODE==='local'};
}
export async function employeeDetails(actor:Actor,id:string){ownOrHR(actor,id);const profile=(await pool.query('SELECT id,display_name,email,department,job_title,location,phone,employee_number,joined_on,roles,employment_status FROM employees WHERE id=$1',[id])).rows[0];return {profile,balances:await balances(id,new Date().getUTCFullYear())};}



