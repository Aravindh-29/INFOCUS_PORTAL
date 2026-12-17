import {z} from 'zod';
import type {PoolClient} from 'pg';
import {pool} from './db.ts';
import {AppError,hr,type Actor} from '../domain/rules.ts';
import {withSnapshot,positiveInt,trendDates,reportBatches,type Settings} from './report-query.ts';
import {hierarchyPeople,hierarchyReady} from './hierarchy.ts';
import type {ProjectMemberHours} from '../components/portal/types.ts';

export async function projectMemberHours(actor:Actor,project:string|null,employee:string|null):Promise<ProjectMemberHours>{
 if(!hr(actor))throw new AppError('HR or Administrator access is required.',403);
 const projectId=z.uuid().parse(project),employeeId=z.uuid().parse(employee);
 const {rows:[member]}=await pool.query<{logged:string}>(`
  SELECT COALESCE(sum(te.minutes) FILTER (WHERE t.id IS NOT NULL),0)::text AS logged
  FROM project_assignments pa
  JOIN projects p ON p.id=pa.project_id AND p.deleted_on IS NULL
  LEFT JOIN time_entries te ON te.assignment_id=pa.id
  LEFT JOIN timesheets t ON t.id=te.timesheet_id AND t.employee_id=pa.employee_id
  WHERE pa.project_id=$1 AND pa.employee_id=$2
  GROUP BY pa.project_id,pa.employee_id`,[projectId,employeeId]);
 if(!member)throw new AppError('Employee assignment not found for this project.',404);
 return {loggedMinutes:Number(member.logged)};
}
export type ReportRow={id:string;employee_id:string;employee:string;email:string;project_id:string|null;project:string;client:string;work_date:string;minutes:number;activity:string;activity_code:string|null;work_category:'Project work'|'Non-project work';work_location:string;data_origin:string|null};
export type ReportGroup={id:string;name:string;hours:number;employeeCount:number;projectCount:number};
export type ReportMember={project_id:string;project:string;client:string;employee_id:string;employee:string;email:string;role:string;roles:string[];hours:number};
type Tables={entries:ReportRow;employees:ReportGroup;projects:ReportGroup;members:ReportMember};
export type ReportView=keyof Tables;
// Shared predicates keep workbook, chart and page totals consistent. The planner
// inlines these CTEs and drops the tables that a particular view does not use.
const baseSql=`WITH filters AS NOT MATERIALIZED (
 SELECT $1::date AS date_from,$2::date AS date_to,$3::uuid[] AS employees,$4::uuid[] AS projects,
        $5::uuid AS company,$6::text AS source,$7::text AS work_category,$8::text AS activity_code,$9::text AS work_location
), effort AS NOT MATERIALIZED (
 SELECT te.id,e.id AS employee_id,e.display_name AS employee,e.email,p.id AS project_id,
        COALESCE(p.id::text,'internal') AS project_key,COALESCE(p.name,'Non-project') AS project,
        COALESCE(co.name,CASE WHEN p.id IS NULL THEN 'INFOCUS' ELSE 'No client company' END) AS client,
        te.work_date,te.minutes,te.activity,te.activity_code,te.work_location,e.data_origin,
        CASE WHEN te.assignment_id IS NULL THEN 'Non-project work' ELSE 'Project work' END AS work_category
 FROM time_entries te JOIN timesheets t ON t.id=te.timesheet_id JOIN employees e ON e.id=t.employee_id
 LEFT JOIN project_assignments pa ON pa.id=te.assignment_id LEFT JOIN projects p ON p.id=pa.project_id
 LEFT JOIN companies co ON co.id=p.company_id
 CROSS JOIN filters f
 WHERE te.work_date BETWEEN f.date_from AND f.date_to AND (f.employees IS NULL OR e.id=ANY(f.employees))
 AND (f.projects IS NULL OR p.id=ANY(f.projects)) AND (f.company IS NULL OR co.id=f.company)
 AND (f.source IS NULL OR e.data_origin=f.source)
 AND (f.work_category='all' OR (f.work_category='project' AND te.assignment_id IS NOT NULL) OR (f.work_category='non-project' AND te.assignment_id IS NULL))
 AND (f.activity_code IS NULL OR te.activity_code=f.activity_code)
 AND (f.work_location IS NULL OR te.work_location=f.work_location)
), memberships AS NOT MATERIALIZED (
 SELECT DISTINCT p.id AS project_id,p.name AS project,COALESCE(c.name,'No client company') AS client,
        e.id AS employee_id,e.display_name AS employee,e.email,e.roles,array_to_string(e.roles,', ') AS role
 FROM project_assignments a JOIN projects p ON p.id=a.project_id LEFT JOIN companies c ON c.id=p.company_id
 JOIN employees e ON e.id=a.employee_id CROSS JOIN filters f
 WHERE a.starts_on<=f.date_to AND (COALESCE(LEAST(a.ends_on,a.removed_on-1,p.deleted_on-1),'infinity'::date)>=GREATEST(f.date_from,a.starts_on)
 OR EXISTS(SELECT 1 FROM time_entries te WHERE te.assignment_id=a.id AND te.work_date BETWEEN f.date_from AND f.date_to))
 AND (f.projects IS NULL OR p.id=ANY(f.projects)) AND (f.company IS NULL OR c.id=f.company)
 AND (f.employees IS NULL OR e.id=ANY(f.employees)) AND (f.source IS NULL OR e.data_origin=f.source)
 AND f.work_category<>'non-project' AND f.activity_code IS NULL
 AND (f.work_location IS NULL OR EXISTS(SELECT 1 FROM effort recorded WHERE recorded.project_id=p.id AND recorded.employee_id=e.id))
)`;
function effortValues(settings:Settings){return [...settings.values,settings.effortFilters.workCategory,settings.effortFilters.activityCode,settings.effortFilters.workLocation];}
const totals=`COALESCE(sum(minutes),0)::double precision/60 AS hours,
 count(DISTINCT employee_id)::int AS "employeeCount",count(DISTINCT project_key)::int AS "projectCount"`;
const viewSql:Record<ReportView,string>={
 entries:'SELECT * FROM effort',
 employees:`SELECT employee_id::text AS id, employee AS name, ${totals} FROM effort GROUP BY employee_id,employee`,
 projects:`SELECT project_key AS id, project AS name, ${totals} FROM effort GROUP BY project_key,project`,
 members:`SELECT m.*,COALESCE(h.hours,0) AS hours FROM memberships m
 LEFT JOIN (SELECT project_id,employee_id,sum(minutes)::double precision/60 AS hours
 FROM effort GROUP BY project_id,employee_id) h USING(project_id,employee_id)`,
};
const groupSort={name:'name',hours:'hours',employeeCount:'"employeeCount"',projectCount:'"projectCount"'};
const sortColumns:Record<ReportView,Record<string,string>>={
 entries:{date:'work_date',employee:'employee',project:'project',hours:'minutes',client:'client'},
 employees:{...groupSort,employee:'name'},projects:{...groupSort,project:'name'},
 members:{employee:'employee',project:'project',hours:'hours',client:'client'},
};
const defaultOrder:Record<ReportView,string>={entries:'work_date DESC',employees:'hours DESC',projects:'hours DESC',members:'project,employee'};
function detailQuery(view:ReportView,params:URLSearchParams){
 const sort=params.get('sort')??'';
 const column=Object.hasOwn(sortColumns[view],sort)?sortColumns[view][sort]:undefined;
 const order=column?column+(params.get('direction')==='asc'?' ASC':' DESC'):defaultOrder[view];
 const tie=view==='members'?'project_id,employee_id':'id';
 return baseSql+' '+viewSql[view]+' ORDER BY '+order+','+tie;
}

async function overview(client:PoolClient,settings:Settings,{allGroups,includeProjectTrend=false}:{allGroups:boolean;includeProjectTrend?:boolean}){
 const {from,to,source,trendUnit}=settings;
 const result=await client.query<ReportGroup&{kind:string;period:string;entries:number}>(baseSql+`,
 dated AS (SELECT effort.*, date_trunc('month',work_date)::date AS month_start,
 date_trunc('${trendUnit}',work_date)::date AS bucket FROM effort),
 metrics AS (
 SELECT CASE WHEN GROUPING(project_key)=0 AND GROUPING(bucket)=0 THEN 'project_trend'
  WHEN GROUPING(employee_id)=0 THEN 'employee' WHEN GROUPING(project_key)=0 THEN 'project'
  WHEN GROUPING(month_start)=0 THEN 'month' WHEN GROUPING(bucket)=0 THEN 'trend' ELSE 'total' END AS kind,
 COALESCE(employee_id::text,project_key) AS id,COALESCE(employee,project) AS name,
 COALESCE(month_start,bucket) AS period,${totals},count(*)::int AS entries
 FROM dated GROUP BY GROUPING SETS((),(employee_id,employee),(project_key,project),(month_start),(bucket)
  ${includeProjectTrend?', (project_key,project,bucket)':''})
 ), ranked AS (
 SELECT metrics.*,row_number() OVER(PARTITION BY kind ORDER BY hours DESC,name,id) AS recorded_rank FROM metrics)
 SELECT * FROM ranked WHERE kind NOT IN ('employee','project') OR $10::boolean OR recorded_rank<=12
 ORDER BY kind,recorded_rank`,[...effortValues(settings),allGroups]);
 const rows=result.rows,total=rows.find(row=>row.kind==='total')!;
 const top=(kind:string)=>rows.filter(row=>row.kind===kind).map(({id,name,hours,employeeCount,projectCount})=>({id,name,hours,employeeCount,projectCount}));
 const byMonth=rows.filter(row=>row.kind==='month').map(row=>({month:row.period.slice(0,7),hours:row.hours})).sort((a,b)=>a.month.localeCompare(b.month));
 const buckets=new Map(rows.filter(row=>row.kind==='trend').map(row=>[row.period,row]));
 const trend=trendDates(settings).map(date=>({date,hours:buckets.get(date)?.hours??0}));
 const projectTrend=new Map<string,{id:string;name:string;points:{date:string;hours:number}[]}>();
 for(const row of rows){
  if(row.kind!=='project_trend')continue;
  const series=projectTrend.get(row.id)??{id:row.id,name:row.name,points:[]};
  series.points.push({date:row.period,hours:row.hours});
  projectTrend.set(row.id,series);
 }
 const trendByProject=[...projectTrend.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
 const summary={hours:total.hours,
  employeeCount:total.employeeCount,projectCount:total.projectCount,entries:total.entries};
 return {from,to,source,effortFilters:settings.effortFilters,summary,byMonth,trend,trendByProject,trendUnit,byEmployee:top('employee'),byProject:top('project')};
}

export async function reports(actor:Actor,params:URLSearchParams,options:{paginated?:boolean}={}){
 const paginated=options.paginated||['view','page','pageSize'].some(key=>params.has(key));
 const requestedView=params.get('view')||'entries';
 if(!Object.hasOwn(viewSql,requestedView))throw new AppError('Invalid report view.');
 const view=requestedView as ReportView;
 const requestedPage=positiveInt(params,'page',1,Number.MAX_SAFE_INTEGER),pageSize=positiveInt(params,'pageSize',50,200);
 return withSnapshot(actor,params,async(client,settings)=>{
  const stats=await overview(client,settings,{allGroups:!paginated,includeProjectTrend:true});
  let totalRows=stats.summary.entries;
  if(view==='employees')totalRows=stats.summary.employeeCount;
  if(view==='projects')totalRows=stats.summary.projectCount;
  if(view==='members')totalRows=(await client.query(baseSql+' SELECT count(*)::int AS n FROM memberships',effortValues(settings))).rows[0].n;
  const page=Math.min(requestedPage,Math.max(1,Math.ceil(totalRows/pageSize)));
  const get=async <V extends ReportView>(table:V):Promise<Tables[V][]>=>{
   if(paginated&&view!==table)return [];
   const sql=detailQuery(table,params);
   const result=paginated?await client.query<Tables[V]>(sql+' LIMIT $10 OFFSET $11',[...effortValues(settings),pageSize,(page-1)*pageSize])
    :await client.query<Tables[V]>(sql,effortValues(settings));
   return result.rows;
  };
  const rows=await get('entries'),projectMembers=await get('members');
  const groups=view==='employees'||view==='projects'?await get(view):[];
  return {kind:'time' as const,...stats,page,pageSize,totalRows,rows,groups,projectMembers};
 });
}

type ExportSource={client:PoolClient;report:Awaited<ReturnType<typeof overview>>;batches:<V extends ReportView>(view:V)=>AsyncGenerator<Tables[V][]>};
export async function withReportExport<T>(actor:Actor,params:URLSearchParams,write:(source:ExportSource)=>Promise<T>){
 return withSnapshot(actor,params,async(client,settings)=>{
  const report=await overview(client,settings,{allGroups:false});
  const batches=<V extends ReportView>(view:V)=>reportBatches<Tables[V]>(client,detailQuery(view,params),effortValues(settings));
  return write({client,report,batches});
 });
}

export async function managementOverview(actor:Actor){if(!hr(actor))throw new AppError('HR or Administrator access is required.',403);const [counts,missing,automation]=await Promise.all([
 pool.query(`SELECT (SELECT count(*)::int FROM employees WHERE employment_status='Active') AS employees,(SELECT count(*)::int FROM companies WHERE active) AS clients,(SELECT count(*)::int FROM projects WHERE active AND deleted_on IS NULL) AS projects,(SELECT count(*)::int FROM leave_requests r JOIN employees e ON e.id=r.employee_id AND e.employment_status='Active' WHERE r.status='Pending') AS pending_leaves`),
 pool.query(`SELECT e.id,e.display_name,e.email,CASE WHEN NOT ${hierarchyReady} THEN 'Leave approval hierarchy missing' WHEN NOT EXISTS(SELECT 1 FROM project_assignments a JOIN projects p ON p.id=a.project_id WHERE a.employee_id=e.id AND a.removed_on IS NULL AND p.deleted_on IS NULL AND a.starts_on<=(now() AT TIME ZONE (SELECT timezone FROM work_policies WHERE id=1))::date AND (a.ends_on IS NULL OR a.ends_on>=(now() AT TIME ZONE (SELECT timezone FROM work_policies WHERE id=1))::date)) THEN 'No current project assignment' ELSE '' END AS finding FROM employees e LEFT JOIN employee_hierarchy h ON h.employee_id=e.id ${hierarchyPeople} WHERE e.employment_status='Active' AND (NOT ${hierarchyReady} OR NOT EXISTS(SELECT 1 FROM project_assignments a JOIN projects p ON p.id=a.project_id WHERE a.employee_id=e.id AND a.removed_on IS NULL AND p.deleted_on IS NULL AND a.starts_on<=(now() AT TIME ZONE (SELECT timezone FROM work_policies WHERE id=1))::date AND (a.ends_on IS NULL OR a.ends_on>=(now() AT TIME ZONE (SELECT timezone FROM work_policies WHERE id=1))::date))) ORDER BY e.display_name LIMIT 200`),
 pool.query('SELECT * FROM automation_runs ORDER BY id DESC LIMIT 5')]);return {counts:counts.rows[0],findings:missing.rows,automation:automation.rows};}
