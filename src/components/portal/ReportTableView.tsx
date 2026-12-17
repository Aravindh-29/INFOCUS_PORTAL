'use client';
import {useEffect,useMemo,useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {Download,RotateCcw,ArrowUpDown,SlidersHorizontal,Search} from 'lucide-react';
import {bucketNames,dimensionNames,dimensions,tableModel,type Bucket,type Dimension,type Kind,type TableRecord,type TableLayout} from '../../domain/report-table';
import {localToday} from '../../domain/policy';
import {workLocations} from '../../domain/effort-report-filters';
import {INTERNAL_ACTIVITIES} from '../../domain/time-activities';
import {checkSessionResponse} from './auth-client';
import SearchPicker,{personOption,type PickerOption} from './SearchPicker';
import {TableReportCharts} from './ReportCharts';
import {LeaveReportStatus,LeaveRequestDetails} from './ReportDetailsTable';
import {markRequestOpened} from './notification-client';
import type {Workspace} from './types';
import {setPortalOptions} from './location';
import styles from './ReportTableView.module.css';

const ranges={today:'Today',week:'This week',month:'This month',last:'Last month',year:'This year',day:'Specific day',pickMonth:'Specific month',pickYear:'Specific year',custom:'Custom dates'};
type Period=keyof typeof ranges;
function rangeFor(period:Period,date:string){
 const start=new Date(date+'T00:00:00Z'),end=new Date(start);
 if(period==='week'){start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7);end.setTime(start.getTime());end.setUTCDate(end.getUTCDate()+6)}
 if(['month','last','pickMonth'].includes(period)){
  start.setUTCDate(1);if(period==='last')start.setUTCMonth(start.getUTCMonth()-1);
  end.setTime(start.getTime());end.setUTCMonth(end.getUTCMonth()+1,0);
 }
 if(period==='year'||period==='pickYear'){start.setUTCMonth(0,1);end.setUTCMonth(11,31)}
 return {from:start.toISOString().slice(0,10),to:end.toISOString().slice(0,10)};
}
const defaultLayout:TableLayout={primary:'',secondary:'',bucket:'total'};
function readSelection(params:URLSearchParams,today:string){
 const initial=rangeFor('month',today);
 return {...initial,from:params.get('from')||initial.from,to:params.get('to')||initial.to,
  period:(params.get('period')||(params.has('from')?'custom':'month')) as Period,
  company:params.getAll('company'),project:params.getAll('project'),employee:params.getAll('employee'),department:params.getAll('department'),leaveType:params.getAll('leaveType'),
  workCategory:params.get('workCategory')||'all',activityCode:params.get('activityCode')||'',workLocation:params.get('workLocation')||'',
  status:params.get('status')||'',source:params.get('source')||'',primary:(params.get('primary')||'') as Dimension|'',
  secondary:(params.get('secondary')||'') as Dimension|'',bucket:(params.get('bucket')||'total') as Bucket};
}
type Filters=ReturnType<typeof readSelection>;
function encode(filters:Filters){
 const q=new URLSearchParams();
 for(const [key,value] of Object.entries(filters)){
  if(Array.isArray(value))value.forEach(id=>q.append(key,id));else if(value)q.set(key,value);
 }
 return q.toString();
}
function Multi({label,options,value,onChange}:{label:string;options:PickerOption[];value:string[];onChange:(v:string[])=>void}){
 const names=value.map(id=>options.find(o=>o.id===id)?.name||id);
 return <SearchPicker label={label} compact multiple options={options} selectedIds={value} placeholder={'Search '+label.toLowerCase()+'…'} pageSize={50}
  selectionLabel={names.length===0?'All '+label.toLowerCase():names.length===1?names[0]:names.length+' selected'}
  onPick={id=>onChange(value.includes(id)?value.filter(v=>v!==id):[...value,id])}
  footer={<button type="button" className="text-button" onClick={()=>onChange([])}>Clear selection</button>}/>;
}
function resolveQuery(value:string){return value.startsWith('@')?(typeof window==='undefined'?'':sessionStorage.getItem('workforce.report.'+value)||''):value}
function saveQuery(value:string){
 if(value.length<=2200)return value;
 const key='@'+crypto.randomUUID();sessionStorage.setItem('workforce.report.'+key,value);return key;
}
export default function ReportTableView({kind,data}:{kind:Kind;data:Workspace}){
 const search=useSearchParams(),today=localToday(data.policy.timezone),time=kind==='time',leave=kind==='leave';
 const param=kind+'Table';
 const [applied,setApplied]=useState(()=>{
  const saved=search.get(param);
  const initial=new URLSearchParams(saved?resolveQuery(saved):kind!=='wfh'?resolveQuery(search.get('reportFilters')||''):'');
  if(!saved&&kind==='wfh'){
   initial.set('from',today.slice(0,4)+'-01-01');initial.set('to',today.slice(0,4)+'-12-31');
   if(!search.has('wfhFrom')&&!search.has('wfhTo'))initial.set('period','year');
   for(const [source,target] of [['wfhFrom','from'],['wfhTo','to'],['wfhEmployee','employee'],['wfhStatus','status']]){
    const v=search.get(source);if(v&&v!=='all')initial.set(target,v);
   }
  }
  if(!saved&&kind!=='wfh'&&!initial.has('from')&&data.localAuth&&data.people.some(p=>p.data_origin==='november-2026')){
   initial.set('from','2026-11-01');initial.set('to','2026-11-30');initial.set('period','pickMonth');
  }
  return readSelection(initial,today);
 });
 const [draft,setDraft]=useState(applied),[term,setTerm]=useState(''),[page,setPage]=useState(1),[size,setSize]=useState(25);
 const [order,setOrder]=useState({column:'',desc:true}),[drill,setDrill]=useState<{ids:Set<string>;label:string;period:string}|null>(null);
 const [request,setRequest]=useState<TableRecord|null>(null);
 const [download,setDownload]=useState(false),[exportError,setExportError]=useState(''),[validation,setValidation]=useState('');
 const [version,setVersion]=useState(0);
 const query=useMemo(()=>{const params=new URLSearchParams(encode(applied));for(const k of ['period','primary','secondary','bucket'])params.delete(k);params.set('kind',kind);return params.toString()},[applied,kind]);
 const [response,setResponse]=useState<{key:string;rows:TableRecord[];error?:string}|null>(null);
 useEffect(()=>{
  const controller=new AbortController();
  fetch('/api/reports/table',{method:'POST',body:new URLSearchParams({filters:query}),cache:'no-store',signal:controller.signal})
   .then(async r=>{checkSessionResponse(r);const value=await r.json();if(!r.ok)throw new Error(value.error||'Unable to load report.');
    if(!controller.signal.aborted)setResponse({key:query,rows:value})})
   .catch(e=>{if(!controller.signal.aborted)setResponse({key:query,rows:[],error:e.message})});
  return ()=>controller.abort();
 },[query,version]);
 const loaded=response?.key===query?response:null;
 const model=useMemo(()=>{
  const records=loaded?.rows||[];
  const matching=drill?records.filter(r=>drill.ids.has(r.id)).map(r=>!time&&drill.period?{...r,dates:r.dates!.filter(d=>d.startsWith(drill.period))}:r):records;
  return tableModel(matching,kind,drill?defaultLayout:applied,term,order.column,order.desc);
 },[loaded,kind,applied,term,order,drill,time]);
 const projects=data.projects.filter(p=>!draft.company.length||draft.company.includes(p.company_id||''));
 const selectedProjects=new Set(draft.project.length?draft.project:projects.map(p=>p.id));
 const members=new Set(data.assignments.filter(a=>selectedProjects.has(a.project_id)).map(a=>a.employee_id));
 const restrictPeople=draft.project.length>0||draft.company.length>0;
 const people=data.people.filter(p=>(!restrictPeople||members.has(p.id))&&(!draft.department.length||draft.department.includes(p.department)));
 const departmentOptions=[...new Set(data.people.map(p=>p.department).filter(Boolean))].sort().map(name=>({id:name,name}));
 const pages=Math.max(1,Math.ceil(model.rows.length/size)),currentPage=Math.min(page,pages);
 function commit(f:Filters,reset=false){
  setDraft(f);setApplied(f);setDrill(null);setPage(1);if(reset)setTerm('');setOrder({column:'',desc:!(f.primary||f.bucket!=='total')});setValidation('');setExportError('');
  setPortalOptions({[param]:saveQuery(encode(f))});
 }
 function applyDates(){if(!draft.from||!draft.to||draft.from>draft.to||!/^\d{4}-\d{2}-\d{2}$/.test(draft.from)||!/^\d{4}-\d{2}-\d{2}$/.test(draft.to)){setValidation('Choose a valid start and end date.');return}commit(draft)}
 function update(patch:Partial<Filters>){
  const next={...applied,...patch};
  commit(next);
  if(draft.period!==applied.period||draft.from!==applied.from||draft.to!==applied.to)setDraft({...next,period:draft.period,from:draft.from,to:draft.to});
 }
 function updateDates(patch:Partial<Filters>){setDraft(f=>({...f,...patch}));setValidation('')}
 function changeScope(company:string[],project:string[]){
  const permittedProjects=data.projects.filter(p=>!company.length||company.includes(p.company_id||'')).map(p=>p.id);
  const filtered=project.filter(p=>permittedProjects.includes(p));
  const projectSet=new Set(filtered.length?filtered:permittedProjects);
  const allowed=new Set(data.assignments.filter(a=>projectSet.has(a.project_id)).map(a=>a.employee_id));
  update({company,project:filtered,employee:company.length||filtered.length?draft.employee.filter(id=>allowed.has(id)):draft.employee});
 }
 function sortBy(column:string){setOrder({column,desc:model.sortColumn===column?!order.desc:false});setPage(1)}
 const [more,setMore]=useState(false);
 const leaveTypeOptions=data.leaveTypes.map(type=>({id:type.id,name:type.name+(type.active?'':' (inactive)')}));
 const reportName=time?'Recorded time':leave?'Leave reports':'Work from home';
 const detailTitle=time?'Time entries':leave?'Leave requests':'WFH requests';
 const showLeaveDetails=leave&&!model.grouped;
 const advancedCount=[applied.primary,applied.secondary,applied.bucket!=='total',applied.workCategory!=='all',applied.activityCode,applied.workLocation,applied.source,applied.department.length,!time&&applied.project.length,!time&&applied.company.length].filter(Boolean).length;
 async function exportExcel(){
  setDownload(true);setExportError('');
  try{
   const {writeTableWorkbook}=await import('./table-workbook');
   const names=(ids:string[],options:PickerOption[])=>ids.map(id=>options.find(o=>o.id===id)?.name||id).join(', ')||'All';
   const settings:[string,string][]=[['Report',reportName],['From',applied.from],['To',applied.to],['Employees',names(applied.employee,data.people.map(personOption))]];
   if(time)settings.push(['Companies',names(applied.company,data.companies)],['Projects',names(applied.project,data.projects)],['Work category',applied.workCategory],['Activity',INTERNAL_ACTIVITIES.find(a=>a.code===applied.activityCode)?.name||'All'],['Work location',applied.workLocation||'All'],['Data source',applied.source||'All']);
   else settings.push(['Assigned companies',names(applied.company,data.companies)],['Assigned projects',names(applied.project,data.projects)],['Departments',applied.department.join(', ')||'All'],['Status',applied.status||'All']);
   if(leave)settings.push(['Leave types',names(applied.leaveType,leaveTypeOptions)],['Data source',applied.source||'All']);
   settings.push(['Grouping',drill?'All entries':([applied.primary,applied.secondary].filter(Boolean).join(' → ')||'All entries')],['Breakdown',drill?'Whole period':bucketNames[applied.bucket]],['Search',term||'All'],['Sort',model.sortColumn+(order.desc?' descending':' ascending')]);
   if(drill)settings.push(['Selected group',drill.label]);
   const file=await writeTableWorkbook(model,settings);
   const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download='infocus-'+kind+'-'+applied.from+'-to-'+applied.to+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){setExportError(e instanceof Error?e.message:'Unable to export the report.')}finally{setDownload(false)}
 }
 const dateEditor=['custom','day','pickMonth','pickYear'].includes(draft.period);
 const datesChanged=draft.period!==applied.period||draft.from!==applied.from||draft.to!==applied.to;
 const companyPicker=<Multi label={time?'Companies':'Assigned companies'} options={data.companies} value={draft.company} onChange={ids=>changeScope(ids,draft.project)}/>;
 const projectPicker=<Multi label={time?'Projects':'Assigned projects'} options={projects} value={draft.project} onChange={ids=>changeScope(draft.company,ids)}/>;
 return <section className={styles.report}>
  <header className={styles.heading}>
   <div><h1>{leave?'Leave reports':'Timesheet Reports'}</h1><span>{applied.from} – {applied.to}</span></div>
   <div className={styles.actions}>
    <button type="button" className="secondary" onClick={()=>{commit(readSelection(new URLSearchParams(),today),true);setMore(false)}}><RotateCcw size={15}/>Reset filters</button>
    <button type="button" className={styles.export} disabled={!loaded||!!loaded.error||download||datesChanged} onClick={exportExcel}><Download size={16}/>{download?'Preparing Excel…':'Export filtered Excel'}</button>
   </div>
  </header>
  <div className={styles.cards}>{model.cards.map(([label,value])=><div key={label}><span>{label}</span><strong>{loaded&&!loaded.error?(label.toLowerCase().includes('hours')?value.toFixed(2)+' h':value):'—'}</strong></div>)}</div>
  <section className={styles.results}>
   <div className={styles.tableTitle}><div className={styles.count}>{drill&&<button type="button" className="text-button" onClick={()=>{setDrill(null);setPage(1)}}>Back to groups</button>}
    <h2>{drill?drill.label:model.grouped?'Grouped results':detailTitle}</h2>{loaded&&!loaded.error&&<small>{model.rows.length} {model.rows.length===1?'row':'rows'}</small>}</div></div>
   <div className={styles.toolbar} role="group" aria-label="Report filters">
    <label className={styles.search}><Search size={16}/><input aria-label="Search records" type="search" value={term} onChange={e=>{setTerm(e.target.value);setPage(1)}} placeholder={'Search '+detailTitle.toLowerCase()+'…'}/></label>
    <div className={styles.periodPicker}>
     <SearchPicker label="Period" compact searchable={false} options={Object.entries(ranges).map(([id,name])=>({id,name}))} selectedIds={[draft.period]} placeholder="Select period"
      onPick={id=>{
       const period=id as Period;
       const selection={period,...rangeFor(period,today)};
       if(['custom','day','pickMonth','pickYear'].includes(period))updateDates(selection);
       else commit({...applied,...selection});
      }}/>
    </div>
    {time&&draft.workCategory!=='non-project'&&<>{companyPicker}{projectPicker}</>}
    <Multi label="Employees" options={people.map(personOption)} value={draft.employee} onChange={employee=>update({employee})}/>
    {leave&&<Multi label="Leave types" options={leaveTypeOptions} value={draft.leaveType} onChange={leaveType=>update({leaveType})}/>}
    {leave?<div className={styles.periodPicker}><SearchPicker label="Status" compact searchable={false} options={[{id:'',name:'All statuses'},...['Pending','Approved','Declined','Cancelled'].map(s=>({id:s,name:s}))]} selectedIds={[draft.status]} placeholder="All statuses" onPick={status=>update({status})}/></div>:
     !time&&<label><select aria-label="Status" value={draft.status} onChange={e=>update({status:e.target.value})}><option value="">All statuses</option>{['Pending','Approved','Rejected','Cancelled'].map(s=><option key={s}>{s}</option>)}</select></label>}
    <button type="button" className={styles.options} aria-expanded={more} aria-controls="report-table-options" onClick={()=>setMore(!more)}><SlidersHorizontal size={15}/>More filters{advancedCount>0?' ('+advancedCount+')':''}</button>
   </div>
   {dateEditor&&<form className={styles.fields} onSubmit={e=>{e.preventDefault();applyDates()}}>
    {draft.period==='custom'?<><label>From<input required type="date" value={draft.from} onChange={e=>updateDates({from:e.target.value})}/></label><label>To<input required type="date" min={draft.from} value={draft.to} onChange={e=>updateDates({to:e.target.value})}/></label></>:
     draft.period==='day'?<label>{time?'Work date':'Date'}<input required type="date" value={draft.from} onChange={e=>updateDates({from:e.target.value,to:e.target.value})}/></label>:
     draft.period==='pickMonth'?<label>Month<input required type="month" value={draft.from.slice(0,7)} onChange={e=>e.target.value?updateDates(rangeFor('pickMonth',e.target.value+'-01')):updateDates({from:'',to:''})}/></label>:
     draft.period==='pickYear'?<label>Year<input type="number" required min="1900" max="9999" value={draft.from.split('-')[0]} onChange={e=>updateDates({from:e.target.value+'-01-01',to:e.target.value+'-12-31'})}/></label>:null}

    <button type="submit" className="secondary" disabled={!datesChanged}>Apply dates</button>
   </form>}
   {more&&<div id="report-table-options" className={styles.fields}>
    {time?<><label>Work category<select value={draft.workCategory} onChange={e=>update({workCategory:e.target.value,activityCode:'',...(e.target.value==='non-project'?{company:[],project:[]}:{})})}><option value="all">All work</option><option value="project">Project work</option><option value="non-project">Non-project work</option></select></label>
    {(draft.source||data.localAuth&&data.people.some(p=>p.data_origin==='november-2026'))&&<label>Data source<select value={draft.source} onChange={e=>update({source:e.target.value})}><option value="">All portal records</option><option value="november-2026">November 2026 test data</option></select></label>}
    <label>Non-project activity<select disabled={draft.workCategory==='project'||!!draft.company.length||!!draft.project.length} value={draft.activityCode} onChange={e=>update({activityCode:e.target.value,...(e.target.value?{workCategory:'non-project'}:{})})}><option value="">All activities</option>{INTERNAL_ACTIVITIES.map(a=><option key={a.code} value={a.code}>{a.name}</option>)}</select></label>
    <label>Work location<select value={draft.workLocation} onChange={e=>update({workLocation:e.target.value})}><option value="">All locations</option>{workLocations.map(l=><option key={l}>{l}</option>)}</select></label>

    </>:<>{companyPicker}{projectPicker}<Multi label="Departments" options={departmentOptions} value={draft.department} onChange={ids=>update({department:ids,employee:draft.employee.filter(id=>!ids.length||data.people.some(p=>p.id===id&&ids.includes(p.department)))})}/>
     {leave&&(draft.source||data.localAuth&&data.people.some(p=>p.data_origin==='november-2026'))&&<label>Data source<select value={draft.source} onChange={e=>update({source:e.target.value})}><option value="">All portal records</option><option value="november-2026">November 2026 test data</option></select></label>}
    </>}
    <label>Group by<select value={draft.primary} onChange={e=>update({primary:e.target.value as Dimension,secondary:''})}><option value="">All {time?'entries':'requests'}</option>{dimensions[kind].map(d=><option key={d} value={d}>{dimensionNames[d]}</option>)}</select></label>
    <label>Then by<select disabled={!draft.primary} value={draft.secondary} onChange={e=>update({secondary:e.target.value as Dimension})}><option value="">None</option>{dimensions[kind].filter(d=>d!==draft.primary).map(d=><option key={d} value={d}>{dimensionNames[d]}</option>)}</select></label>
    <label>Time breakdown<select value={draft.bucket} onChange={e=>update({bucket:e.target.value as Bucket})}>{Object.entries(bucketNames).map(([id,name])=><option value={id} key={id}>{name}</option>)}</select></label>

   </div>}
   {validation&&<p role="alert">{validation}</p>}
   {!time&&(applied.company.length>0||applied.project.length>0)&&<small className={styles.note}>Days in period count working dates covered by a matching project assignment.</small>}
   {exportError&&<p role="alert">{exportError}</p>}
   
   <div className={styles.scroll} tabIndex={0} role="region" aria-label="Filtered report table"><table><thead><tr>{model.columns.map(col=><th key={col} scope="col" aria-sort={model.sortColumn===col?(order.desc?'descending':'ascending'):undefined}><button type="button" onClick={()=>sortBy(col)}>{col}<ArrowUpDown size={12}/></button></th>)}{showLeaveDetails&&<th scope="col">Action</th>}</tr></thead>
   <tbody>{model.rows.slice((currentPage-1)*size,currentPage*size).map(row=><tr key={model.grouped?JSON.stringify([row.ids[0],...row.cells]):row.ids[0]}>
    {row.cells.map((cell,i)=><td key={i}>{model.grouped&&i===0?<button className="text-button" onClick={()=>{const labels=row.cells.slice(0,model.columns.length-(time?2:4)).join(' · ');setDrill({ids:new Set(row.ids),label:String(labels),period:applied.bucket==='total'?'':String(row.cells[0])});setPage(1)}}>{cell}</button>:showLeaveDetails&&model.columns[i]==='Status'?<LeaveReportStatus value={String(cell)}/>:typeof cell==='number'&&model.columns[i]==='Hours'?cell.toFixed(2):cell===''?'—':cell}</td>)}
    {showLeaveDetails&&<td><button type="button" className="request-action" onClick={()=>{const selected=loaded?.rows.find(r=>r.id===row.ids[0]);if(selected){setRequest(selected);void markRequestOpened('leave',selected.id)}}}>View request</button></td>}
   </tr>)}
   {!model.rows.length&&<tr><td colSpan={model.columns.length+(showLeaveDetails?1:0)}>
    {!loaded?<span role="status">Loading report…</span>:loaded.error?<span role="alert">{loaded.error} <button className="secondary" onClick={()=>{setResponse(null);setVersion(v=>v+1)}}>Retry</button></span>:'No records match these filters.'}
   </td></tr>}</tbody></table></div>
   <footer><label>Rows per page <select value={size} onChange={e=>{setSize(Number(e.target.value));setPage(1)}}>{[25,50,100,200].map(n=><option key={n}>{n}</option>)}</select></label><div><button className="secondary" disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}>Previous</button><span>Page {currentPage} of {pages}</span><button className="secondary" disabled={currentPage===pages} onClick={()=>setPage(currentPage+1)}>Next</button></div></footer>
  </section>
  {loaded&&!loaded.error&&<TableReportCharts kind={kind} chart={model.chart} data={data}/>}
  {request&&<LeaveRequestDetails request={{employee:request.employee,email:request.email||'',leave_type:request.leave_type!,requested_days:request.requested_days!,status:request.status!,starts_on:request.start!,ends_on:request.finish!,approver:request.reviewers||'',decision_source:request.decision_source||'',reason:request.reason||'',decision_comment:request.decision_comment||''}} close={()=>setRequest(null)}/>}
 </section>;
}
