'use client';

import {useEffect,useMemo,useRef,useState,type CSSProperties} from 'react';
import {useSearchParams} from 'next/navigation';
import {ArrowRight,CalendarCheck,CalendarDays,CalendarMinus,ChevronLeft,ChevronRight,Clock3,Rows3} from 'lucide-react';
import {liveObservation,monthBounds,rangeDates,utcDate,validKey,type EffortSnapshot} from '../../domain/effort-observation';
import DatePicker from './DatePicker';
import {setPortalOptions} from './location';
import {EffortCharts,EffortMetric,type EffortChartData,type EffortTrend} from './ReportCharts';
import {employeeChartColors,identityColor} from './report-colors';
import SearchPicker from './SearchPicker';
import {dateLabel,type Workspace} from './types';
import {Empty,Modal} from './ui';
import styles from './EmployeeTimeReport.module.css';
import './time-dashboard.css';

const monthFormat=new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
const hoursFormat=new Intl.NumberFormat('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
const hours=(value:number)=>hoursFormat.format(value);
const monthLabel=(month:string)=>monthFormat.format(utcDate(month+'-01'));
const adjacentMonth=(month:string,step:number)=>{
 const date=utcDate(month+'-01');
 date.setUTCMonth(date.getUTCMonth()+step);
 return date.toISOString().slice(0,7);
};
const weekdays=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const dayLabels={filled:'Hours recorded',missing:'No entry',off:'Day off',unassigned:'No assignment',future:'Upcoming',leave:'On leave'} as const;
const emptySnapshot:EffortSnapshot={entries:[],leave:[]};

export default function TimeDashboard({data,today,fillTimesheet}:{data:Workspace;today:string;fillTimesheet:(date?:string)=>void}){
 const [snapshot,setSnapshot]=useState<EffortSnapshot|null>(null);
 const [error,setError]=useState('');
 const [attempt,setAttempt]=useState(0);
 const [dayOpen,setDayOpen]=useState(false);
 const [gapsOpen,setGapsOpen]=useState(false);
 const [jump,setJump]=useState(today);
 const calendar=useRef<HTMLElement>(null);
 const search=useSearchParams();
 useEffect(()=>{
  const controller=new AbortController();
  setError('');
  fetch('/api/efforts',{cache:'no-store',signal:controller.signal}).then(async response=>{
   const result=await response.json();
   if(!response.ok)throw new Error(result.error||'Unable to load your time report.');
   if(!controller.signal.aborted)setSnapshot(result);
  }).catch(cause=>{
   if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:'Unable to load your time report.');
  });
  return ()=>controller.abort();
 },[data,attempt]);

 const {PROJECTS,observeDay,observeRange}=useMemo(()=>liveObservation(data,snapshot??emptySnapshot,today),[data,snapshot,today]);
 const colors=useMemo(()=>employeeChartColors(data.projects),[data.projects]);
 const project=PROJECTS.find(item=>item.id===search.get('effortProject'));
 const projects=project?[project]:PROJECTS;
 const projectOptions=PROJECTS.map(({id,name,company})=>({id,name,detail:company!==name?company:undefined}))
  .sort((a,b)=>a.name.localeCompare(b.name));
 const projectLabel=project?.name??'All projects';
 const storedMonth=search.get('effortMonth')??'';
 const custom=search.get('effortPeriod')==='custom';
 const customFrom=search.get('effortFrom')??'';
 const customTo=search.get('effortTo')??'';
 const candidateMonth=monthBounds(storedMonth).from?storedMonth:today.slice(0,7);
 const from=custom&&validKey(customFrom)?customFrom:monthBounds(candidateMonth).from;
 const to=custom&&validKey(customTo)?customTo:monthBounds(candidateMonth).to;
 const validRange=to>=from&&(+utcDate(to)-+utcDate(from))<366*86400000;
 const month=custom&&(candidateMonth<from.slice(0,7)||candidateMonth>to.slice(0,7))?from.slice(0,7):candidateMonth;
 const selected=search.get('effortDate')??today;
 const bounds=monthBounds(month);
 const visiblePeriod=custom?dateLabel(from)+' – '+dateLabel(to):monthLabel(month);
 const period=observeRange(projects,validRange?from:'',to,!project);
 const grouped=projects.map(item=>({item,totals:observeRange([item],validRange?from:'',to,false)}))
  .sort((a,b)=>b.totals.captured-a.totals.captured||a.item.name.localeCompare(b.item.name));
 const recordedProjects=grouped.filter(row=>row.totals.entries>0);
 const byProject=recordedProjects.map(({item,totals})=>({id:item.id,name:item.name,hours:totals.captured}));
 const daily=period.days.length<=62;
 const bucketFor=(date:string)=>daily?date:date.slice(0,7)+'-01';
 const periods=[...new Set(period.days.map(day=>bucketFor(day.date)))];
 const trend:EffortTrend={
  dates:periods,
  unit:daily?'day':'month',
  series:recordedProjects.map(({item,totals})=>{
   const hours=new Map<string,number>();
   for(const day of totals.days){
    const bucket=bucketFor(day.date);
    hours.set(bucket,(hours.get(bucket)??0)+day.captured);
   }
   return {id:item.id,name:item.name,color:colors.trend.get(item.id)??identityColor(item.id),hours:periods.map(date=>hours.get(date)??0)};
  }),
 };
 const chartReport:EffortChartData={
  from,to,byProject,summary:{hours:period.captured,projectCount:byProject.length},
 };
 const days=rangeDates(bounds.from,bounds.to).map(date=>observeDay(projects,date,!project));
 const leading=(utcDate(bounds.from).getUTCDay()+6)%7;
 const selectedDay=dayOpen&&validKey(selected)?observeDay(projects,selected,!project):null;
 const selectedProjects=selectedDay?projects.map(item=>({name:item.name,id:item.id,hours:observeDay([item],selected,false).captured})).filter(item=>item.hours>0):[];

 function chooseMonth(next:string){setPortalOptions({effortMonth:next,effortDate:null})}
 function openDate(date:string){
  if(!validKey(date))return;
  setPortalOptions({effortDate:date,effortMonth:date.slice(0,7),...(custom&&(date<from||date>to)?{effortPeriod:null}:{})});
  setGapsOpen(false);
  setDayOpen(true);
 }
 function choosePeriod(value:string){
  setPortalOptions(value==='custom'?{effortPeriod:'custom',effortFrom:from,effortTo:to}:{effortPeriod:null});
 }
 return <section className={'time-dashboard '+styles.page}>
  <header className="td-heading">
   <div><h1>My time report</h1><p>Review your recorded hours by project and date.</p></div>
   <button type="button" className="primary" onClick={()=>fillTimesheet(today)}><Clock3 size={18}/>Fill timesheet</button>
  </header>
  <section className={styles.filters} aria-label="My time report filters">
   <SearchPicker label="Project" compact options={[{id:'all',name:'All projects'},...projectOptions]}
    placeholder="Search projects…" selectedIds={[project?.id??'all']} selectionLabel={projectLabel}
    onPick={id=>setPortalOptions({effortProject:id==='all'?null:id})}/>
   <label className={styles.periodSelect}>Reporting period
    <select value={custom?'custom':'month'} onChange={event=>choosePeriod(event.target.value)}>
     <option value="month">Month</option><option value="custom">Custom dates</option>
    </select>
   </label>
   {custom?<div className={styles.dateRange}>
    <DatePicker label="From" showLabel required today={today} value={from}
     onChange={date=>setPortalOptions({effortFrom:date,effortTo:date>to?date:to,effortMonth:date.slice(0,7),effortDate:null})}/>
    <DatePicker label="To" showLabel required today={today} min={from} value={to}
     onChange={date=>setPortalOptions({effortTo:date,effortDate:null})}/>
   </div>:<DatePicker mode="month" label="Month" showLabel required today={today} value={month}
    min="2020-01" max="2099-12" onChange={chooseMonth}/>}
  </section>
  {error?<div className={styles.feedback} role="alert">{error}<button type="button" className="text-button" onClick={()=>setAttempt(count=>count+1)}>Retry</button></div>:
   !snapshot?<div className={styles.feedback} role="status">Loading your recorded hours…</div>:
   !validRange?<div className={styles.feedback} role="alert">Choose a date range of up to one year.</div>:<>
   <EffortCharts key={(project?.id??'all')+from+to} report={chartReport} trend={trend} colors={colors.bars} shareColors={colors.share} metrics={<>
    <EffortMetric icon={Clock3} color="#7550d4" label="Recorded hours" value={hours(period.captured)} unit="h" detail={visiblePeriod}/>
    <EffortMetric icon={CalendarCheck} color="#168269" label="Days with hours" value={String(period.filled.length)} detail={projectLabel}/>
    <EffortMetric icon={Rows3} color="#3478bb" label="Time entries" value={String(period.entries)} detail="Saved in the selected period"/>
    <EffortMetric icon={CalendarMinus} color="#b04b65" label="Days without entries" value={String(period.missing.length)} detail={project?'Scheduled days for this project':'Scheduled days through today'}/>
   </>}/>
   <section className={'td-card '+styles.calendarCard} ref={calendar} aria-label="Personal effort calendar">
    <header className="td-card-header"><div><h2>Effort calendar</h2><p>{projectLabel} · {monthLabel(month)}</p></div>
     {period.missing.length>0&&<button type="button" className="secondary" onClick={()=>setGapsOpen(true)}>View dates without entries</button>}
    </header>
    <div className={styles.calendarBody}>
     <div className={styles.calendarControls}>
      <div className="td-month-switch">
       <button type="button" className="icon-button" aria-label="Previous effort month"
        disabled={custom?month<=from.slice(0,7):month<='2020-01'} onClick={()=>chooseMonth(adjacentMonth(month,-1))}><ChevronLeft size={19}/></button>
       <DatePicker mode="month" label="Effort calendar month" today={today} value={month} required
        min={custom?from.slice(0,7):'2020-01'} max={custom?to.slice(0,7):'2099-12'} onChange={chooseMonth}/>
       <button type="button" className="icon-button" aria-label="Next effort month"
        disabled={custom?month>=to.slice(0,7):month>='2099-12'} onClick={()=>chooseMonth(adjacentMonth(month,1))}><ChevronRight size={19}/></button>
      </div>
      <details className="td-jump"><summary>Find a date</summary>
       <form onSubmit={event=>{event.preventDefault();openDate(jump)}}>
        <DatePicker label="Jump to effort date" today={today} value={jump} required onChange={setJump}/>
        <button type="submit" className="secondary">Go</button>
       </form>
      </details>
     </div>
     <div className="td-calendar-grid">
      {weekdays.map(day=><span className="td-weekday" key={day}>{day}</span>)}
      {Array.from({length:leading},(_,index)=><span key={index}/>)}
      {days.map(day=>{
       const outside=custom&&(day.date<from||day.date>to);
       const caption=outside?'—':day.state==='filled'?hours(day.captured)+' h':dayLabels[day.state];
       return <button type="button" key={day.date} className={'td-calendar-day '+(outside?'off':day.state)+(selected===day.date&&!outside?' selected':'')}
        disabled={outside} aria-label={dateLabel(day.date)+' — '+(outside?'Outside the reporting period':caption)}
        aria-pressed={selected===day.date&&!outside} onClick={()=>openDate(day.date)}>
        <strong>{Number(day.date.slice(-2))}</strong><span>{caption}</span>
       </button>;
      })}
     </div>
     <div className={styles.legend}>
      <span><i className="filled"/>Hours recorded</span><span><i className="missing"/>No entry</span><span><i className="leave"/>On leave</span><span><i/>Day off or upcoming</span>
     </div>
    </div>
   </section>
   <section className="td-card" aria-label="Personal project summary">
    <header className="td-card-header"><div><h2>Project breakdown</h2><p>{visiblePeriod}</p></div></header>
    {grouped.length?<div className="td-table-scroll"><table className={'portal-data-table '+styles.table}>
     <thead><tr><th scope="col">Company</th><th scope="col">Project / activity</th><th scope="col">Recorded hours</th><th scope="col">Days with hours</th><th scope="col">Last entry in period</th></tr></thead>
     <tbody>{grouped.map(({item,totals})=><tr key={item.id}>
      <td>{item.company||'—'}</td>
      <td><span className={styles.projectPill} style={{'--project-color':colors.bars.get(item.id)??identityColor(item.id)} as CSSProperties}>{item.name}</span>
       {item.id==='internal'&&<small>Work outside assigned projects</small>}</td>
      <td><strong>{hours(totals.captured)} h</strong></td><td>{totals.filled.length}</td><td>{totals.lastFilled?dateLabel(totals.lastFilled):'—'}</td>
     </tr>)}</tbody>
    </table></div>:<Empty title="No projects to show">Assigned projects and internal activities will appear here.</Empty>}
   </section>
  </>}
  {selectedDay&&<Modal title={dateLabel(selectedDay.date)} close={()=>setDayOpen(false)}>
   <div className="td-dialog">
    <span className={styles.dayStatus+' td-state-label '+selectedDay.state}>{dayLabels[selectedDay.state]}</span>
    <h3>{hours(selectedDay.captured)} <span>hours recorded</span></h3>
    {selectedProjects.map(item=><div className="td-dialog-project" key={item.id}><strong>{item.name}</strong><span>{hours(item.hours)} h</span></div>)}
    {selectedDay.date<=today&&<button type="button" className="primary" onClick={()=>fillTimesheet(selectedDay.date)}>Open timesheet <ArrowRight size={16}/></button>}
   </div>
  </Modal>}
  {gapsOpen&&<Modal title="Scheduled days without entries" close={()=>setGapsOpen(false)}>
   <div className="td-dialog td-gaps-dialog"><p>{projectLabel} · {visiblePeriod}</p>
    <div className="td-gap-list">{period.missing.map(day=><button type="button" key={day.date} onClick={()=>{
     openDate(day.date);
     calendar.current?.scrollIntoView({block:'start'});
    }}><span className="td-gap-icon"><CalendarDays size={20}/></span><span className="td-gap-copy"><strong>{dateLabel(day.date)}</strong><small>No hours recorded</small></span><span className="td-gap-arrow"><ArrowRight size={15}/></span></button>)}</div>
   </div>
  </Modal>}
 </section>;
}
