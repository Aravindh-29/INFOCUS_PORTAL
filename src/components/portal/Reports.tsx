'use client';
import DatePicker from './DatePicker';
import dynamic from 'next/dynamic';

import {useCallback,useEffect,useMemo,useRef,useState,useSyncExternalStore,type FormEvent} from 'react';
import {useSearchParams} from 'next/navigation';
import {CalendarDays,ChevronDown,LoaderCircle,SlidersHorizontal} from 'lucide-react';
import {localToday} from '../../domain/policy';
import {INTERNAL_ACTIVITIES} from '../../domain/time-activities';
import {workLocations} from '../../domain/effort-report-filters';
import type {managementOverview} from '../../server/reports';
import {dateLabel,type Workspace} from './types';
import {setPortalOptions,timesheetReportsView} from './location';
import SearchPicker,{personOption} from './SearchPicker';
import {LeaveCharts,ReportCharts} from './ReportCharts';
import {reportProjectColors} from './report-colors';
import ReportDetailsTable,{reportViews,tableSort,type ReportData,type ReportView} from './ReportDetailsTable';
import styles from './Reports.module.css';
import WorkFromHome from './WorkFromHome';
import tableStyles from './ReportTableView.module.css';
import {checkSessionResponse,isSessionExpired} from './auth-client';

const periods={day:'Daily',month:'Monthly',year:'Yearly',custom:'Custom dates'};
const leaveStates=['Approved','Pending','Declined','Cancelled'];
const queryLimit=2400;
const ReportTableView=dynamic(()=>import('./ReportTableView'),{ssr:false,loading:()=><p role="status">Loading report…</p>});
const subscribeToFilters=()=>()=>{};
function saveFilterQuery(query:string){
 if(query.length<=queryLimit)return query;
 const key='@'+crypto.randomUUID();
 sessionStorage.setItem('workforce.report.'+key,query);
 return key;
}
type Period=keyof typeof periods;
function monthRange(month:string){
 const [year,number]=month.split('-').map(Number);
 return {from:month+'-01',to:month+'-'+new Date(Date.UTC(year,number,0)).getUTCDate()};
}
function readIds(params:URLSearchParams,key:string){return [...new Set(params.getAll(key).flatMap(value=>value.split(',')).filter(Boolean))]}
function readFilters(stored:string,initialMonth:string){
 const params=new URLSearchParams(stored);
 const dates=monthRange(initialMonth);
 return {from:params.get('from')||dates.from,to:params.get('to')||dates.to,employee:readIds(params,'employee'),project:readIds(params,'project'),
  company:params.get('company')||'',source:params.get('source')||'',leaveType:params.get('leaveType')||'',status:params.get('status')||'',
  workCategory:params.get('workCategory')||'all',activityCode:params.get('activityCode')||'',workLocation:params.get('workLocation')||''};
}
type Filters=ReturnType<typeof readFilters>;
function encode(filters:Filters){
 const params=new URLSearchParams({from:filters.from,to:filters.to});
 for(const key of ['employee','project'] as const)for(const id of filters[key])params.append(key,id);
 for(const key of ['company','source','leaveType','status','workCategory','activityCode','workLocation'] as const)if(filters[key])params.set(key,filters[key]);
 return params.toString();
}
function selection(names:Map<string,string>,ids:string[],all:string,plural:string){
 if(!ids.length)return all;
 return ids.length===1?names.get(ids[0])||'1 selected':ids.length+' '+plural+' selected';
}
async function readJson<T>(url:string,signal:AbortSignal,query=''):Promise<T>{
 const long=query.length>queryLimit;
 const response=await fetch(!long&&query?url+'?'+query:url,{signal,cache:'no-store',method:long?'POST':'GET',body:long?new URLSearchParams({filters:query}):undefined});
 checkSessionResponse(response);
 const body=await response.json();
 if(!response.ok)throw new Error(body.error||'Unable to load the report.');
 return body;
}

export default function Reports({data,kind='time'}:{data:Workspace;kind?:ReportData['kind']}){
 const search=useSearchParams(),wfh=kind==='time'&&search.get('reportRows')==='wfh';
 const tableKind=kind==='leave'?'leave':wfh?'wfh':'time';
 const tableKey=tableKind+'Table';
 const table=search.get('reportLayout')!=='graphical';
 function openTable(){
  if(table)return;
  const sourceKey=tableKey+'Source';
  const signature=wfh?JSON.stringify(['wfhFrom','wfhTo','wfhEmployee','wfhStatus'].map(key=>search.get(key))):(search.get('reportFilters')||'default');
  const changed=search.has(sourceKey)&&search.get(sourceKey)!==signature;
  setPortalOptions({reportLayout:'table',[sourceKey]:signature,...(changed?{[tableKey]:null}:{})});
 }
 const controls=<div className={tableStyles.viewBar}>{kind==='time'&&<div role="group" aria-label="Report type">
  <button type="button" aria-pressed={!wfh} onClick={()=>setPortalOptions({reportRows:'entries',reportPage:'1'})}>Recorded time</button>
  <button type="button" aria-pressed={wfh} onClick={()=>setPortalOptions({reportRows:'wfh',reportPage:'1'})}>Work from home</button>
 </div>}<div role="group" aria-label="Report view">
  <button type="button" aria-pressed={table} onClick={openTable}>Table</button>
  <button type="button" aria-pressed={!table} onClick={()=>setPortalOptions({reportLayout:'graphical'})}>Graphical</button>
 </div></div>;
 return <>
  {controls}
  {table?<ReportTableView key={tableKind} kind={tableKind} data={data}/>:
   wfh?<WorkFromHome data={data} mode="report"/>:<RecordedReports data={data} kind={kind}/>}
 </>;
}

function RecordedReports({data,kind}:{data:Workspace;kind:ReportData['kind']}){
 const isLeave=kind==='leave';
 const defaultView=reportViews[kind][0];
 const search=useSearchParams(),filterKey=search.get('reportFilters')??'';
 const readSelection=useCallback(()=>filterKey.startsWith('@')?sessionStorage.getItem('workforce.report.'+filterKey):filterKey,[filterKey]);
 const resolved=useSyncExternalStore(subscribeToFilters,readSelection,()=>filterKey.startsWith('@')?null:filterKey);
 const stored=resolved??'';
 const today=localToday(data.policy.timezone);
 const hasNovember=data.localAuth&&data.people.some(person=>person.data_origin==='november-2026');
 const initialMonth=hasNovember?'2026-11':today.slice(0,7);
 const filters=useMemo(()=>{const selection=readFilters(stored,initialMonth);return isLeave?{...selection,workCategory:'all',activityCode:'',workLocation:''}:selection},[stored,initialMonth,isLeave]);
 const periodKey=search.get('reportPeriod')??'month',viewKey=search.get('reportRows')??defaultView;
 const period=Object.hasOwn(periods,periodKey)?periodKey as Period:'month';
 const view=(reportViews[kind] as readonly string[]).includes(viewKey)?viewKey as ReportView:defaultView;
 const legacy=new URLSearchParams(stored);
 const sort=tableSort(view,search.get('reportSort')??legacy.get('sort'));
 const direction=(search.get('reportOrder')??legacy.get('direction'))==='asc'?'asc':'desc';
 const pageSize=[25,50,100,200].includes(Number(search.get('reportSize')))?Number(search.get('reportSize')):25;
 const page=Math.max(1,Math.trunc(Number(search.get('reportPage')))||1);
 const [draft,setDraft]=useState(filters),[draftPeriod,setDraftPeriod]=useState(period);
 const [filterReset,setFilterReset]=useState(0);
 useEffect(()=>{setDraft(filters);setDraftPeriod(period)},[filters,period]);
 const [more,setMore]=useState(Boolean(filters.company||filters.source||filters.leaveType||filters.status||filters.activityCode||filters.workLocation));
 const [refresh,setRefresh]=useState(0);
 const scope=encode(filters);
 const ordered=scope+'&'+new URLSearchParams({kind,view,sort,direction});
 const query=ordered+'&'+new URLSearchParams({page:String(page),pageSize:String(pageSize)});
 const requestKey=query+'#'+refresh;
 const [loaded,setLoaded]=useState<{key:string;scope:string;view:ReportView;refresh:number;report:ReportData}|null>(null);
 const [failure,setFailure]=useState({key:'',message:''});
 const [downloading,setDownloading]=useState<number|null>(null),[downloadError,setDownloadError]=useState('');
 const exportController=useRef<AbortController|null>(null);
 useEffect(()=>()=>exportController.current?.abort(),[]);
 async function downloadExcel(params:string,index:number){
  if(exportController.current)return;
  const controller=new AbortController();exportController.current=controller;
  setDownloading(index);setDownloadError('');
  try{
   const long=params.length>queryLimit;
   const response=await fetch('/api/reports/export'+(long?'':'?'+params),{method:long?'POST':'GET',body:long?new URLSearchParams({filters:params}):undefined,cache:'no-store',signal:controller.signal});
   checkSessionResponse(response);
   if(!response.ok){const failure=await response.json().catch(()=>null);throw new Error(failure?.error||'Unable to export this report.');}
   const blob=await response.blob();
   if(controller.signal.aborted)return;
   const url=URL.createObjectURL(blob),link=document.createElement('a');
   link.href=url;link.download='infocus-'+kind+'-report.xlsx';document.body.append(link);link.click();link.remove();
   window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(error){
   if(!controller.signal.aborted){if(isSessionExpired(error))setLoaded(null);setDownloadError(error instanceof Error?error.message:'Unable to export this report.');}
  }finally{
   exportController.current=null;
   if(!controller.signal.aborted)setDownloading(null);
  }
 }
 useEffect(()=>{
  if(resolved===null)return;
  const controller=new AbortController();
  readJson<ReportData>('/api/reports',controller.signal,query).then(report=>{
   if(!controller.signal.aborted)setLoaded({key:requestKey,scope,view,refresh,report});
  }).catch(cause=>{if(!controller.signal.aborted){if(isSessionExpired(cause))setLoaded(null);setFailure({key:requestKey,message:cause instanceof Error?cause.message:'Report unavailable.'})}});
  return ()=>controller.abort();
 },[query,scope,view,requestKey,resolved,refresh]);
 const error=failure.key===requestKey?failure.message:'';
 const busy=resolved!==null&&loaded?.key!==requestKey&&!error;
 const report=loaded?.scope===scope?loaded.report:null;
 const employeesByProject=useMemo(()=>{
  const employees=new Map<string,Set<string>>();
  for(const assignment of data.assignments){
   const members=employees.get(assignment.project_id)??new Set<string>();
   members.add(assignment.employee_id);
   employees.set(assignment.project_id,members);
  }
  return employees;
 },[data.assignments]);
 const projectEmployeeIds=useMemo(()=>{
  if(!draft.project.length)return null;
  return new Set(draft.project.flatMap(project=>[...(employeesByProject.get(project)??[])]));
 },[draft.project,employeesByProject]);
 const people=useMemo(()=>data.people
  .filter(person=>(!draft.source||person.data_origin===draft.source)&&(!projectEmployeeIds||projectEmployeeIds.has(person.id)))
  .map(personOption),[data.people,draft.source,projectEmployeeIds]);
 const projects=useMemo(()=>data.projects.filter(p=>!draft.company||p.company_id===draft.company).map(p=>({id:p.id,name:p.name,detail:p.company_name})),[data.projects,draft.company]);
 const peopleNames=useMemo(()=>new Map(people.map(p=>[p.id,p.name])),[people]);
 const projectNames=useMemo(()=>new Map(projects.map(p=>[p.id,p.name])),[projects]);
 const projectColors=useMemo(()=>reportProjectColors(data.projects),[data.projects]);

 function apply(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const form=new FormData(event.currentTarget);
  const dates=draftPeriod==='day'?{from:String(form.get('day')),to:String(form.get('day'))}:
   draftPeriod==='month'?monthRange(String(form.get('month'))):draftPeriod==='year'?{from:form.get('year')+'-01-01',to:form.get('year')+'-12-31'}:{from:draft.from,to:draft.to};
  setPortalOptions({reportPeriod:draftPeriod,reportFilters:saveFilterQuery(encode({...draft,...dates})),reportPage:'1'});
 }
 function toggleEmployee(id:string){
  setDraft(current=>({...current,employee:current.employee.includes(id)?current.employee.filter(item=>item!==id):[...current.employee,id]}));
 }
 function withProjects(current:Filters,project:string[]){
  const employee=project.length?current.employee.filter(person=>project.some(id=>employeesByProject.get(id)?.has(person))):current.employee;
  return {...current,project,employee,...(project.length?{workCategory:'project',activityCode:''}:{})};
 }
 function toggleProject(id:string){
  setDraft(current=>{
   const project=current.project.includes(id)?current.project.filter(item=>item!==id):[...current.project,id];
   return withProjects(current,project);
  });
 }
 function clearFilters(){
  setDraft(readFilters('',initialMonth));
  setDraftPeriod('month');
  setMore(false);
  setFilterReset(value=>value+1);
  setPortalOptions({reportPeriod:null,reportFilters:null,reportPage:null});
 }
 function drill({employee,project,leaveType,status,workCategory}:{employee?:string;project?:string;leaveType?:string;status?:string;workCategory?:string}){
  const url=new URL(window.location.href);
  const nextFilters=encode({...filters,employee:employee?[employee]:filters.employee,project:project?[project]:filters.project,
   leaveType:leaveType??filters.leaveType,status:status??filters.status,
   ...(workCategory==='non-project'?{workCategory,project:[],company:'',activityCode:''}:project?{workCategory:'project',activityCode:''}:{})});
  if(leaveType||status)setMore(true);
  for(const [key,value] of Object.entries({reportFilters:saveFilterQuery(nextFilters),reportRows:defaultView,reportPage:'1',reportSort:'date',reportOrder:'desc'}))url.searchParams.set(key,value);
  window.history.pushState({portalPrevious:window.location.pathname+window.location.search},'',url);
 }
 const periodLabel=filters.from===filters.to?dateLabel(filters.from):dateLabel(filters.from)+' – '+dateLabel(filters.to);
 const advancedCount=[draft.company,draft.source,draft.leaveType,draft.status,draft.activityCode,draft.workLocation].filter(Boolean).length;
 const title=isLeave?'Leave reports':timesheetReportsView;
 return <section className={styles.page} data-report={isLeave?'leave':'time'}>
  <header className="page-heading"><div><h1>{title}</h1>
   <p className={styles.range}><CalendarDays size={16} aria-hidden="true"/>{periodLabel}{filters.source&&' · November test data'}</p>
  </div><div className="actions"><button className="secondary" onClick={()=>setRefresh(v=>v+1)} disabled={busy}>Refresh</button>
   {['Export filtered Excel','Export full workbook'].map((label,index)=>{
    const params=ordered+(index?'&scope=all':''),theme=index?'secondary':'primary';
    return <button key={label} type="button" className={theme} disabled={resolved===null||downloading!==null} aria-busy={downloading===index} onClick={()=>void downloadExcel(params,index)}>{downloading===index?'Preparing Excel…':label}</button>;
   })}</div></header>
  {downloadError&&<div role="alert" className={styles.error}>{downloadError}</div>}
  <details className="report-controls"><summary><SlidersHorizontal size={17}/>Report filters<span>{periodLabel}</span></summary>
  <form className={styles.filters} onSubmit={apply}>
   <div className={styles.filterHeading}><h2>Reporting period</h2>
    <div className={styles.periods} role="group" aria-label="Reporting period">{(Object.keys(periods) as Period[]).map(id=><button type="button" key={id} aria-pressed={draftPeriod===id} onClick={()=>setDraftPeriod(id)}>{periods[id]}</button>)}</div>
   </div>
   <div className={styles.filtersBody}>
     {!isLeave&&<label className={styles.category}>Work category<select value={draft.workCategory} onChange={event=>setDraft(current=>({...current,workCategory:event.target.value,activityCode:'',...(event.target.value==='non-project'?{project:[],company:''}:{})}))}>
      <option value="all">All work</option><option value="project">Project work</option><option value="non-project">Non-project work</option>
     </select></label>}
    <div className={styles.primaryFilters} data-non-project={draft.workCategory==='non-project'}>
     {draft.workCategory!=='non-project'&&<SearchPicker key={'projects'+filterReset} label="Projects" multiple compact pageSize={50} options={projects} placeholder="Search projects…" selectedIds={draft.project}
      selectionLabel={selection(projectNames,draft.project,isLeave||draft.workCategory==='project'?'All projects':'All projects & non-project work','projects')} onPick={toggleProject} footer={<button type="button" className={styles.clear} onClick={()=>setDraft({...draft,project:[]})}>Clear selection</button>}/>}
     <SearchPicker key={'employees'+filterReset} label="Employees" multiple compact pageSize={50} options={people} placeholder="Search employees…" selectedIds={draft.employee}
      selectionLabel={selection(peopleNames,draft.employee,draft.project.length?'All employees on selected projects':'All employees','employees')} onPick={toggleEmployee} footer={<button type="button" className={styles.clear} onClick={()=>setDraft({...draft,employee:[]})}>Clear selection</button>}/>
     <div className={styles.dates} key={stored+'|'+draftPeriod+'|'+filterReset}>
      {draftPeriod==='month'?<DatePicker mode="month" label="Month" showLabel today={today} name="month" required min="1900-01" max="9999-12" defaultValue={draft.from.slice(0,7)}/>:
       draftPeriod==='year'?<label>Year<input type="number" name="year" required min="1900" max="9999" defaultValue={draft.from.slice(0,4)}/></label>:
       draftPeriod==='day'?<DatePicker label={isLeave?'Leave date':'Work date'} showLabel today={today} name="day" required defaultValue={draft.from}/>:
       <><DatePicker label="From" showLabel today={today} required value={draft.from} onChange={from=>setDraft(current=>({...current,from}))}/><DatePicker label="To" showLabel today={today} required min={draft.from} value={draft.to} onChange={to=>setDraft(current=>({...current,to}))}/></>}
     </div>
     <div className={styles.filterActions}>
      <button type="button" className="secondary" onClick={clearFilters}>Clear filters</button>
      <button type="submit" className="primary">Apply filters</button>
     </div>
    </div>
    <button type="button" className={styles.more} aria-expanded={more} onClick={()=>setMore(!more)}>More filters{advancedCount>0?' ('+advancedCount+')':''}<ChevronDown size={15}/></button>
    {more&&<div className={styles.advanced}>
     {draft.workCategory!=='non-project'&&<SearchPicker label="Client" compact pageSize={50} placeholder="Search clients…" options={[{id:'',name:'All clients'},...data.companies.map(p=>({id:p.id,name:p.name}))]} selectedIds={[draft.company]} onPick={company=>setDraft(current=>withProjects({...current,company},current.project.filter(id=>!company||data.projects.some(p=>p.id===id&&p.company_id===company))))}/>}
     {!isLeave&&<>
      <label>Non-project activity<select value={draft.activityCode} disabled={draft.workCategory==='project'} onChange={event=>setDraft(current=>({...current,activityCode:event.target.value,...(event.target.value?{workCategory:'non-project',project:[],company:''}:{})}))}>
       <option value="">All non-project activities</option>{INTERNAL_ACTIVITIES.map(activity=><option key={activity.code} value={activity.code}>{activity.name}</option>)}
      </select></label>
      <label>Work location<select value={draft.workLocation} onChange={event=>setDraft({...draft,workLocation:event.target.value})}><option value="">All locations</option>{workLocations.map(location=><option key={location}>{location}</option>)}</select></label>
     </>}
     {hasNovember&&<label>Data source<select value={draft.source} onChange={e=>setDraft({...draft,source:e.target.value,employee:[]})}><option value="">All portal records</option><option value="november-2026">November 2026 test data</option></select></label>}
     {isLeave&&<>
      <label>Leave type<select value={draft.leaveType} onChange={event=>setDraft({...draft,leaveType:event.target.value})}>
       <option value="">All leave types</option>{data.leaveTypes.map(type=><option key={type.id} value={type.id}>{type.name}{type.active?'':' (inactive)'}</option>)}
      </select></label>
      <label>Request status<select value={draft.status} onChange={event=>setDraft({...draft,status:event.target.value})}>
       <option value="">All statuses</option>{leaveStates.map(state=><option key={state}>{state}</option>)}
      </select></label>
     </>}
    </div>}
   </div>
  </form></details>
  {resolved===null&&<p className={styles.error} role="alert">This selection was saved in another tab. Choose your report filters and apply them here.</p>}
  {busy&&<div className={styles.loading} role="status"><LoaderCircle size={18}/>Loading report…</div>}
  {error&&<div role="alert" className={styles.error}>{error} <button type="button" onClick={()=>setRefresh(v=>v+1)}>Try again</button></div>}
  {report&&loaded&&(report.kind==='leave'?<LeaveCharts report={report} replay={loaded.refresh}/>:<ReportCharts report={report} colors={projectColors} replay={loaded.refresh}/>)}
  <ReportDetailsTable report={loaded?.view===view&&report?report:null} kind={kind} projectColors={projectColors} busy={busy} view={view} sort={sort} direction={direction} pageSize={pageSize}
   onSort={(reportSort,reportOrder)=>setPortalOptions({reportSort,reportOrder,reportPage:'1'})}
   onView={id=>setPortalOptions({reportRows:id,reportPage:'1',reportSort:tableSort(id,null),reportOrder:id==='members'?'asc':'desc'})}
   onPage={next=>setPortalOptions({reportPage:String(next)})} onSize={n=>setPortalOptions({reportSize:String(n),reportPage:'1'})} onDrill={drill}/>
  {isLeave&&<WorkforceChecks refresh={refresh}/>}
 </section>;
}

function WorkforceChecks({refresh}:{refresh:number}){
 const [open,setOpen]=useState(false),[result,setResult]=useState<Awaited<ReturnType<typeof managementOverview>>|null>(null),[error,setError]=useState('');
 useEffect(()=>{
  if(!open)return;
  const controller=new AbortController();
  setError('');setResult(null);
  readJson<Awaited<ReturnType<typeof managementOverview>>>('/api/overview',controller.signal).then(data=>{if(!controller.signal.aborted)setResult(data)})
   .catch(e=>{if(!controller.signal.aborted)setError(e.message)});
  return ()=>controller.abort();
 },[open,refresh]);
 return <details className={styles.checks} onToggle={e=>setOpen(e.currentTarget.open)}><summary>Workforce setup &amp; approval activity</summary>
  {open&&(error?<p role="alert">{error}</p>:!result?<p role="status">Loading workforce activity…</p>:<>
   <p>{result.counts.employees} active employees · {result.counts.projects} active projects · {result.counts.pending_leaves} pending leave requests</p>
   <h3>Setup findings</h3>{result.findings.length?<ul>{result.findings.map(r=><li key={r.id}><strong>{r.display_name}</strong> · {r.finding}</li>)}</ul>:<p>All active employees have reporting relationships and current assignments.</p>}
   <h3>Recent approval automation runs</h3>{result.automation.length?<ul>{result.automation.map(r=><li key={r.id}>{new Date(r.started_at).toLocaleString()} · {r.processed} approved · {r.failed} deferred · {r.message}</li>)}</ul>:<p>No automation runs yet.</p>}
  </>)}
 </details>;
}
