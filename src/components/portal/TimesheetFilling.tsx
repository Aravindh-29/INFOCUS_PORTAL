'use client';
import {acceptsHourInput,formatHourInput} from '../../domain/hour-input';
import DatePicker from './DatePicker';
import {useEffect,useId,useState} from 'react';
import {ChevronLeft,ChevronRight,ChevronDown,Save} from 'lucide-react';
import {INTERNAL_ACTIVITIES} from '../../domain/time-activities';
import {weekDates} from '../../domain/rules';
import {scheduleLabel} from '../../domain/policy';
import {dateLabel,key} from './types';
import type {Workspace,Sheet} from './types';
import './timesheet-filling.css';
type Props={data:Workspace;today:string;sheet:Sheet|null;week:string;selectedDate:string;values:Record<string,string>;locations:Record<string,string>;rows:string[];editable:boolean;loading:boolean;saving:boolean;dirty:boolean;error:string;changeWeek:(date:string)=>void;shiftWeek:(n:number)=>void;reload:()=>void;setRows:(rows:string[])=>void;setValue:(id:string,date:string,value:string)=>void;setLocation:(date:string,value:string)=>void;save:()=>void};
export default function TimesheetFilling(p:Props){
 const [editingDays,setEditingDays]=useState<Record<string,boolean>>({});
 useEffect(()=>{setEditingDays({})},[p.week,p.sheet?.sheet.id,p.sheet?.sheet.version,p.editable]);
 const [expanded,setExpanded]=useState({Project:false,Training:false,'Non-project':false});
 const companyLabelId=useId();
 const days=p.sheet?.days||weekDates(p.week);
 const assignments=new Map(p.sheet?.assignments.map(assignment=>[assignment.id,assignment]));
 const projectIds=new Set([
  ...[...assignments.values()].filter(assignment=>assignment.project_active||p.rows.includes(assignment.id)).map(assignment=>assignment.id),
  ...p.rows.filter(id=>!id.startsWith('internal:')),
 ]);
 const companies=new Map<string,{id:string;name:string}[]>();
 for(const id of projectIds){
  const assignment=assignments.get(id);
  const company=assignment?.company_name||'No client company';
  const projects=companies.get(company)??[];
  projects.push({id,name:assignment?.name||assignment?.project_name||'Project'});
  companies.set(company,projects);
 }
 const projectRows=[...companies.values()].flatMap(projects=>projects.map(project=>project.id));
 const dayHours=(date:string)=>p.rows.reduce((n,id)=>n+(Number(p.values[id+date])||0),0);
 const sections=['Project','Training','Non-project'] as const;
 const groupHours=(group:string,date:string)=>(group==='Project'?projectRows:INTERNAL_ACTIVITIES.filter(a=>a.group===group).map(a=>'internal:'+a.code)).reduce((n,id)=>n+(Number(p.values[id+date])||0),0);
 const approvedLeave=p.sheet?.leave.filter(leave=>leave.status==='Approved')??[];
 const leaveUnitsByDay=new Map(days.map(date=>[date,approvedLeave.reduce((units,leave)=>
  key(leave.starts_on)<=date&&date<=key(leave.ends_on)?units+(leave.half_day?1:2):units,0)]));
 const isWorkingDay=(date:string)=>p.data.policy.working_days.includes(new Date(date+'T12:00:00Z').getUTCDay());
 function dayLock(date:string){
  if((leaveUnitsByDay.get(date)??0)>=2)return 'Hours are locked for approved full-day leave.';
  if(date>p.today)return 'Available on '+dateLabel(date);
  if(!p.data.policy.weekend_entry_enabled&&!isWorkingDay(date))return 'Time entry is disabled for this non-working day.';
 }
 const canEditDay=(date:string)=>p.editable&&!p.loading&&!p.saving&&!dayLock(date);
 function projectLock(id:string,date:string){
  const assignment=assignments.get(id);
  if(!assignment)return 'No assignment for this date.';
  if(date<key(assignment.starts_on))return 'Project assignment starts on '+dateLabel(assignment.starts_on);
  if(assignment.ends_on&&date>key(assignment.ends_on))return 'Project assignment ended on '+dateLabel(assignment.ends_on);
  if(assignment.entry_cutoff&&date>=assignment.entry_cutoff&&!p.sheet?.entries.some(entry=>entry.assignment_id===id&&key(entry.work_date)===date))return 'Project assignment is closed for this date.';
 }
 function editDay(date:string){
  if(!canEditDay(date))return;
  const editing=editingDays[p.week+date];
  if(!editing){
   if(!projectRows.some(id=>!projectLock(id,date))){
    setExpanded(current=>({...current,Training:true,'Non-project':true}));
   }else if(!Object.values(expanded).some(Boolean)){
    setExpanded({Project:true,Training:true,'Non-project':true});
   }
  }
  setEditingDays(current=>({...current,[p.week+date]:!editing}));
 }
 function toggle(group:typeof sections[number]){setExpanded({...expanded,[group]:!expanded[group]})}
 function input(id:string,date:string){const a=assignments.get(id),internal=id.startsWith('internal:'),name=internal?INTERNAL_ACTIVITIES.find(a=>'internal:'+a.code===id)?.name:a?.name||a?.project_name||'Project';
 const reason=dayLock(date)||(internal?undefined:projectLock(id,date));
 return <div className="tf-hour-row" key={id} title={reason}><input type="text" inputMode="decimal" aria-label={`${name} hours ${date}`} value={p.values[id+date]||''} placeholder="0.00" disabled={!canEditDay(date)||!editingDays[p.week+date]||!!reason} onBlur={e=>{const formatted=formatHourInput(e.target.value);if(formatted!==e.target.value)p.setValue(id,date,formatted)}} onChange={e=>{if(!acceptsHourInput(e.target.value))return;if(!p.rows.includes(id))p.setRows([...p.rows,id]);p.setValue(id,date,e.target.value)}}/></div>}
 return <section className="tf-page"><header className="tf-page-header"><h1>Timesheet management</h1><div className="tf-week-picker"><button className="icon-button" aria-label="Previous week" onClick={()=>p.shiftWeek(-7)}><ChevronLeft size={19}/></button><strong>{dateLabel(days[0])} – {dateLabel(days[6])}</strong><button className="icon-button" aria-label="Next week" onClick={()=>p.shiftWeek(7)}><ChevronRight size={19}/></button><DatePicker label="Choose timesheet week" today={p.today} value={p.week} required onChange={p.changeWeek}/></div></header>
 {p.error&&<p className="tf-error" role="alert">{p.error} <button onClick={p.reload}>Reload week</button></p>}
 {p.loading&&<p role="status" className="tf-message">Loading your week…</p>}
 {!p.loading&&p.sheet&&!p.editable&&<p className="tf-message">Read-only view of this employee’s saved hours.</p>}
 <div className="tf-board-scroll"><div className="tf-board"><aside className="tf-options tf-white-card"><div className="tf-options-head"><div className="tf-head-intro"><h2>Effort options</h2><span>{dateLabel(days[0])} – {dateLabel(days[6])}</span></div><div className="tf-label-total"><strong>Total time</strong></div><div className="tf-label-location"><strong>Work location</strong></div></div>
 {sections.map(group=><div key={group}>
  <button className="tf-group-title" aria-controls={'tf-activities-'+group} onClick={()=>toggle(group)} aria-expanded={expanded[group]}><span>{group}</span><ChevronDown size={16} className={expanded[group]?'expanded':''}/></button>
  {expanded[group]&&<div id={'tf-activities-'+group} className="tf-group-activities">
   {group==='Project'?(companies.size?[...companies].map(([company,projects],index)=>{
    const labelId=companyLabelId+index;
    return <div className="tf-company-branch" key={company}>
     <strong id={labelId} className="tf-company-name" title={company}>{company}</strong>
     <ul aria-labelledby={labelId}>
      {projects.map(project=><li className="tf-activity-name tf-project-label" key={project.id}>
       <span className="tf-project-branch" aria-hidden="true"/>
       <strong className="tf-project-name" title={project.name}>{project.name}</strong>
      </li>)}
     </ul>
    </div>;
   }):<div className="tf-empty-project">No projects assigned this week</div>):
    INTERNAL_ACTIVITIES.filter(a=>a.group===group).map(a=><div className="tf-activity-name" key={a.code}><span>{a.name}</span></div>)}
  </div>}
 </div>)}
 <div className="tf-edit-spacer" aria-hidden="true"/><div className="tf-total-row">Total efforts</div></aside>
 {days.map(date=>{
  const future=date>p.today, total=dayHours(date), leaveUnits=leaveUnitsByDay.get(date)??0;
  const fullLeave=leaveUnits>=2, halfLeave=leaveUnits===1;
  const holiday=p.sheet?.holidays.find(h=>key(h.day)===date);
  const workingDay=isWorkingDay(date);
  const state=future?'off':total>0?'filled':!workingDay||holiday||fullLeave?'off':'missing';
  const status=fullLeave?'Leave':future?'Upcoming':total>0?'Filled':holiday?.name||(!workingDay?'No effort entered':'Not filled');
  const schedule=fullLeave?'Approved full-day leave':halfLeave?'Approved half-day leave':!workingDay?(p.data.policy.weekend_entry_enabled?'Optional effort':'Non-working day'):holiday?.name||scheduleLabel(p.data.policy);
  const editing=!!editingDays[p.week+date]&&canEditDay(date);
  const lock=dayLock(date);
  return <article className={'tf-day tf-white-card '+state+(leaveUnits?' tf-leave':'')+(future?' tf-future':'')+(date===p.selectedDate?' tf-selected':'')} key={date} aria-label={dateLabel(date)+' — '+(halfLeave?'Half-day leave · ':'')+status}>
   <header className="tf-day-head">
    <div className="tf-day-intro"><strong>{new Date(date+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'short',timeZone:'UTC'})}</strong><span>{dateLabel(date)}</span><small>{schedule}</small></div>
    <div className="tf-day-total"><strong>{total.toFixed(2)}</strong><span>{status}</span></div>
    <div className="tf-day-location"><select aria-label={'Work location '+date} disabled={!editing} value={p.locations[date]||p.data.policy.default_location} onChange={e=>p.setLocation(date,e.target.value)}>{['Office','Home','Client office'].map(l=><option key={l}>{l}</option>)}</select></div>
   </header>
   {sections.map(group=><div key={group}><div className={'tf-day-group'+(expanded[group]?' expanded':'')} aria-label={`${group} total ${date}`}><span>{groupHours(group,date).toFixed(2)}</span></div>{expanded[group]&&<>{group==='Project'?(projectRows.length?projectRows.map(id=>input(id,date)):<div className="tf-hour-row tf-no-project">—</div>):INTERNAL_ACTIVITIES.filter(a=>a.group===group).map(a=>input('internal:'+a.code,date))}</>}</div>)}
   <div className="tf-day-edit" title={lock}>
    <button type="button" aria-label={fullLeave?'Approved leave, time entry locked '+date:(editing?'Done editing ':'Edit effort ')+date} aria-pressed={editing} disabled={!canEditDay(date)} onClick={()=>editDay(date)}>{fullLeave?'On leave':editing?'Done':'Edit effort'}</button>
   </div>
   <footer className="tf-total-row"><strong>{total.toFixed(2)}</strong></footer>
  </article>;
 })}</div></div>
 <footer className="tf-footer"><div className="tf-legend"><span><i className="filled"/>Efforts filled</span><span><i className="missing"/>Efforts incomplete</span><span><i className="tf-leave"/>Approved leave</span><span><i className="off"/>Optional / holiday</span></div><div className="tf-save-actions"><span role="status">{p.saving?'Saving…':p.dirty?'Unsaved changes':p.sheet?.sheet.id?'Saved':'Enter decimal hours, up to 24 hours per day'}</span>{p.editable&&<button className="primary" disabled={p.saving||p.loading||!p.dirty} onClick={p.save}><Save size={17}/>Save hours</button>}</div></footer></section>;
}










