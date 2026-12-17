'use client';

import {useEffect,useState} from 'react';
import {CalendarDays,ChevronLeft,ChevronRight} from 'lucide-react';
import {localToday} from '../../domain/policy';
import type {employeeDetails} from '../../server/workspace';
import {checkSessionResponse,isSessionExpired} from './auth-client';
import {dateLabel} from './types';
import {Panel} from './ui';
import styles from './EmployeeLeaveDetails.module.css';

type Details=Awaited<ReturnType<typeof employeeDetails>>;
const days=(units:number)=>(Number(units)/2).toLocaleString('en-GB',{maximumFractionDigits:2});

export default function EmployeeLeaveDetails({employeeId,timezone}:{employeeId:string;timezone:string}){
 const currentYear=Number(localToday(timezone).slice(0,4));
 const [year,setYear]=useState(currentYear),[page,setPage]=useState(1),[refresh,setRefresh]=useState(0);
 const [loaded,setLoaded]=useState<{key:string;details:Details}|null>(null),[failure,setFailure]=useState({key:'',message:''});
 const key=employeeId+':'+year+':'+page+':'+refresh;
 useEffect(()=>{
  const controller=new AbortController();
  const query=new URLSearchParams({year:String(year),page:String(page)});
  fetch('/api/employees/'+encodeURIComponent(employeeId)+'/leave?'+query,{signal:controller.signal,cache:'no-store'}).then(async response=>{
   checkSessionResponse(response);
   const result=await response.json();
   if(!response.ok)throw new Error(result.error||'Unable to load employee leave details.');
   if(!controller.signal.aborted)setLoaded({key,details:result});
  }).catch(error=>{
   if(controller.signal.aborted)return;
   if(isSessionExpired(error))setLoaded(null);
   setFailure({key,message:error instanceof Error?error.message:'Unable to load employee leave details.'});
  });
  return ()=>controller.abort();
 },[employeeId,year,page,refresh,key]);
 const details=loaded?.key===key?loaded.details:null,error=failure.key===key?failure.message:'';
 return <Panel className={styles.panel}>
  <div className={styles.heading}><h2><CalendarDays size={21} aria-hidden="true"/>Leave details</h2>
   <label>Year<select value={year} onChange={event=>{setYear(Number(event.target.value));setPage(1)}}>{Array.from({length:32},(_,index)=>currentYear+1-index).map(value=><option key={value}>{value}</option>)}</select></label>
  </div>
  {error?<p role="alert">{error} <button type="button" className="text-button" onClick={()=>setRefresh(value=>value+1)}>Try again</button></p>:!details?<p role="status">Loading leave details…</p>:<>
   <div className={styles.scroll} tabIndex={0} role="region" aria-label="Employee leave balances">
    <table><caption>Leave balances for {year}</caption><thead><tr><th>Leave type</th><th>Entitled days</th><th>Used</th><th>Pending</th><th>Available</th></tr></thead>
     <tbody>{details.balances.map(balance=><tr key={balance.id}><td>{balance.name}</td><td>{balance.requires_balance?days(balance.entitled_units):'No fixed entitlement'}</td><td>{days(balance.used_units)}</td><td>{days(balance.pending_units)}</td><td>{balance.requires_balance?days(balance.available_units):'—'}</td></tr>)}</tbody>
    </table>
   </div>
   <p className={styles.note}>Used includes approved leave. Pending requests reserve days from the available balance.</p>
   <div className={styles.scroll} tabIndex={0} role="region" aria-label="Employee leave request history">
    <table><caption>Leave request history</caption><thead><tr><th>Start date</th><th>End date</th><th>Leave type</th><th>Days</th><th>Status</th><th>Reviewers / decision by</th></tr></thead>
     <tbody>{details.requests.map(request=><tr key={request.id}><td>{dateLabel(request.starts_on)}</td><td>{dateLabel(request.ends_on)}</td><td>{request.leave_name}</td><td>{days(request.requested_units)}</td><td><span className={styles.status} data-status={request.status}>{request.status==='Declined'?'Rejected':request.status}</span></td><td>{request.approver_name||'—'}</td></tr>)}
      {!details.requests.length&&<tr><td colSpan={6}>No leave requests for {year}.</td></tr>}
     </tbody>
    </table>
   </div>
   <div className={styles.paging}><span>{details.totalRequests} {details.totalRequests===1?'request':'requests'}</span><div>
    <button type="button" className="secondary" aria-label="Previous leave request page" disabled={details.page<=1} onClick={()=>setPage(details.page-1)}><ChevronLeft size={16}/></button>
    <span>Page {details.page} of {Math.max(1,Math.ceil(details.totalRequests/details.pageSize))}</span>
    <button type="button" className="secondary" aria-label="Next leave request page" disabled={details.page*details.pageSize>=details.totalRequests} onClick={()=>setPage(details.page+1)}><ChevronRight size={16}/></button>
   </div></div>
  </>}
 </Panel>;
}
