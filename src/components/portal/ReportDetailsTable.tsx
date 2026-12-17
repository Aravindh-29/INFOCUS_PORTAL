'use client';

import {ArrowDownUp,ArrowRight,ChevronLeft,ChevronRight,ListFilter,LoaderCircle} from 'lucide-react';
import {useState} from 'react';
import type {CSSProperties,ReactNode} from 'react';
import type {reports} from '../../server/reports';
import type {LeaveReportRow,leaveReports} from '../../server/leave-reports';
import {dateLabel} from './types';
import {Modal} from './ui';
import {markRequestOpened} from './notification-client';
import {identityColor} from './report-colors';
import {activityName} from '../../domain/effort-report-filters';
import styles from './Reports.module.css';

export type ReportData=Awaited<ReturnType<typeof reports>|ReturnType<typeof leaveReports>>;
export const reportViews={time:['entries','employees','projects','members'],leave:['leaves','leaveEmployees','leaveTypes','leaveStatuses']} as const;
const tables={entries:'Time entries',employees:'By employee',projects:'By project',members:'Project members',leaves:'Leave requests',
 leaveEmployees:'By employee',leaveTypes:'By leave type',leaveStatuses:'By status'};
export type ReportView=keyof typeof tables;
const leaveGroupSort={days:'Days in period',name:'Name',requests:'Requests',employees:'Employees'};
const sortChoices:Record<ReportView,Record<string,string>>={
 entries:{date:'Work date',hours:'Hours',employee:'Employee',project:'Project',client:'Client'},
 employees:{hours:'Recorded hours',name:'Employee',projectCount:'Project count'},
 projects:{hours:'Recorded hours',name:'Project',employeeCount:'Employee count'},
 members:{employee:'Employee',project:'Project',client:'Client',hours:'Recorded hours'},
 leaves:{date:'Start date',employee:'Employee',status:'Leave status',days:'Days in period',leaveType:'Leave type',approver:'Reviewers / decision by'},
 leaveEmployees:{days:'Days in period',name:'Employee',requests:'Requests'},
 leaveTypes:leaveGroupSort,leaveStatuses:leaveGroupSort,
};
export function tableSort(view:ReportView,key:string|null){
 return key&&Object.hasOwn(sortChoices[view],key)?key:Object.keys(sortChoices[view])[0];
}
const hours=(n:number)=>n.toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
const numericColumns=new Set(['Hours','Days in period','Requested days','Requests','Recorded hours','Projects / internal','Employees']);
function EmployeeName({name,id}:{name:string;id:string}){
 return <span className={styles.person}><span className={styles.initial} style={{'--tag-color':identityColor(id)} as CSSProperties} aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span><span>{name}</span></span>;
}
function Pill({children,color,tone,dot=false}:{children:ReactNode;color?:string;tone?:string;dot?:boolean}){
 return <span className={styles.pill} data-tone={tone} style={color?{'--tag-color':color} as CSSProperties:undefined}>
  {dot&&<i aria-hidden="true"/>}{children}
 </span>;
}
export function LeaveReportStatus({value}:{value:string}){
 const tone=({Approved:'green',Pending:'amber',Declined:'red'} as Record<string,string>)[value];
 return <span className={styles.status} data-tone={tone}>{value}</span>;
}
type LeaveDetail=Pick<LeaveReportRow,'employee'|'email'|'leave_type'|'requested_days'|'status'|'starts_on'|'ends_on'|'approver'|'decision_source'|'reason'|'decision_comment'>;
export function LeaveRequestDetails({request,close}:{request:LeaveDetail;close:()=>void}){
 return <Modal title="Leave request details" close={close}>
  <div className="review-heading"><div><h3>{request.employee}</h3><span className="review-employee-email">{request.email}</span><p>{request.leave_type} · {request.requested_days} days requested</p></div><LeaveReportStatus value={request.status}/></div>
  <p>{dateLabel(request.starts_on)}{request.starts_on!==request.ends_on&&' – '+dateLabel(request.ends_on)}</p>
  <p>{request.status==='Pending'?'Assigned reviewers':'Decision by'} <strong>{request.approver}</strong> · {request.decision_source}</p>
  <h3>Reason</h3><p className="preserve-lines">{request.reason}</p>
  {request.decision_comment&&<><h3>Decision notes</h3><p className="preserve-lines">{request.decision_comment}</p></>}
 </Modal>;
}
type TableProps={
 report:ReportData|null;kind:ReportData['kind'];busy:boolean;view:ReportView;sort:string;direction:string;pageSize:number;onView:(view:ReportView)=>void;
 projectColors:Map<string,string>;
 onSort:(sort:string,direction:string)=>void;onPage:(page:number)=>void;onSize:(size:number)=>void;
 onDrill:(selection:{employee?:string;project?:string;leaveType?:string;status?:string;workCategory?:string})=>void;
};

export default function ReportDetailsTable({report,kind,projectColors,busy,view,sort,direction,pageSize,onView,onSort,onPage,onSize,onDrill}:TableProps){
 const [request,setRequest]=useState<LeaveReportRow|null>(null);
 const page=report?.page??1,count=report?.totalRows??0,totalPages=Math.max(1,Math.ceil(count/pageSize));
 const time=report?.kind==='time'?report:null,leave=report?.kind==='leave'?report:null;
 const projectColor=(id:string|null)=>projectColors.get(id??'internal')??identityColor(id??'internal');
 const columns=view==='entries'?['Work date','Employee','Project / category','Activity','Hours']:
  view==='leaves'?['Employee','Leave type','Dates','Days in period','Requested days','Status','Reviewers / decision by','Action']:
  view==='leaveEmployees'?['Employee','Days in period','Requests']:
  view==='leaveTypes'||view==='leaveStatuses'?[view==='leaveTypes'?'Leave type':'Status','Days in period','Requests','Employees']:
  view==='members'?['Employee','Project / client','Role','Recorded hours']:
  [view==='employees'?'Employee':'Project','Recorded hours',view==='employees'?'Projects / internal':'Employees'];
 return <section className={styles.tableCard} aria-label="Report details">
  <header className={styles.cardTitle}><h2>Report details</h2>{report&&<span className={styles.resultCount}>{count.toLocaleString()} {count===1?'result':'results'}</span>}</header>
  <div className={styles.tableTabs} aria-label="Report breakdown">{reportViews[kind].map(id=><button key={id} type="button" aria-pressed={view===id} onClick={()=>onView(id)}>{tables[id]}</button>)}</div>
  <div className={styles.tableTools}><h3>{tables[view]}</h3>
   <div><label><ArrowDownUp size={15} aria-hidden="true"/>Sort by <select aria-label="Sort report table by" value={sort} onChange={e=>onSort(e.target.value,direction)}>{Object.entries(sortChoices[view]).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
   <select aria-label="Sort order" value={direction} onChange={e=>onSort(sort,e.target.value)}><option value="desc">Descending</option><option value="asc">Ascending</option></select></div>
  </div>
  {kind==='leave'&&<p className={styles.tableNote}>Days in period follow the current work calendar. Project and client filters count only days covered by a matching assignment.</p>}
  {busy&&<div className={styles.tableLoading} role="status"><LoaderCircle size={15}/>Updating table…</div>}
  <div className={styles.scroll} aria-busy={busy} tabIndex={0} role="region" aria-label={tables[view]+' table'}>
   <table aria-label={tables[view]}>
    <thead><tr>{columns.map(label=><th scope="col" key={label} className={['Employee','Project','Project / category','Project / client'].includes(label)?styles.identityCell:numericColumns.has(label)?styles.number:undefined}>{label}</th>)}</tr></thead>
    <tbody>
    {view==='entries'&&time?.rows.map(r=><tr key={r.id}>
     <td className={styles.date}>{dateLabel(r.work_date)}</td>
     <td className={styles.identityCell}><EmployeeName name={r.employee} id={r.employee_id}/></td>
     <td className={styles.identityCell}><Pill color={projectColor(r.project_id)} dot>{r.project_id?r.project:activityName(r.activity_code)}</Pill><small>{r.project_id?r.client:'Non-project work'}</small></td>
     <td><div className={styles.activity}>{r.activity}<Pill tone={r.work_location==='Home'?'teal':r.work_location==='Client office'?'amber':'blue'}>{r.work_location}</Pill></div></td>
     <td className={styles.number}><Pill tone="teal">{hours(r.minutes/60)}</Pill></td>
    </tr>)}
    {view==='leaves'&&leave?.leaves.map(r=><tr key={r.id}>
     <td className={styles.identityCell}><EmployeeName name={r.employee} id={r.employee_id}/></td>
     <td><Pill tone="violet">{r.leave_type}</Pill></td>
     <td className={styles.date}>{dateLabel(r.starts_on)}{r.starts_on!==r.ends_on&&<small>to {dateLabel(r.ends_on)}</small>}</td>
     <td className={styles.number}><Pill tone="blue">{r.days}</Pill></td>
     <td className={styles.number}>{r.requested_days}</td>
     <td><LeaveReportStatus value={r.status}/></td>
     <td>{r.approver}<small>{r.decision_source}</small></td>
     <td><button type="button" className="request-action" onClick={()=>{setRequest(r);void markRequestOpened('leave',r.id)}}>View request</button></td>
    </tr>)}
    {(view==='leaveEmployees'||view==='leaveTypes'||view==='leaveStatuses')&&leave?.groups.map(r=><tr key={r.id}>
     <td className={view==='leaveEmployees'?styles.identityCell:undefined}><button type="button" className={styles.drill} onClick={()=>onDrill(view==='leaveEmployees'?{employee:r.id}:view==='leaveTypes'?{leaveType:r.id}:{status:r.id})}>
      {view==='leaveEmployees'?<EmployeeName name={r.name} id={r.id}/>:view==='leaveTypes'?<Pill tone="violet">{r.name}</Pill>:<LeaveReportStatus value={r.name}/>}
      <ArrowRight size={14} aria-hidden="true"/></button></td>
     <td className={styles.number}><Pill tone="blue">{r.days}</Pill></td><td className={styles.number}>{r.requests}</td>
     {view!=='leaveEmployees'&&<td className={styles.number}>{r.employee_count}</td>}
    </tr>)}
    {view==='members'&&time?.projectMembers.map(r=><tr key={r.project_id+r.employee_id}>
     <td className={styles.identityCell}><button type="button" className={styles.drill} onClick={()=>onDrill({employee:r.employee_id,project:r.project_id})}><EmployeeName name={r.employee} id={r.employee_id}/><ArrowRight size={14} aria-hidden="true"/></button><small>{r.email}</small></td>
     <td className={styles.identityCell}><Pill color={projectColor(r.project_id)} dot>{r.project}</Pill>{r.client!==r.project&&<small>{r.client}</small>}</td>
     <td><div className={styles.roleTags}>{r.roles.map(role=><Pill key={role} tone={role==='Admin'?'violet':role==='HR'?'teal':role==='Approver'?'amber':'blue'}>{role}</Pill>)}</div></td>
     <td className={styles.number}><Pill tone="teal">{hours(r.hours)}</Pill></td>
    </tr>)}
    {(view==='employees'||view==='projects')&&time?.groups.map(r=><tr key={r.id}>
     <td className={styles.identityCell}>{r.id==='internal'?<button type="button" className={styles.drill} onClick={()=>onDrill({workCategory:'non-project'})}><Pill color={projectColor(r.id)} dot>Non-project work</Pill><ArrowRight size={14} aria-hidden="true"/></button>:
      <button type="button" className={styles.drill} onClick={()=>onDrill(view==='employees'?{employee:r.id}:{project:r.id})}>
       {view==='employees'?<EmployeeName name={r.name} id={r.id}/>:<Pill color={projectColor(r.id)} dot>{r.name}</Pill>}<ArrowRight size={14} aria-hidden="true"/>
      </button>}</td>
     <td className={styles.number}><Pill tone="teal">{hours(r.hours)}</Pill></td>
     <td className={styles.number}><Pill tone="blue">{view==='employees'?r.projectCount:r.employeeCount}</Pill></td>
    </tr>)}
   </tbody></table>
   {!busy&&report&&!count&&<div className={styles.empty}><ListFilter size={20}/><strong>No matching records</strong><span>Try a different period or selection.</span></div>}
  </div>
  <footer className={styles.paging}><label>Rows per page <select value={pageSize} onChange={e=>onSize(Number(e.target.value))}>{[25,50,100,200].map(n=><option key={n}>{n}</option>)}</select></label>
   <div><span>{count?((page-1)*pageSize+1).toLocaleString():'0'}–{Math.min(count,page*pageSize).toLocaleString()} of {count.toLocaleString()}</span>
    <button type="button" aria-label="Previous report page" onClick={()=>onPage(page-1)} disabled={busy||page<=1}><ChevronLeft size={17}/></button>
    <button type="button" aria-label="Next report page" onClick={()=>onPage(page+1)} disabled={busy||page>=totalPages}><ChevronRight size={17}/></button>
   </div>
  </footer>
  {request&&<LeaveRequestDetails request={request} close={()=>setRequest(null)}/>}
 </section>;
}
