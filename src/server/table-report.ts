import {z} from 'zod';
import {withSnapshot} from './report-query.ts';
import {AppError,type Actor} from '../domain/rules.ts';
import type {TableRecord} from '../domain/report-table.ts';
import {leaveTableRecords} from './leave-reports.ts';

// Only return the HR reporting fields. Stored working dates are the source of WFH day totals.
export function tableRecords(actor:Actor,params:URLSearchParams){
 if(params.get('kind')==='leave')return leaveTableRecords(actor,params);
 return withSnapshot(actor,params,async(client,settings)=>{
  const {from,to,effortFilters}=settings;
  const people=settings.values[2],projects=settings.values[3];
  const companies=params.getAll('company').map(id=>z.uuid().parse(id));
  const kind=z.enum(['time','wfh']).parse(params.get('kind'));
  if(kind==='wfh'){
   const status=z.enum(['','Pending','Approved','Rejected','Cancelled']).parse(params.get('status')||'');
   const departments=params.getAll('department');
   const result=await client.query<TableRecord>(`
    SELECT r.id,e.id AS employee_id,e.display_name AS employee,e.email,e.employee_number,e.department,
     r.starts_on::text AS start,r.ends_on::text AS finish,r.status,
     scoped.dates,
     cardinality(r.working_dates) AS requested_days,
     (SELECT string_agg(ae.display_name,', ' ORDER BY a.position) FROM wfh_request_approvers a
       JOIN employees ae ON ae.id=a.approver_id WHERE a.request_id=r.id) AS reviewers,
     dec.display_name AS decision_by,to_char(r.decided_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI') AS decision_at
    FROM wfh_requests r JOIN employees e ON e.id=r.employee_id LEFT JOIN employees dec ON dec.id=r.decided_by
    CROSS JOIN LATERAL (SELECT ARRAY(
      SELECT d::text FROM unnest(r.working_dates) d WHERE d BETWEEN $1::date AND $2::date
      AND (($6::uuid[] IS NULL AND $7::uuid[] IS NULL) OR EXISTS (
       SELECT 1 FROM project_assignments pa JOIN projects p ON p.id=pa.project_id
       WHERE pa.employee_id=e.id AND d>=pa.starts_on AND (pa.ends_on IS NULL OR d<=pa.ends_on)
       AND ($6 IS NULL OR p.company_id=ANY($6)) AND ($7 IS NULL OR p.id=ANY($7))
      )) ORDER BY d) AS dates) scoped
    WHERE r.starts_on<=$2::date AND r.ends_on>=$1::date AND ($3::uuid[] IS NULL OR e.id=ANY($3))
     AND ($4='' OR r.status=$4) AND ($5::text[] IS NULL OR e.department=ANY($5))
     AND cardinality(scoped.dates)>0
    ORDER BY r.starts_on DESC,r.id`,[from,to,people,status,departments.length?departments:null,companies.length?companies:null,projects]);
   return result.rows;
  }
  if(companies.length&&effortFilters.workCategory==='non-project')throw new AppError('Choose project work or clear the company selection.');
  const result=await client.query<TableRecord>(`
   SELECT te.id,e.id AS employee_id,e.display_name AS employee,e.employee_number,e.department,e.email,
    c.id AS company_id,c.name AS company,p.id AS project_id,p.name AS project,p.code AS project_code,
    te.work_date::text AS date,te.minutes,te.activity,te.activity_code,te.work_location AS location,
    CASE WHEN te.assignment_id IS NULL THEN 'Non-project' ELSE 'Project' END AS category
   FROM time_entries te JOIN timesheets t ON t.id=te.timesheet_id JOIN employees e ON e.id=t.employee_id
   LEFT JOIN project_assignments a ON a.id=te.assignment_id LEFT JOIN projects p ON p.id=a.project_id
   LEFT JOIN companies c ON c.id=p.company_id
   WHERE te.work_date BETWEEN $1 AND $2 AND ($3::uuid[] IS NULL OR e.id=ANY($3))
    AND ($4::uuid[] IS NULL OR p.id=ANY($4)) AND ($5::uuid[] IS NULL OR c.id=ANY($5))
    AND ($6='all' OR ($6='project')=(te.assignment_id IS NOT NULL))
    AND ($7::text IS NULL OR te.activity_code=$7) AND ($8::text IS NULL OR te.work_location=$8)
    AND ($9::text IS NULL OR e.data_origin=$9)
   ORDER BY te.work_date DESC,e.display_name,te.id`,
   [from,to,people,projects,companies.length?companies:null,effortFilters.workCategory,effortFilters.activityCode,effortFilters.workLocation,settings.source]);
  return result.rows;
 });
}
