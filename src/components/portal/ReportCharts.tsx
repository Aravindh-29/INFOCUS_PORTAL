'use client';

import {useEffect,useId,useMemo,useRef,useState,type CSSProperties,type KeyboardEvent,type ReactNode} from 'react';
import {Activity,CalendarCheck,CalendarDays,ChartColumn,Clock3,Rows3,UsersRound,type LucideIcon} from 'lucide-react';
import {identityColor,reportProjectColors} from './report-colors';
import type {Kind,TableChartGroup} from '../../domain/report-table';
import type {Workspace} from './types';
import type {leaveReports} from '../../server/leave-reports';
import styles from './ReportCharts.module.css';

type Bucket={date:string;hours:number};
type Group={id:string;name:string;hours:number};
type Grain='day'|'month'|'year';
export type EffortTrend={
 dates:string[];
 series:{id:string;name:string;color:string;hours:number[]}[];
 unit:Grain;
};
export type EffortChartData={
 from:string;to:string;
 byProject:Group[];
 summary:{hours:number;projectCount:number};
};
type ChartReport=EffortChartData & {trend:Bucket[];trendByProject:{id:string;name:string;points:Bucket[]}[];trendUnit:Grain;summary:{entries:number;employeeCount:number}};

const counts=new Intl.NumberFormat('en-GB');
const hours=new Intl.NumberFormat('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
const axisNumbers=new Intl.NumberFormat('en-GB',{notation:'compact',maximumFractionDigits:2});
const percentages=new Intl.NumberFormat('en-GB',{maximumFractionDigits:1});
const shares=new Intl.NumberFormat('en-GB',{style:'percent',minimumFractionDigits:1,maximumFractionDigits:1});
const dates=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const shortDates=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
const months=new Intl.DateTimeFormat('en-GB',{month:'short',year:'numeric',timeZone:'UTC'});
const chartLabels={
  time:{unit:'h',bar:'Hours by project',share:'Share of hours by project',trend:'Effort over time',total:'Total hours',
   measure:'Recorded hours',empty:'No recorded hours for this selection.',other:'Other projects and activities'},
  leave:{unit:'days',bar:'Days by leave type',share:'Share of leave days by status',trend:'Leave over time',total:'Days in period',
   measure:'Days in period',empty:'No leave days for this selection.',other:'Other leave statuses'},
 };
 type ChartLabels=typeof chartLabels.time;
 const amount=(value:number,labels:ChartLabels)=>hours.format(value)+' '+labels.unit;
const pct=(part:number,total:number)=>total?percentages.format(100*part/total)+'%':'—';
const utcDate=(iso:string)=>new Date(iso.slice(0,10)+'T00:00:00Z');

function useChartEntrance<T extends HTMLElement>(){
 const element=useRef<T>(null);
 useEffect(()=>{
  const chart=element.current;
  if(!chart)return;
  if(!('IntersectionObserver' in window)){
   chart.dataset.visible='true';
   return;
  }
  const observer=new IntersectionObserver(([entry])=>{
   if(entry.isIntersecting){
    chart.dataset.visible='true';
    observer.disconnect();
   }
  },{threshold:.08});
  observer.observe(chart);
  return ()=>observer.disconnect();
 },[]);
 return element;
}

function periodLabel(iso:string,unit:Grain,abbreviated=false){
 if(unit==='year')return iso.slice(0,4);
 if(unit==='month')return months.format(utcDate(iso));
 return (abbreviated?shortDates:dates).format(utcDate(iso));
}

export function EffortMetric({icon:Icon,color,label,value,unit,detail}:{icon:LucideIcon;color:string;label:string;value:string;unit?:string;detail:string}){
 return <div className={styles.metric} style={{'--metric-color':color} as CSSProperties}>
  <div className={styles.metricLabel}><span className={styles.metricIcon}><Icon aria-hidden="true" size={19}/></span>{label}</div>
  <strong className={styles.metricValue}>{value}{unit&&<small>{unit}</small>}</strong>
  <span className={styles.metricDetail}>{detail}</span>
 </div>;
}

function axisStep(max:number){
 const raw=Math.max(max,0.01)/4;
 const base=10**Math.floor(Math.log10(raw));
 return ([1,2,2.5,5,10].find(n=>n>=raw/base)??10)*base;
}

function trendPath(values:number[]){
 const step=100/Math.max(1,values.length-1);
 const coord=(x:number,y:number)=>x.toFixed(2)+' '+y.toFixed(2);
 const slope=(index:number)=>{
  const before=values[index]-values[index-1];
  const after=values[index+1]-values[index];
  if(index===0)return after;
  if(index===values.length-1)return before;
  // Flatten peaks and troughs so smoothing never invents a higher or lower value.
  return before*after>0?2*before*after/(before+after):0;
 };
 return values.map((value,index)=>{
  const x=index*step;
  if(index===0)return 'M'+coord(x,value);
  return 'C'+coord(x-2*step/3,values[index-1]+slope(index-1)/3)+' '+
   coord(x-step/3,value-slope(index)/3)+' '+coord(x,value);
 }).join(' ');
}

function Trend({trend,from,to,labels}:{trend:EffortTrend;from:string;to:string;labels:ChartLabels}){
 const [index,setIndex]=useState<number|null>(null);
 const entrance=useChartEntrance<HTMLElement>();
 const {dates:periods,series,unit}=trend;
 const pointCount=periods.length;
 const x=(i:number)=>pointCount===1?50:100*i/(pointCount-1);
 const {peak,step,paths}=useMemo(()=>{
  const peak=series.reduce((max,line)=>line.hours.reduce((largest,hours)=>Math.max(largest,hours),max),0);
  const step=axisStep(peak);
  const paths=series.map(line=>trendPath(line.hours.map(hours=>100*(1-hours/(4*step)))));
  return {peak,step,paths};
 },[series]);
 const active=index!==null&&index<pointCount?index:null;
 const y=(value:number)=>100*(1-value/(4*step));
 function stepPoint(event:KeyboardEvent<HTMLDivElement>){
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  event.preventDefault();
  if(event.key==='Home')setIndex(0);
  else if(event.key==='End')setIndex(pointCount-1);
  else setIndex(i=>Math.min(pointCount-1,Math.max(0,(i??0)+(event.key==='ArrowRight'?1:-1))));
 }
 const labelCount=Math.min(pointCount,9);
 const ticks=Array.from({length:labelCount},(_,i)=>Math.round(i*(pointCount-1)/Math.max(labelCount-1,1)));
 const activeDescription=active===null?periodLabel(periods[0]??from,unit):
  [periodLabel(periods[active],unit),...series.map(line=>line.name+' '+amount(line.hours[active],labels))].join(', ');
 return <section ref={entrance} className={styles.panel} aria-label={labels.trend}>
  <header className={styles.chartHead}><div><h2>{labels.trend}</h2><p>{dates.format(utcDate(from))}{from!==to&&' – '+dates.format(utcDate(to))}</p></div>
   <span className={styles.frequency}>{({day:'Daily',month:'Monthly',year:'Yearly'})[unit]}</span>
  </header>
  {!peak?<div className={styles.empty}><Activity size={24} aria-hidden="true"/><span>{labels.empty}</span></div>:
   <>
   <div className={styles.chartGrid}>
    <div className={styles.yAxis} aria-hidden="true">{[4,3,2,1,0].map(n=><span key={n}>{axisNumbers.format(n*step)} {labels.unit}</span>)}</div>
    <div className={styles.plot} role="slider" aria-label={labels.trend} aria-valuemin={1} aria-valuemax={pointCount}
     aria-valuenow={active===null?1:active+1} aria-valuetext={activeDescription}
     tabIndex={0} onFocus={()=>setIndex(i=>i??0)} onBlur={()=>setIndex(null)} onKeyDown={stepPoint}
     onPointerMove={event=>{
      const bounds=event.currentTarget.getBoundingClientRect();
      setIndex(Math.min(pointCount-1,Math.max(0,Math.round((event.clientX-bounds.left)/bounds.width*(pointCount-1)))));
     }} onPointerLeave={event=>{if(event.currentTarget!==document.activeElement)setIndex(null)}}>
     <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className={styles.lines}>
      {[0,25,50,75,100].map(tick=><line key={tick} x1="0" x2="100" y1={tick} y2={tick} vectorEffect="non-scaling-stroke" stroke="#e7e5ef" strokeDasharray="3 4"/>)}
      {ticks.map(i=><line key={i} x1={x(i)} x2={x(i)} y1="0" y2="100" vectorEffect="non-scaling-stroke" stroke="#e7eaf3" strokeDasharray="3 4"/>)}
      <g className={styles.drawLine}>
       {series.map((line,i)=><path key={line.id} d={paths[i]} fill="none" stroke={line.color}
        strokeWidth="2"
        strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>)}
      </g>
     </svg>
     <div className={styles.trendDots+' '+styles.drawLine} aria-hidden="true">
      {series.map(line=>line.hours.map((value,i)=>
       <span key={line.id+':'+i} style={{left:x(i)+'%',top:y(value)+'%',borderColor:line.color}}/>))}
     </div>
     {active!==null&&<>
      <span className={styles.guide} style={{left:x(active)+'%'}}/>
      {series.filter(line=>line.hours[active]>0).map(line=>
       <span key={line.id} className={styles.marker} style={{left:x(active)+'%',top:y(line.hours[active])+'%','--series-color':line.color} as CSSProperties}/>)}
      <div className={styles.tip} style={{left:'clamp(0px, calc('+x(active)+'% '+(x(active)>50?'- var(--tip-width) - 8px':'+ 8px')+'), max(0px, 100% - var(--tip-width)))'}} aria-hidden="true">
       <b>{periodLabel(periods[active],unit)}</b>
       {series.map(line=><span key={line.id}><span className={styles.tipLabel}><i style={{background:line.color}}/>{line.name}</span><strong>{amount(line.hours[active],labels)}</strong></span>)}
      </div>
     </>}
    </div>
    <div className={styles.xAxis} aria-hidden="true">{ticks.map((i,tick)=><span key={i} data-key-tick={tick===0||tick===Math.floor(labelCount/2)||tick===labelCount-1} style={{left:x(i)+'%'}}>{periodLabel(periods[i],unit,true)}</span>)}</div>
   </div>
   <div className={styles.dotLegend}>{series.map(line=>
    <span key={line.id}><i aria-hidden="true" style={{background:line.color}}/>{line.name}</span>)}</div>
  </>}
 </section>;
}

function CategoryShare({total:sum,rows,colors,labels}:{total:number;rows:Group[];colors:Map<string,string>;labels:ChartLabels}){
 const mask=useId();
 const entrance=useChartEntrance<HTMLDivElement>();
 const [active,setActive]=useState<string|null>(null);
 const leading=rows.slice(0,5);
 const remaining=sum-leading.reduce((sum,project)=>sum+project.hours,0);
 const segments=leading.map(project=>({id:project.id,name:project.name,value:project.hours,color:colors.get(project.id)??identityColor(project.id)}));
 if(remaining>.0001)segments.push({id:'other-categories',name:labels.other,value:remaining,color:'rgb(192, 38, 211)'});
 const hasMultiple=segments.filter(item=>item.value>0).length>1;
 let start=0;
 const arcs=segments.map(item=>{
  const size=sum?100*item.value/sum:0;
  const offset=start;
  start+=size;
  const gap=hasMultiple?Math.min(.62,size*.18):0;
  return {...item,size,offset:offset+gap/2,length:Math.max(0,size-gap)};
 });
 const total=hours.format(sum);
 return <section className={styles.panel} aria-label={labels.share}>
  <header className={styles.chartHead}><div><h2>{labels.share}</h2></div></header>
  <div className={styles.breakdown}>
   <div ref={entrance} className={styles.ring} aria-hidden="true">
    <svg viewBox="0 0 180 180" onPointerLeave={()=>setActive(null)}>
     <defs><mask id={mask}><circle className={styles.sweep} cx="90" cy="90" r="68.5" fill="none" stroke="white" strokeWidth="31"
      pathLength="100" strokeDasharray="100 100" transform="rotate(-90 90 90)"/></mask></defs>
     <circle cx="90" cy="90" r="68.5" fill="none" stroke={sum?'white':'#e7edf4'} strokeWidth="27"/>
     <g mask={'url(#'+mask+')'}>{arcs.filter(a=>a.size>0).map(a=><circle key={a.id} className={styles.slice} cx="90" cy="90" r="68.5" fill="none" stroke={a.color} strokeWidth="27"
      onPointerEnter={()=>setActive(a.id)} opacity={active&&active!==a.id?0.36:1}
      pathLength="100" strokeDasharray={a.length+' '+(100-a.length)} strokeDashoffset={-a.offset} transform="rotate(-90 90 90)">
       <title>{a.name} · {amount(a.value,labels)} ({pct(a.value,sum)})</title>
      </circle>)}</g>
    </svg>
    <div><strong>{total.length>9?axisNumbers.format(sum):total}</strong><span>{labels.total}</span></div>
   </div>
   {!segments.length&&<p>{labels.empty}</p>}
   <ul className={styles.ringLegend}>{arcs.map(item=><li key={item.id} tabIndex={0} data-active={active===item.id}
    onFocus={()=>setActive(item.id)} onBlur={()=>setActive(null)} onPointerEnter={()=>setActive(item.id)} onPointerLeave={()=>setActive(null)}>
    <span><i style={{background:item.color}}/>{item.name}</span><span className={styles.legendValue}><strong>{amount(item.value,labels)}</strong> ({shares.format(sum?item.value/sum:0)})</span>
   </li>)}</ul>
  </div>
 </section>;
}

function CategoryBars({rows,colors,labels}:{rows:Group[];colors:Map<string,string>;labels:ChartLabels}){
 const entrance=useChartEntrance<HTMLDivElement>();
 const peak=Math.max(...rows.map(row=>row.hours));
 const step=axisStep(peak);
 const intervals=Math.ceil(peak/step);
 const ceiling=intervals*step;
 const ticks=Array.from({length:intervals+1},(_,i)=>(intervals-i)*step);
 return <div ref={entrance} className={styles.barScroll}>
  <div className={styles.barCanvas} style={{'--categories':rows.length,'--chart-min':(rows.length*88+52)+'px'} as CSSProperties}>
   <div className={styles.barAxis} aria-hidden="true">{ticks.map(tick=><span key={tick}>{axisNumbers.format(tick)} {labels.unit}</span>)}</div>
   <div className={styles.barPlot}>
    <div className={styles.gridlines} aria-hidden="true">{ticks.map(tick=><i key={tick}/>)}</div>
    <ol className={styles.columns}>{rows.map((row,i)=><li key={row.id} className={styles.column} tabIndex={0}
     aria-label={row.name+', '+amount(row.hours,labels)}>
     <div className={styles.barLevel} style={{height:100*row.hours/ceiling+'%',minHeight:row.hours>0?2:0}}>
      <strong aria-hidden="true">{row.hours>=1_000_000?axisNumbers.format(row.hours):hours.format(row.hours)}</strong>
      <span className={styles.bar} style={{background:colors.get(row.id)??identityColor(row.id),'--delay':i*35+'ms'} as CSSProperties}/>
     </div>
     <div className={styles.barTip} aria-hidden="true"><b>{row.name}</b><span>{labels.measure} <strong>{amount(row.hours,labels)}</strong></span></div>
    </li>)}</ol>
   </div>
   <div aria-hidden="true" className={styles.categoryLabels}>{rows.map(row=><span key={row.id} title={row.name}>{row.name}</span>)}</div>
  </div>
 </div>;
}

function CategoryChart({groups,count,colors,replay,labels}:{groups:Group[];count:number;colors:Map<string,string>;replay:number;labels:ChartLabels}){
 const rows=groups.slice(0,12);
 return <section className={styles.panel} aria-label={labels.bar}>
  <header className={styles.chartHead}><div><h2>{labels.bar}</h2><p>{labels.measure}{count>rows.length?' · Top '+rows.length+' of '+counts.format(count):''}</p></div>
  </header>
  {rows.some(row=>row.hours>0)?<CategoryBars key={replay} rows={rows} colors={colors} labels={labels}/>:<div className={styles.empty}><ChartColumn size={24} aria-hidden="true"/>{labels.empty}</div>}
 </section>;
}

export function TableReportCharts({kind,chart,data}:{kind:Kind;chart:{byEmployee:TableChartGroup[];share:TableChartGroup[];total:number};data:Workspace}){
 const time=kind==='time';
 const labels:ChartLabels=time?{...chartLabels.time,bar:'Hours by employee',share:'Share of hours by project'}:
  kind==='leave'?{...chartLabels.leave,bar:'Leave days by employee'}:
  {...chartLabels.leave,bar:'WFH request days by employee',share:'WFH request days by status',total:'Request days',measure:'Days in period',empty:'No WFH request days for this selection.',other:'Other statuses'};
 const employeeColors=useMemo(()=>reportProjectColors(data.people.map(person=>({id:person.id,name:person.display_name}))),[data.people]);
 const projectColors=useMemo(()=>reportProjectColors(data.projects),[data.projects]);
 const statusColors=new Map([['Approved','#168269'],['Pending','#d99019'],['Rejected','#cd4564'],['Declined','#cd4564'],['Cancelled','#64748b']]);
 const groups=(values:TableChartGroup[])=>values.map(({id,name,value})=>({id,name,hours:value}));
 return <div className={styles.dashboard} aria-label="Filtered report charts">
  <div className={styles.charts}>
   <CategoryChart key={JSON.stringify(chart.byEmployee)} groups={groups(chart.byEmployee)} count={chart.byEmployee.length} colors={employeeColors} replay={0} labels={labels}/>
   <CategoryShare key={JSON.stringify(chart.share)} total={chart.total} rows={groups(chart.share)} colors={time?projectColors:statusColors} labels={labels}/>
  </div>
 </div>;
}

export function ReportCharts({report,colors,replay=0}:{report:ChartReport;colors:Map<string,string>;replay?:number}){
 const s=report.summary;
 const periods=report.trend.map(point=>point.date);
 const trend:EffortTrend={
  dates:periods,unit:report.trendUnit,
  series:report.trendByProject.map(({id,name,points})=>{
   const byPeriod=new Map(points.map(point=>[point.date,point.hours]));
   return {id,name,color:colors.get(id)??identityColor(id),hours:periods.map(date=>byPeriod.get(date)??0)};
  }),
 };
 return <EffortCharts report={report} trend={trend} colors={colors} replay={replay} metrics={<>
  <EffortMetric icon={Clock3} color="#7550d4" label="Recorded hours" value={hours.format(s.hours)} unit="h" detail="Total time saved by employees"/>
  <EffortMetric icon={Rows3} color="#168269" label="Time entries" value={counts.format(s.entries)} detail="Saved entries for this selection"/>
  <EffortMetric icon={UsersRound} color="#3478bb" label="Employees with entries" value={counts.format(s.employeeCount)} detail="Employees with saved time"/>
  <EffortMetric icon={ChartColumn} color="#ad6a17" label="Projects and activities" value={counts.format(s.projectCount)} detail="Groups with recorded hours"/>
 </>}/>;
}

export function LeaveCharts({report,replay=0}:{report:Awaited<ReturnType<typeof leaveReports>>;replay?:number}){
 const {from,to,summary,byType,byStatus}=report;
 const colors=new Map(byType.map(type=>[type.id,identityColor(type.id)]));
 const statusColors=new Map([['Approved','#168269'],['Pending','#ad6a17'],['Declined','#c1375a'],['Cancelled','#64748b']]);
 const chartReport={from,to,byProject:byType.map(type=>({...type,hours:type.days})),summary:{hours:summary.days,projectCount:byType.length}};
 const trend:EffortTrend={dates:report.dates,unit:report.trendUnit,series:report.trendByType.map(type=>{
  const byPeriod=new Map(type.points.map(point=>[point.date,point.days]));
  return {id:type.id,name:type.name,color:colors.get(type.id)??identityColor(type.id),hours:report.dates.map(date=>byPeriod.get(date)??0)};
 })};
 return <EffortCharts report={chartReport} colors={colors} trend={trend} replay={replay} mode="leave"
  shareRows={byStatus.map(status=>({...status,hours:status.days}))} shareColors={statusColors} metrics={<>
  <EffortMetric icon={CalendarDays} color="#7550d4" label="Days in period" value={hours.format(summary.days)} detail="Working days covered by requests"/>
  <EffortMetric icon={Rows3} color="#3478bb" label="Leave requests" value={counts.format(summary.requests)} detail="Unique requests in this selection"/>
  <EffortMetric icon={UsersRound} color="#ad6a17" label="Employees with requests" value={counts.format(summary.employees)} detail="Employees in this selection"/>
  <EffortMetric icon={CalendarCheck} color="#168269" label="Approved days" value={hours.format(summary.approvedDays)} detail="Approved leave days in this period"/>
 </>}/>;
}

export function EffortCharts({report,trend,colors,metrics,replay=0,mode='time',shareRows=report.byProject,shareColors=colors}:{
 report:EffortChartData;trend:EffortTrend;colors:Map<string,string>;metrics:ReactNode;replay?:number;
 mode?:keyof typeof chartLabels;shareRows?:Group[];shareColors?:Map<string,string>;
}){
 const labels=chartLabels[mode];
 return <div className={styles.dashboard} data-dashboard={mode}>
  <div className={styles.metrics} aria-label={mode==='leave'?'Filtered leave totals':'Filtered effort totals'}>{metrics}</div>
  {mode==='leave'&&<CategoryRanking rows={report.byProject} colors={colors}/>}
  <div className={styles.charts}>
   <Trend key={replay} trend={trend} from={report.from} to={report.to} labels={labels}/>
   <CategoryShare key={replay} total={report.summary.hours} rows={shareRows} colors={shareColors} labels={labels}/>
  </div>
  {mode==='time'&&<CategoryChart groups={report.byProject} count={report.summary.projectCount} colors={colors} replay={replay} labels={labels}/>}
 </div>;
}

function CategoryRanking({rows,colors}:{rows:Group[];colors:Map<string,string>}) {
 const ranked=[...rows].sort((first,second)=>second.hours-first.hours);
 const peak=ranked[0]?.hours||1;
 return <section className={styles.panel} aria-label="Days by leave type">
  <header className={styles.chartHead}><h2>Days by leave type</h2></header>
  {ranked.length===0?<p className={styles.empty}>No leave days for this selection.</p>:
   <ol className="leave-ranking">{ranked.map(row=><li key={row.id}>
    <div><span>{row.name}</span><strong>{counts.format(row.hours)} {row.hours===1?'day':'days'}</strong></div>
    <div className="rank-track" aria-hidden="true"><i style={{width:(100*row.hours/peak)+'%',background:colors.get(row.id)}}/></div>
   </li>)}</ol>}
 </section>;
}
