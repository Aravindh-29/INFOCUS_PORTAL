'use client';
import {minutesAsHours,acceptsHourInput} from '../../domain/hour-input';
import {useState,useEffect,useRef} from 'react';
import {useSearchParams} from 'next/navigation';
import {validKey} from '../../domain/effort-observation';
import type {ViewDetails} from './location';
import {mondayOf} from '../../domain/rules';
import type {Workspace,Mutate,Sheet} from './types';
import {key} from './types';
import TimeDashboard from './TimeDashboard';
import TimesheetFilling from './TimesheetFilling';
import {INTERNAL_ACTIVITIES} from '../../domain/time-activities';
export default function Time({data,today,tab,mutate,go}:{data:Workspace;today:string;tab:string;mutate:Mutate;go:(tab:string,details?:ViewDetails)=>void}){
 const search=useSearchParams(),date=search.get('date')??'',employee=search.get('employee');
 const selectedDate=validKey(date)?date:'';
 const week=mondayOf(new Date((selectedDate||today)+'T12:00:00Z'));
 const viewEmployee=employee&&data.actor.roles.some(role=>role==='Admin'||role==='HR')&&data.people.some(person=>person.id===employee)?employee:data.actor.id;
 const [sheet,setSheet]=useState<Sheet|null>(null),[values,setValues]=useState<Record<string,string>>({}),[locations,setLocations]=useState<Record<string,string>>({}), [changedLocations,setChangedLocations]=useState<Record<string,string>>({}),[notes,setNotes]=useState(''),[rows,setRows]=useState<string[]>([]),[error,setError]=useState(''),[saving,setSaving]=useState(false),[loading,setLoading]=useState(false),[dirty,setDirty]=useState(false);
 const loadSequence=useRef(0);
 async function load(w=week,employee=viewEmployee){const sequence=++loadSequence.current;setSheet(null);setError('');setLoading(true);try{const response=await fetch('/api/timesheets?week='+w+'&employee='+employee,{cache:'no-store'});const result=await response.json();if(sequence!==loadSequence.current)return;if(!response.ok)throw new Error(result.error);const s=result as Sheet;setSheet(s);const v:Record<string,string>={},loc:Record<string,string>={};for(const e of s.entries){v[(e.assignment_id||'internal:'+e.activity_code)+key(e.work_date)]=minutesAsHours(e.minutes);loc[key(e.work_date)]=e.work_location}setValues(v);setLocations(loc);setChangedLocations({});setRows([...new Set(s.entries.map(e=>e.assignment_id||'internal:'+e.activity_code))]);setNotes(s.sheet.notes);setDirty(false)}catch(e){if(sequence===loadSequence.current)setError(e instanceof Error?e.message:'Unable to load timesheet.')}finally{if(sequence===loadSequence.current)setLoading(false)}}
 useEffect(()=>{if(tab==='Fill timesheet')void load(week,viewEmployee)},[week,tab,viewEmployee]); // Week changes load authoritative entries and their version.
 function changeWeek(next:string){if(saving)return;if(dirty&&!window.confirm('Discard unsaved changes and switch weeks?'))return;if(validKey(next))go('Fill timesheet',{date:next,employee:viewEmployee===data.actor.id?undefined:viewEmployee})}
 function shiftWeek(offset:number){const date=new Date(week+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+offset);changeWeek(date.toISOString().slice(0,10))}
 async function save(){if(!sheet)return;setSaving(true);setError('');try{if(rows.some(id=>sheet.days.some(date=>{const hours=Number(values[id+date]||0);return !acceptsHourInput(values[id+date]||'')||!Number.isFinite(hours)||hours<0||hours>24||(hours>0&&Math.round(hours*60)<1)})))throw new Error('Enter between 0 and 24 hours, with at least one minute for each non-zero entry.');const previous=new Map(sheet.entries.map(e=>[(e.assignment_id||'internal:'+e.activity_code)+key(e.work_date),e]));const entries=rows.flatMap(assignmentId=>sheet.days.filter(d=>values[assignmentId+d]!==undefined&&values[assignmentId+d]!=='').map(date=>({assignmentId:assignmentId.startsWith('internal:')?null:assignmentId,activityCode:assignmentId.startsWith('internal:')?assignmentId.slice(9):undefined,date,minutes:Math.round(Number(values[assignmentId+date])*60),workLocation:changedLocations[date]||previous.get(assignmentId+date)?.work_location||locations[date]||data.policy.default_location,activity:previous.get(assignmentId+date)?.activity||INTERNAL_ACTIVITIES.find(a=>'internal:'+a.code===assignmentId)?.name||'Project delivery'}))).filter(e=>e.minutes!==0);await mutate('/api/timesheets',{weekStart:week,version:sheet.sheet.version,notes,entries});await load();}catch(e){setError(e instanceof Error?e.message:'Unable to save.')}finally{setSaving(false)}}
 const editable=sheet&&viewEmployee===data.actor.id;
 if(tab!=='Fill timesheet')return <TimeDashboard data={data} today={today} fillTimesheet={date=>go('Fill timesheet',{date})}/>;
 return <TimesheetFilling data={data} today={today} sheet={sheet} week={week} selectedDate={selectedDate} values={values} locations={locations} rows={rows} editable={!!editable} loading={loading} saving={saving} dirty={dirty} error={error} changeWeek={changeWeek} shiftWeek={shiftWeek} reload={()=>load()} setRows={next=>{setRows(next);setDirty(true)}} setValue={(id,date,value)=>{setValues({...values,[id+date]:value});setDirty(true)}} setLocation={(date,value)=>{setLocations({...locations,[date]:value});setChangedLocations({...changedLocations,[date]:value});setDirty(true)}} save={save}/>;
}
