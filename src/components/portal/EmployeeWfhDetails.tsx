'use client';

import {useEffect,useState} from 'react';
import {ChevronLeft,ChevronRight,Home} from 'lucide-react';
import {localToday} from '../../domain/policy';
import type {wfhList} from '../../server/wfh';
import {checkSessionResponse} from './auth-client';
import {dateLabel} from './types';
import {Panel} from './ui';
import styles from './EmployeeLeaveDetails.module.css';

type WfhResult=Awaited<ReturnType<typeof wfhList>>;
type WfhRequest={
 id:string;starts_on:string;ends_on:string;working_dates:string[];
 status:string;decision_by:string|null;approvers:{id:string;name:string}[];
};
type Details=Omit<WfhResult,'requests'>&{requests:WfhRequest[]};

export default function EmployeeWfhDetails({employeeId,timezone}:{employeeId:string;timezone:string}){
 const currentYear=Number(localToday(timezone).slice(0,4));
 const [year,setYear]=useState(currentYear);
 const [page,setPage]=useState(1);
 const [retry,setRetry]=useState(0);
 const [result,setResult]=useState<{key:string;details?:Details;error?:string}>();
 const query=new URLSearchParams({mode:'report',employeeId,from:`${year}-01-01`,to:`${year}-12-31`,page:String(page)}).toString();
 const key=`${query}:${retry}`;

 useEffect(()=>{
  const controller=new AbortController();
  async function load(){
   try{
    const response=await fetch('/api/wfh?'+query,{cache:'no-store',signal:controller.signal});
    checkSessionResponse(response);
    const data=await response.json();
    if(!response.ok)throw new Error(data.error||'Unable to load work from home details.');
    if(!controller.signal.aborted)setResult({key,details:data});
   }catch(error){
    if(!controller.signal.aborted)setResult({key,error:error instanceof Error?error.message:'Unable to load work from home details.'});
   }
  }
  void load();
  return ()=>controller.abort();
 },[query,key]);

 const details=result?.key===key?result.details:undefined;
 const error=result?.key===key?result.error:undefined;
 const summary=details?.summary.find(row=>row.id===employeeId);
 const takenDays=summary?.approved_elapsed_days??0;
 const upcomingDays=(summary?.approved_days??0)-takenDays;

 return <Panel className={styles.panel}>
  <div className={styles.heading}>
   <h2><Home size={21} aria-hidden="true"/>Work from home details</h2>
   <label>Year<select aria-label="Work from home year" value={year} onChange={event=>{setYear(Number(event.target.value));setPage(1)}}>
    {Array.from({length:32},(_,index)=>currentYear+1-index).map(value=><option key={value}>{value}</option>)}
   </select></label>
  </div>
  {error?<p role="alert">{error} <button type="button" className="text-button" onClick={()=>setRetry(value=>value+1)}>Try again</button></p>
  :!details?<p role="status">Loading work from home details…</p>:<>
   <div className={styles.scroll+' '+styles.wfhSummary} tabIndex={0} role="region" aria-label="Work from home summary">
    <table>
     <caption>Work from home summary for {year}</caption>
     <thead><tr><th scope="col">WFH days taken</th><th scope="col">Upcoming approved days</th><th scope="col">Pending days</th></tr></thead>
     <tbody><tr><td>{takenDays}</td><td>{upcomingDays}</td><td>{summary?.pending_days??0}</td></tr></tbody>
    </table>
   </div>
   <p className={styles.note}>Days taken count approved WFH dates through today.</p>
   <h3 className={styles.requestHeading}>Work from home request history</h3>
   <div className={styles.scroll+' '+styles.requestScroll} tabIndex={0} role="region" aria-label="Work from home request history">
    <table>
     <thead><tr><th scope="col">Start date</th><th scope="col">End date</th><th scope="col">Days in {year}</th><th scope="col">Status</th><th scope="col">Reviewers / decision by</th></tr></thead>
     <tbody>{details.requests.map(request=><tr key={request.id}>
      <td>{dateLabel(request.starts_on)}</td><td>{dateLabel(request.ends_on)}</td>
      <td>{request.working_dates.filter(date=>date>=details.from&&date<=details.to).length}</td>
      <td><span className={styles.status} data-status={request.status}>{request.status}</span></td>
      <td>{request.decision_by||request.approvers.map(person=>person.name).join(', ')||'—'}</td>
     </tr>)}
      {!details.requests.length&&<tr><td colSpan={5}>No work from home requests for {year}.</td></tr>}
     </tbody>
    </table>
   </div>
   {details.total>details.pageSize&&<div className={styles.paging}>
    <span>{details.total} requests</span>
    <div>
     <button type="button" className="secondary" aria-label="Previous work from home request page" disabled={page<=1} onClick={()=>setPage(page-1)}><ChevronLeft size={16}/></button>
     <span>Page {page} of {Math.ceil(details.total/details.pageSize)}</span>
     <button type="button" className="secondary" aria-label="Next work from home request page" disabled={page*details.pageSize>=details.total} onClick={()=>setPage(page+1)}><ChevronRight size={16}/></button>
    </div>
   </div>}
  </>}
 </Panel>;
}
