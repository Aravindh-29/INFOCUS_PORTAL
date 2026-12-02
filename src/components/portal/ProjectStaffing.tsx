'use client';
import DatePicker from './DatePicker';

import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowLeft,UserPlus} from 'lucide-react';
import {localToday} from '@/domain/policy';
import type {Mutate,Project,Workspace} from './types';
import {Panel} from './ui';
import SearchPicker,{personOption} from './SearchPicker';
import styles from './ProjectStaffing.module.css';

export default function ProjectStaffing({project,data,mutate,back}:{project:Project;data:Workspace;mutate:Mutate;back:()=>void}){
 const [employeeIds,setEmployeeIds]=useState<string[]>([]);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const heading=useRef<HTMLHeadingElement>(null);
 const people=data.people.filter(person=>person.employment_status==='Active');

 useEffect(()=>{heading.current?.focus({preventScroll:true})},[]);

 function toggleEmployee(id:string){
  setEmployeeIds(ids=>ids.includes(id)?ids.filter(employeeId=>employeeId!==id):[...ids,id]);
 }

 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(busy||!employeeIds.length)return;
  const fields=new FormData(event.currentTarget);
  const endsOn=fields.get('endsOn');
  setBusy(true);
  setError('');
  try{
   await mutate('/api/admin',{
    action:'assignment',projectId:project.id,employeeIds,
    startsOn:fields.get('startsOn'),...(endsOn?{endsOn}:{}),
   });
   back();
  }catch(cause){
   setError(cause instanceof Error?cause.message:'The assignments could not be saved.');
  }finally{
   setBusy(false);
  }
 }

 return <>
  <button type="button" className={styles.back} onClick={back} disabled={busy}><ArrowLeft size={17}/>Back to project team</button>
  <header className="page-heading">
   <div>
    <h1 ref={heading} tabIndex={-1}>Add employees</h1>
    <p>Assign people to <strong>{project.name}</strong>.</p>
   </div>
  </header>
  <Panel className={styles.surface}>
   <form onSubmit={save}>
    <div className={styles.peopleFields}>
     <SearchPicker label="Employees" options={people.map(personOption)} placeholder="Search by name, email or employee ID…" searchLabel="Search employees" selectedIds={employeeIds} multiple disabled={busy} onPick={toggleEmployee}/>
    </div>
    <fieldset className={styles.assignmentFields} disabled={busy}>
     <legend>Assignment details</legend>
     <p>These settings apply to everyone selected.</p>
     <div className={styles.assignmentDates}>
      <DatePicker label="Starts on" showLabel timezone={data.policy.timezone} name="startsOn" required defaultValue={localToday(data.policy.timezone)}/>
      <DatePicker label="Ends on (optional)" showLabel timezone={data.policy.timezone} name="endsOn"/>
     </div>
    </fieldset>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className={styles.formActions}>
     <button type="button" className="secondary" onClick={back} disabled={busy}>Cancel</button>
     <button className="primary" disabled={busy||!employeeIds.length}><UserPlus size={17}/>
      {busy?'Saving…':employeeIds.length===1?'Add employee':'Add employees'}
     </button>
    </div>
   </form>
  </Panel>
 </>;
}
