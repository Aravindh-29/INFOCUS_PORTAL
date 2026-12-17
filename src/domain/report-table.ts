import {activityName} from './effort-report-filters.ts';

export type Kind='time'|'wfh'|'leave';
export type Dimension='employee'|'company'|'project'|'department'|'status'|'leave_type';
export type Bucket='total'|'day'|'month'|'year';
export type Cell=string|number;
export type TableRecord={
 id:string;employee_id:string;employee:string;employee_number?:string|null;department?:string|null;email?:string|null;
 date?:string;minutes?:number;company_id?:string|null;company?:string|null;project_id?:string|null;project?:string|null;
 project_code?:string|null;category?:string;activity?:string|null;activity_code?:string|null;location?:string|null;
 start?:string;finish?:string;dates?:string[];requested_days?:number;status?:string;reviewers?:string|null;
 decision_by?:string|null;decision_at?:string|null;
 leave_type?:string;leave_type_id?:string;half_day?:boolean;decision_source?:string;reason?:string;decision_comment?:string;
};
export const dimensionNames={employee:'Employee',company:'Company',project:'Project',department:'Department',status:'Status',leave_type:'Leave type'};
export const bucketNames={total:'Whole period',day:'Daily',month:'Monthly',year:'Yearly'};
export const dimensions:Record<Kind,Dimension[]>={time:['employee','company','project'],wfh:['employee','department','status'],leave:['employee','leave_type','department','status']};
export const timeColumns=['Work date','Employee','Employee ID','Email','Company','Project','Work category','Activity','Work location','Hours'];
export const wfhColumns=['Employee','Employee ID','Department','Email','Start date','End date','Requested days','Days in period','Status','Approvers','Decision by','Decision date (UTC)'];
export const leaveColumns=['Employee','Employee ID','Email','Leave type','Start date','End date','Requested days','Days in period','Status','Reviewers / decision by','Decision source'];
type Row={cells:Cell[];ids:string[]};
export type TableChartGroup={id:string;name:string;value:number};
export type WfhEmployeeDays={
 id:string; display_name:string;
 approved_days:number; pending_days:number; rejected_days:number; cancelled_days:number;
};
export function wfhSummaryChart(summary:WfhEmployeeDays[]){
 const statusFields={Approved:'approved_days',Pending:'pending_days',Rejected:'rejected_days',Cancelled:'cancelled_days'} as const;
 const byEmployee=summary.map(row=>({
  id:row.id,name:row.display_name,value:row.approved_days+row.pending_days+row.rejected_days+row.cancelled_days,
 })).filter(group=>group.value>0).sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name));
 const share=Object.entries(statusFields).map(([status,field])=>({
  id:status,name:status,value:summary.reduce((days,row)=>days+row[field],0),
 })).filter(group=>group.value>0);
 return {byEmployee,share,total:share.reduce((sum,group)=>sum+group.value,0)};
}
export type TableLayout={primary:Dimension|'';secondary:Dimension|'';bucket:Bucket};
const hours=(minutes:number)=>Math.round(minutes*100/60)/100;
const projectLabel=(r:TableRecord)=>r.category==='Non-project'?'Non-project':r.project||'No project';
const dayWeight=(r:TableRecord)=>r.half_day?0.5:1;
function entry(r:TableRecord,kind:Kind):Cell[]{
 const person=[r.employee,r.employee_number||''];
 if(kind==='leave')return [...person,r.email||'',r.leave_type!,r.start!,r.finish!,r.requested_days!,r.dates!.length*dayWeight(r),r.status!,r.reviewers||'',r.decision_source||''];
 if(kind==='wfh')return [...person,r.department||'',r.email||'',r.start!,r.finish!,r.requested_days!,r.dates!.length,r.status!,r.reviewers||'',r.decision_by||'',r.decision_at||''];
 return [r.date!,...person,r.email||'',r.company||'',projectLabel(r),r.category!,activityName(r.activity_code||null),r.location||'',hours(r.minutes!)];
}
function period(date:string,bucket:Bucket){return bucket==='total'?'':date.slice(0,bucket==='day'?10:bucket==='month'?7:4)}
export function tableModel(records:TableRecord[],kind:Kind,layout:TableLayout,search:string,sort:string,descending:boolean){
 const term=search.trim().toLocaleLowerCase();
 const entries=records.map(r=>({r,cells:entry(r,kind)})).filter(({cells})=>!term||cells.some(v=>String(v).toLocaleLowerCase().includes(term)));
 const time=kind==='time',dims=[layout.primary,layout.secondary].filter((d):d is Dimension=>!!d);
 const grouped=dims.length>0||layout.bucket!=='total';
 let columns=time?timeColumns:kind==='leave'?leaveColumns:wfhColumns;
 let rows:Row[];
 const people=new Set<string>();
 let minutes=0,projectMinutes=0,approved=0,pending=0;
 const employeeChart=new Map<string,TableChartGroup>();
 const shareChart=new Map<string,TableChartGroup>();
 const addChartValue=(chart:Map<string,TableChartGroup>,id:string,name:string,value:number)=>{
  const group=chart.get(id)??{id,name,value:0};
  group.value+=value;
  chart.set(id,group);
 };
 type Group={labels:string[];ids:string[];minutes:number;approved:number;pending:number;days:number};
 const groups=new Map<string,Group>();
 for(const {r} of entries){
  people.add(r.employee_id);minutes+=r.minutes||0;
  if(r.category==='Project')projectMinutes+=r.minutes||0;
  if(r.status==='Approved')approved+=r.dates!.length*dayWeight(r);
  if(r.status==='Pending')pending+=r.dates!.length*dayWeight(r);
  const value=time?r.minutes!:r.dates!.length*dayWeight(r);
  addChartValue(employeeChart,r.employee_id,r.employee,value);
  if(time)addChartValue(shareChart,r.project_id||'internal',projectLabel(r),value);
  else addChartValue(shareChart,r.status!,r.status!,value);
  if(!grouped)continue;
  const counts=new Map<string,number>();
  for(const date of time?[r.date!]:r.dates!){
   const key=period(date,layout.bucket);counts.set(key,(counts.get(key)||0)+(time?1:dayWeight(r)));
  }
  for(const [date,days] of counts){
   const names=dims.map(d=>d==='project'?projectLabel(r):r[d]||('No '+dimensionNames[d].toLowerCase()));
   const keys=dims.map(d=>d==='employee'?r.employee_id:d==='company'?r.company_id:d==='project'?r.project_id:d==='leave_type'?r.leave_type_id:r[d]);
   const key=JSON.stringify([date,...keys]);
   const g=groups.get(key)??{labels:[...(date?[date]:[]),...names],ids:[],minutes:0,approved:0,pending:0,days:0};
   g.ids.push(r.id);g.minutes+=r.minutes||0;g.days+=days;
   if(r.status==='Approved')g.approved+=days;
   if(r.status==='Pending')g.pending+=days;
   groups.set(key,g);
  }
 }
 if(grouped){
  columns=[...(layout.bucket==='total'?[]:['Period']),...dims.map(d=>dimensionNames[d]),...(time?['Entries','Hours']:['Requests','Days in period','Approved days','Pending days'])];
  rows=[...groups.values()].map(g=>({ids:g.ids,cells:[...g.labels,...(time?[g.ids.length,hours(g.minutes)]:[g.ids.length,g.days,g.approved,g.pending])]}));
 }else rows=entries.map(({r,cells})=>({ids:[r.id],cells}));
 const defaultSort=grouped?columns[0]:time?'Work date':'Start date';
 const sortColumn=columns.includes(sort)?sort:defaultSort;
 const index=columns.indexOf(sortColumn);
 const collator=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
 rows.sort((a,b)=>{
  const x=a.cells[index],y=b.cells[index];
  return (typeof x==='number'&&typeof y==='number'?x-y:collator.compare(String(x),String(y)))*(descending?-1:1);
 });
 const cards:[string,number][] = time?[['Recorded hours',hours(minutes)],['Time entries',entries.length],['Employees',people.size],['Project hours',hours(projectMinutes)]]:
  [[kind==='leave'?'Leave requests':'Requests',entries.length],['Employees',people.size],['Approved days',approved],['Pending days',pending]];
 const series=(groups:Map<string,TableChartGroup>)=>[...groups.values()]
  .sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name))
  .map(group=>({...group,value:time?group.value/60:group.value}));
 const chart={byEmployee:series(employeeChart),share:series(shareChart),total:time?minutes/60:[...shareChart.values()].reduce((sum,group)=>sum+group.value,0)};
 return {columns,rows,cards,sortColumn,grouped,chart};
}
