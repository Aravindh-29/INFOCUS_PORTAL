import {localToday} from '../domain/policy.ts';
import {z} from 'zod';
import {pool,transaction} from './db.ts';
import {AppError,hr,admin,canApprove,ownOrHR,type Actor} from '../domain/rules.ts';
import {balances,leaveDetailsSql as leaveDetails,leaveReviewerSql} from './leaves.ts';
import {hierarchyPeople,hierarchyReady} from './hierarchy.ts';
import type {Balance,Leave,Person} from '../components/portal/types.ts';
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
  CASE WHEN $3::boolean OR h.employee_id=$2 THEN ARRAY(SELECT contact.email FROM employee_client_contacts contact WHERE contact.employee_id=h.employee_id ORDER BY contact.email) ELSE ARRAY[]::text[] END AS client_emails,
  ${hierarchyReady} AS defined FROM employee_hierarchy h ${hierarchyPeople} WHERE $1::boolean OR h.employee_id=$2`,[elevated,actor.id,admin(actor)]),
 pool.query('SELECT * FROM work_policies WHERE id=1'),pool.query('SELECT * FROM leave_types ORDER BY name'),
 pool.query(`${leaveDetails} WHERE r.employee_id=$1 ORDER BY r.created_at DESC LIMIT 200`,[actor.id]),
 canApprove(actor)?pool.query(`${leaveDetails} WHERE ${leaveReviewerSql('$1')} AND r.status='Pending' ORDER BY r.created_at DESC,r.id`,[actor.id]):Promise.resolve({rows:[]}),
 pool.query('SELECT day::text,name FROM holidays ORDER BY day'),
 admin(actor)?pool.query('SELECT status,processed,message,started_at,finished_at FROM sync_runs ORDER BY started_at DESC LIMIT 5'):Promise.resolve({rows:[]}),
 ]);
 const year=Number(localToday(policy.rows[0].timezone).slice(0,4));
 return {actor,profile:profile.rows[0],people:people.rows,projects:projects.rows,companies:companies.rows,assignments:assignments.rows,hierarchy:hierarchy.rows,policy:policy.rows[0],leaveTypes:leaveTypes.rows,leaveRequests:leave.rows,leaveApprovals:approvals.rows,holidays:holidays.rows,syncRuns:sync.rows,balances:await balances(actor.id,year),localAuth:process.env.AUTH_MODE==='local'};
}
export async function employeeDetails(actor:Actor,id:string,options:{year?:number;page?:number}={}){
 z.uuid().parse(id);
 ownOrHR(actor,id);
 if(options.year!==undefined&&(!Number.isSafeInteger(options.year)||options.year<1900||options.year>9999))throw new AppError('Choose a valid leave year.');
 const requestedPage=options.page??1,pageSize=25;
 if(!Number.isSafeInteger(requestedPage)||requestedPage<1||requestedPage>1000000)throw new AppError('Choose a valid request page.');
 return transaction(async client=>{
  await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
  const profile=(await client.query<Person>('SELECT id,display_name,email,department,job_title,location,phone,employee_number,joined_on,roles,employment_status FROM employees WHERE id=$1',[id])).rows[0];
  if(!profile)throw new AppError('Employee not found.',404);
  const {rows:[policy]}=await client.query('SELECT timezone FROM work_policies WHERE id=1');
  const year=options.year??Number(localToday(policy.timezone).slice(0,4));
  const from=year+'-01-01',to=year+'-12-31';
  const totalRequests=(await client.query<{total:number}>('SELECT count(*)::int AS total FROM leave_requests WHERE employee_id=$1 AND starts_on<=$3::date AND ends_on>=$2::date',[id,from,to])).rows[0].total;
  const page=Math.min(requestedPage,Math.max(1,Math.ceil(totalRequests/pageSize)));
  const requests=(await client.query<Leave>(`${leaveDetails} WHERE r.employee_id=$1 AND r.starts_on<=$3::date AND r.ends_on>=$2::date ORDER BY r.starts_on DESC,r.created_at DESC,r.id LIMIT $4 OFFSET $5`,[id,from,to,pageSize,(page-1)*pageSize])).rows;
  const leaveBalances:Balance[]=await balances(id,year,client);
  // Retired types with activity in this year still belong in the employee's history.
  const retired=(await client.query<{id:string}>(`SELECT lt.id FROM leave_types lt WHERE NOT lt.active AND (
   EXISTS(SELECT 1 FROM leave_requests r WHERE r.leave_type_id=lt.id AND r.employee_id=$1 AND r.starts_on<=$3::date AND r.ends_on>=$2::date)
   OR EXISTS(SELECT 1 FROM leave_ledger l WHERE l.leave_type_id=lt.id AND l.employee_id=$1 AND l.year=$4))`,[id,from,to,year])).rows;
  for(const type of retired){const balance=(await balances(id,year,client,type.id)).find((item:Balance)=>item.id===type.id);if(balance)leaveBalances.push(balance);}
  leaveBalances.sort((left,right)=>left.name.localeCompare(right.name));
  return {profile,year,balances:leaveBalances,requests,totalRequests,page,pageSize};
 });
}



