import {z} from 'zod';
import type {PoolClient} from 'pg';
import {AppError,type Actor} from '../domain/rules.ts';
import {positiveInt,reportBatches,trendDates,withSnapshot,type Settings} from './report-query.ts';
import type {TableRecord} from '../domain/report-table.ts';

export const leaveStatuses=['Approved','Pending','Declined','Cancelled'] as const;
export type LeaveReportRow={id:string;employee_id:string;employee:string;email:string;leave_type:string;starts_on:string;ends_on:string;
 requested_days:number;days:number;status:string;approver:string;decision_source:string;reason:string;decision_comment:string};
export type LeaveReportGroup={id:string;name:string;days:number;requests:number;employee_count:number};
export type LeaveReportView='leaves'|'leaveEmployees'|'leaveTypes'|'leaveStatuses';
type Tables={leaves:LeaveReportRow;leaveEmployees:LeaveReportGroup;leaveTypes:LeaveReportGroup;leaveStatuses:LeaveReportGroup};

const baseSql=`WITH filters AS NOT MATERIALIZED (
 SELECT $1::date AS date_from,$2::date AS date_to,$3::uuid[] AS employees,$4::uuid[] AS projects,
        $5::uuid[] AS companies,$6::text AS source,$7::uuid[] AS leave_types,$8::text AS status,$9::text[] AS departments
), leave_days AS MATERIALIZED (
 SELECT r.id,r.employee_id,r.leave_type_id,r.status,visit.day,CASE WHEN r.half_day THEN 1 ELSE 2 END AS units
 FROM leave_requests r JOIN employees e ON e.id=r.employee_id CROSS JOIN filters f
 JOIN work_policies wp ON wp.id=1
 CROSS JOIN LATERAL generate_series(0,LEAST(r.ends_on,f.date_to)-GREATEST(r.starts_on,f.date_from)) AS offset_days(n)
 CROSS JOIN LATERAL (SELECT GREATEST(r.starts_on,f.date_from)+offset_days.n AS day) visit
 WHERE r.starts_on<=f.date_to AND r.ends_on>=f.date_from
 AND (f.employees IS NULL OR e.id=ANY(f.employees)) AND (f.source IS NULL OR e.data_origin=f.source)
 AND (f.leave_types IS NULL OR r.leave_type_id=ANY(f.leave_types)) AND (f.status IS NULL OR r.status=f.status)
 AND (f.departments IS NULL OR e.department=ANY(f.departments))
 AND EXTRACT(DOW FROM visit.day)::int=ANY(wp.working_days)
 AND NOT EXISTS (SELECT 1 FROM holidays WHERE day=visit.day)
 AND ((f.projects IS NULL AND f.companies IS NULL) OR EXISTS (
  SELECT 1 FROM project_assignments a JOIN projects p ON p.id=a.project_id
  WHERE a.employee_id=r.employee_id AND a.starts_on<=visit.day
  AND COALESCE(LEAST(a.ends_on,a.removed_on-1,p.deleted_on-1),'infinity'::date)>=visit.day
  AND (f.projects IS NULL OR p.id=ANY(f.projects)) AND (f.companies IS NULL OR p.company_id=ANY(f.companies))
 ))
), requests AS NOT MATERIALIZED (
 SELECT id,sum(units)::float8/2 AS days,array_agg(day::text ORDER BY day) AS dates FROM leave_days GROUP BY id
)`;

const aggregates=`sum(d.units)::float8/2 AS days,count(DISTINCT d.id)::int AS requests,count(DISTINCT d.employee_id)::int AS employee_count`;
const views:Record<LeaveReportView,string>={
 leaves:`SELECT r.id,r.employee_id,e.display_name AS employee,e.email,l.name AS leave_type,r.starts_on,r.ends_on,
  r.requested_units::float8/2 AS requested_days,d.days,r.status,
  CASE WHEN r.status='Pending' THEN concat_ws(' / ',a.display_name,CASE WHEN hp.id<>a.id THEN hp.display_name END)
  WHEN r.decision_source='Automatic' THEN 'Automatic approval policy'
  ELSE COALESCE(decider.display_name,CASE WHEN r.status='Cancelled' THEN e.display_name ELSE a.display_name END) END AS approver,
  r.decision_source,r.reason,r.decision_comment,e.employee_number,e.department,r.leave_type_id,r.half_day,d.dates
  FROM requests d JOIN leave_requests r ON r.id=d.id JOIN employees e ON e.id=r.employee_id
  JOIN leave_types l ON l.id=r.leave_type_id JOIN employees a ON a.id=r.approver_id
  LEFT JOIN employees hp ON hp.id=r.hr_approver_id LEFT JOIN employees decider ON decider.id=r.decided_by`,
 leaveEmployees:`SELECT e.id::text AS id,e.display_name AS name,${aggregates} FROM leave_days d
  JOIN employees e ON e.id=d.employee_id GROUP BY e.id,e.display_name`,
 leaveTypes:`SELECT l.id::text AS id,l.name,${aggregates} FROM leave_days d
  JOIN leave_types l ON l.id=d.leave_type_id GROUP BY l.id,l.name`,
 leaveStatuses:`SELECT d.status AS id,d.status AS name,${aggregates} FROM leave_days d GROUP BY d.status`,
};
const rowSort:Record<string,string>={date:'starts_on',employee:'employee',leaveType:'leave_type',status:'status',days:'days',approver:'approver'};
const groupSort:Record<string,string>={name:'name',days:'days',requests:'requests',employees:'employee_count'};
function details(view:LeaveReportView,params:URLSearchParams){
 const columns=view==='leaves'?rowSort:groupSort,key=params.get('sort')??'';
 const column=Object.hasOwn(columns,key)?columns[key]:view==='leaves'?'starts_on':'days';
 return `${baseSql} ${views[view]} ORDER BY ${column} ${params.get('direction')==='asc'?'ASC':'DESC'},id`;
}
function leaveFilters(params:URLSearchParams,settings:Settings){
 const companies=params.getAll('company').filter(Boolean).map(id=>z.uuid().parse(id));
 const leaveTypes=params.getAll('leaveType').filter(Boolean).map(id=>z.uuid().parse(id));
 const departments=params.getAll('department').filter(Boolean);
 const status=params.get('status');
 return [...settings.values.slice(0,4),companies.length?companies:null,settings.source,leaveTypes.length?leaveTypes:null,status?z.enum(leaveStatuses).parse(status):null,departments.length?departments:null];
}

type LeaveTableRow=LeaveReportRow & {employee_number:string|null;department:string;leave_type_id:string;half_day:boolean;dates:string[]};
export function leaveTableRecords(actor:Actor,params:URLSearchParams){
 return withSnapshot(actor,params,async(client,settings)=>{
  const {rows}=await client.query<LeaveTableRow>(details('leaves',params),leaveFilters(params,settings));
  return rows.map((row):TableRecord=>({
   id:row.id,employee_id:row.employee_id,employee:row.employee,employee_number:row.employee_number,
   department:row.department,email:row.email,leave_type:row.leave_type,leave_type_id:row.leave_type_id,
   start:row.starts_on,finish:row.ends_on,requested_days:row.requested_days,dates:row.dates,half_day:row.half_day,
   status:row.status,reviewers:row.approver,decision_source:row.decision_source,reason:row.reason,decision_comment:row.decision_comment,
  }));
 });
}

async function overview(client:PoolClient,settings:Settings,values:unknown[]){
 const {from,to,source,trendUnit}=settings;
 const {rows}=await client.query<LeaveReportGroup&{kind:string;period:string|null;approved_days:number}>(baseSql+`, dated AS (
  SELECT d.*,date_trunc('${trendUnit}',day)::date AS bucket,l.name AS type_name
  FROM leave_days d JOIN leave_types l ON l.id=d.leave_type_id
 ) SELECT CASE WHEN GROUPING(leave_type_id)=0 AND GROUPING(bucket)=0 THEN 'type_trend'
  WHEN GROUPING(leave_type_id)=0 THEN 'type' WHEN GROUPING(status)=0 THEN 'status' ELSE 'total' END AS kind,
  COALESCE(leave_type_id::text,status) AS id,COALESCE(type_name,status) AS name,bucket::text AS period,
  COALESCE(sum(units),0)::float8/2 AS days,count(DISTINCT id)::int AS requests,count(DISTINCT employee_id)::int AS employee_count,
  COALESCE(sum(units) FILTER (WHERE status='Approved'),0)::float8/2 AS approved_days
  FROM dated GROUP BY GROUPING SETS((),(leave_type_id,type_name),(status),(leave_type_id,type_name,bucket))
  ORDER BY days DESC,name,id,period`,values);
 const total=rows.find(row=>row.kind==='total')!;
 const groups=(kind:string)=>rows.filter(row=>row.kind===kind).map(({id,name,days,requests,employee_count})=>({id,name,days,requests,employee_count}));
 const byType=groups('type'),byStatus=groups('status');
 const buckets=new Map<string,{date:string;days:number}[]>();
 for(const row of rows){
  if(row.kind!=='type_trend'||!row.period)continue;
  const points=buckets.get(row.id)??[];
  points.push({date:row.period,days:row.days});
  buckets.set(row.id,points);
 }
 const trendByType=byType.map(({id,name})=>({id,name,points:buckets.get(id)??[]}));
 return {from,to,source,trendUnit,dates:trendDates(settings),trendByType,byType,byStatus,summary:{days:total.days,
  requests:total.requests,employees:total.employee_count,approvedDays:total.approved_days}};
}

export async function leaveReports(actor:Actor,params:URLSearchParams){
 const requestedView=params.get('view')||'leaves';
 if(!Object.hasOwn(views,requestedView))throw new AppError('Invalid leave report view.');
 const view=requestedView as LeaveReportView;
 const requestedPage=positiveInt(params,'page',1,Number.MAX_SAFE_INTEGER),pageSize=positiveInt(params,'pageSize',50,200);
 return withSnapshot(actor,params,async(client,settings)=>{
  const values=leaveFilters(params,settings),report=await overview(client,settings,values);
  const count={leaves:report.summary.requests,leaveEmployees:report.summary.employees,leaveTypes:report.byType.length,leaveStatuses:report.byStatus.length};
  const totalRows=count[view],page=Math.min(requestedPage,Math.max(1,Math.ceil(totalRows/pageSize)));
  const data=[...values,pageSize,(page-1)*pageSize];
  const sql=details(view,params)+' LIMIT $10 OFFSET $11';
  const leaves=view==='leaves'?(await client.query<LeaveReportRow>(sql,data)).rows:[];
  const groups=view!=='leaves'?(await client.query<LeaveReportGroup>(sql,data)).rows:[];
  return {kind:'leave' as const,...report,page,pageSize,totalRows,leaves,groups};
 });
}

type ExportSource={client:PoolClient;report:Awaited<ReturnType<typeof overview>>;batches:<V extends LeaveReportView>(view:V)=>AsyncGenerator<Tables[V][]>};
export function withLeaveReportExport<T>(actor:Actor,params:URLSearchParams,write:(source:ExportSource)=>Promise<T>){
 return withSnapshot(actor,params,async(client,settings)=>{
  const values=leaveFilters(params,settings),report=await overview(client,settings,values);
  return write({client,report,batches:<V extends LeaveReportView>(view:V)=>reportBatches<Tables[V]>(client,details(view,params),values)});
 });
}
