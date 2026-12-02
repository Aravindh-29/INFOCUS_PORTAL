'use client';

import {useEffect,useState} from 'react';
import {ArrowLeft,Clock3} from 'lucide-react';
import type {Assignment,Project,ProjectMemberHours} from './types';
import {Panel} from './ui';
import styles from './ProjectPortfolio.module.css';

const hoursFormat=new Intl.NumberFormat('en-SG',{minimumFractionDigits:2,maximumFractionDigits:2});

export default function ProjectMemberEffort({project,member,back}:{project:Project;member:Assignment;back:()=>void}){
 const [totals,setTotals]=useState<ProjectMemberHours|null>(null);
 const [error,setError]=useState('');
 const [attempt,setAttempt]=useState(0);

 useEffect(()=>{
  const controller=new AbortController();
  const params=new URLSearchParams({project:project.id,employee:member.employee_id});
  setError('');
  fetch('/api/reports/project-member?'+params,{cache:'no-store',signal:controller.signal}).then(async response=>{
   const result=await response.json();
   if(!response.ok)throw new Error(result.error||'Unable to load project hours.');
   if(!controller.signal.aborted)setTotals(result);
  }).catch(cause=>{
   if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:'Unable to load project hours.');
  });
  return ()=>controller.abort();
 },[project.id,member.employee_id,attempt]);

 return <>
  <button type="button" className={styles.back} onClick={back}><ArrowLeft size={17}/>Back to project team</button>
  <header className="page-heading">
   <div>
    <span className="eyebrow">PROJECT TEAM / EMPLOYEE HOURS</span>
    <h1>{member.employee_name}</h1>
    <p>{project.name}{member.employee_email&&' · '+member.employee_email}</p>
   </div>
  </header>
  {error?<Panel className={styles.surface+' padded'}>
   <p role="alert">{error}</p><button type="button" className="secondary" onClick={()=>setAttempt(value=>value+1)}>Retry</button>
  </Panel>:totals?<div className={styles.hoursGrid}>
   <Panel className={styles.loggedHours}>
    <span className={styles.hoursIcon}><Clock3 size={23} aria-hidden="true"/></span>
    <h2>Total hours logged</h2>
    <strong>{hoursFormat.format(totals.loggedMinutes/60)} <span>h</span></strong>
    <p>All saved time on {project.name}.</p>
   </Panel>
  </div>:<Panel className={styles.surface+' padded'}><p role="status">Loading project hours…</p></Panel>}
 </>;
}
