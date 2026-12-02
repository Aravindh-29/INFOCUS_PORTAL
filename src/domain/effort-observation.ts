import type {Workspace} from '../components/portal/types';
import {localToday} from './policy.ts';
export const utcDate=(key:string)=>new Date(key+'T12:00:00Z');
export const validKey=(key:string)=>/^\d{4}-\d{2}-\d{2}$/.test(key)&&Number.isFinite(+utcDate(key))&&utcDate(key).toISOString().slice(0,10)===key;
export function rangeDates(from:string,to:string){if(!validKey(from)||!validKey(to)||from>to||+utcDate(to)-+utcDate(from)>3660*86400000)return [];return Array.from({length:Math.round((+utcDate(to)-+utcDate(from))/86400000)+1},(_,i)=>new Date(+utcDate(from)+i*86400000).toISOString().slice(0,10))}
export function monthBounds(month:string){if(!/^\d{4}-\d{2}$/.test(month)||!validKey(month+'-01'))return {from:'',to:''};const date=utcDate(month+'-01');date.setUTCMonth(date.getUTCMonth()+1,0);return {from:month+'-01',to:date.toISOString().slice(0,10)}}
type DayState='filled'|'future'|'leave'|'off'|'missing'|'unassigned';
export type EffortSnapshot={entries:{assignment_id:string|null;activity_code:string|null;work_date:string;minutes:number;status?:string}[];leave:{starts_on:string;ends_on:string;half_day:boolean}[]};
export function liveObservation(data:Workspace,snapshot:EffortSnapshot,AS_OF=localToday(data.policy.timezone)){
 const assignments=data.assignments.filter(assignment=>assignment.employee_id===data.actor.id);
 const assignmentProjects=new Map(assignments.map(assignment=>[assignment.id,assignment.project_id]));
 const ids=[...new Set(assignmentProjects.values())];
 const PROJECTS=ids.map(id=>{
  const matches=assignments.filter(assignment=>assignment.project_id===id);
  const first=matches[0];
  return {id,name:first.project_name||first.name||'Project',company:first.company_name,assignments:matches};
 });
 if(snapshot.entries.some(entry=>!entry.assignment_id)){
  PROJECTS.push({id:'internal',name:'Internal activities',company:'INFOCUS',assignments:[]});
 }
 type Project=typeof PROJECTS[number];
 const totals=new Map<string,{minutes:number;entries:number}>();
 for(const entry of snapshot.entries){
  if(entry.minutes<=0)continue;
  const project=entry.assignment_id?assignmentProjects.get(entry.assignment_id):'internal';
  if(!project)continue;
  const key=project+entry.work_date.slice(0,10);
  const day=totals.get(key)??{minutes:0,entries:0};
  day.minutes+=entry.minutes;
  day.entries++;
  totals.set(key,day);
 }
 const holidays=new Set(data.holidays.map(holiday=>holiday.day.slice(0,10)));
 function observeDay(projects:Project[],date:string,allProjects=true){
  let minutes=0,entries=0;
  for(const project of projects){
   const day=totals.get(project.id+date);
   if(day){minutes+=day.minutes;entries+=day.entries}
  }
  const scheduled=data.policy.working_days.includes(utcDate(date).getUTCDay())&&!holidays.has(date);
  const onLeave=snapshot.leave.some(leave=>!leave.half_day&&leave.starts_on.slice(0,10)<=date&&leave.ends_on.slice(0,10)>=date);
  const assigned=allProjects||projects.some(project=>project.assignments.some(assignment=>
   assignment.starts_on.slice(0,10)<=date&&(!assignment.ends_on||assignment.ends_on.slice(0,10)>=date)&&(!assignment.entry_cutoff||date<assignment.entry_cutoff)));
  const state:DayState=minutes>0?'filled':date>AS_OF?'future':onLeave?'leave':!scheduled?'off':assigned?'missing':'unassigned';
  return {date,captured:minutes/60,entries,state};
 }
 function observeRange(projects:Project[],from:string,to:string,allProjects=true){
  const days=rangeDates(from,to).map(date=>observeDay(projects,date,allProjects));
  const filled=days.filter(day=>day.captured>0);
  return {
   days,filled,missing:days.filter(day=>day.state==='missing'),lastFilled:filled.at(-1)?.date??null,
   captured:days.reduce((total,day)=>total+day.captured,0),entries:days.reduce((total,day)=>total+day.entries,0),
  };
 }
 return {AS_OF,PROJECTS,observeDay,observeRange};
}


