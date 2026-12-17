'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useSearchParams} from 'next/navigation';
import {Plus,RefreshCw,Download} from 'lucide-react';
import type {Workspace} from './types';
import {dateLabel} from './types';
import {localToday} from '../../domain/policy';
import {Modal,Field,Badge,Stat} from './ui';
import DatePicker from './DatePicker';
import SearchPicker,{personOption} from './SearchPicker';
import {setPortalOptions} from './location';
import './work-from-home.css';
import {checkSessionResponse} from './auth-client';
import {wfhSummaryChart} from '../../domain/report-table';
import type {WfhSummary} from '../../server/wfh';
import {TableReportCharts} from './ReportCharts';

type WfhRequest={id:string;employee_id:string;employee_name:string;starts_on:string;ends_on:string;days:number;working_dates:string[];status:string;reason:string;decision_comment:string;decision_by:string|null;decided_at:string|null;approvers:{id:string;name:string}[]};
type Result={requests:WfhRequest[];summary:WfhSummary[];total:number;page:number;pageSize:number;from:string;to:string;today:string;approvers:{id:string;display_name:string;employment_status:string;roles:string[]}[]};
const requestStatuses=[{id:'all',name:'All statuses'},...['Pending','Approved','Rejected','Cancelled'].map(name=>({id:name,name}))];

export default function WorkFromHome({data,mode='mine'}:{data:Workspace;mode?:'mine'|'approvals'|'report'}){
 const search=useSearchParams(),today=localToday(data.policy.timezone),year=today.slice(0,4);
 const from=search.get('wfhFrom')||year+'-01-01',to=search.get('wfhTo')||year+'-12-31',employee=search.get('wfhEmployee')||'',status=search.get('wfhStatus')||(mode==='approvals'?'Pending':''),page=Number(search.get('wfhPage')||1);
 const [result,setResult]=useState<Result|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[version,setVersion]=useState(0);
 const [creating,setCreating]=useState(false),[selected,setSelected]=useState<WfhRequest|null>(null),[decision,setDecision]=useState<'Approved'|'Rejected'|null>(null),[cancelling,setCancelling]=useState(false),[comment,setComment]=useState(''),[busy,setBusy]=useState(false);
 const [start,setStart]=useState(today),[end,setEnd]=useState(today),[reason,setReason]=useState('');
 const sequence=useRef(0);
 const query=new URLSearchParams({mode,from,to,status:status==='all'?'':status,page:String(page),...(mode==='report'&&employee?{employeeId:employee}:{})}).toString();
 // All protected fetches also pass through the portal's shared session handler.
 async function json(response:Response){checkSessionResponse(response);const value=await response.json();if(!response.ok)throw new Error(value.error||'Unable to complete the request.');return value;}
 useEffect(()=>{
  const seq=++sequence.current,controller=new AbortController();setLoading(true);setError('');setResult(null);
  fetch('/api/wfh?'+query,{cache:'no-store',signal:controller.signal}).then(json).then(value=>{if(seq===sequence.current)setResult(value)}).catch(e=>{if(seq===sequence.current&&e.name!=='AbortError')setError(e.message)}).finally(()=>{if(seq===sequence.current)setLoading(false)});
  return()=>{controller.abort();sequence.current++};
 },[query,version]);
 useEffect(()=>{const refresh=()=>{if(document.visibilityState==='visible')setVersion(v=>v+1)};window.addEventListener('focus',refresh);return()=>window.removeEventListener('focus',refresh)},[]);
 function filters(values:Record<string,string>){setPortalOptions({...values,wfhPage:null})}
 async function submit(event:FormEvent){event.preventDefault();setBusy(true);setError('');try{await json(await fetch('/api/wfh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({startsOn:start,endsOn:end,reason})}));setCreating(false);setReason('');setMessage('WFH request submitted. Your assigned approvers have been notified.');setVersion(v=>v+1);window.dispatchEvent(new Event('infocus-notifications-changed'));}catch(e){setError(e instanceof Error?e.message:'Unable to submit request.')}finally{setBusy(false)}}
 async function update(){if(!selected)return;setBusy(true);setError('');try{await json(await fetch('/api/wfh',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(cancelling?{action:'cancel',id:selected.id}:{action:'review',id:selected.id,decision,comment})}));setSelected(null);setDecision(null);setCancelling(false);setComment('');setMessage(cancelling?'Request cancelled. Everyone has been notified.':`Request ${decision?.toLowerCase()}. Everyone has been notified.`);setVersion(v=>v+1);window.dispatchEvent(new Event('infocus-notifications-changed'));}catch(e){setError(e instanceof Error?e.message:'Unable to update request.')}finally{setBusy(false)}}
 async function download(){setBusy(true);setError('');try{const response=await fetch('/api/wfh/export?'+query,{cache:'no-store'});if(!response.ok){await json(response);return}const url=URL.createObjectURL(await response.blob()),a=document.createElement('a');a.href=url;a.download=`infocus-wfh-${from}-${to}.xlsx`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setError(e instanceof Error?e.message:'Unable to export.')}finally{setBusy(false)}}
 const totals=result?.summary.reduce((all,row)=>({approved:all.approved+row.approved_days,pending:all.pending+row.pending_days,home:all.home+row.home_days}),{approved:0,pending:0,home:0});
 const eligible=result?.approvers.filter(p=>p.employment_status==='Active'&&p.roles.some(r=>['Approver','HR','Admin'].includes(r)));
 return <section className="wfh-page">
  <header className="wfh-heading"><div><h1>{mode==='approvals'?'WFH approvals':'Work from home'}</h1><p className="hint">{mode==='approvals'?'The first approval or rejection from any assigned reviewer is final.':mode==='report'?'Approved requests and recorded Home time, shown separately.':'Request work-from-home dates and follow your approvals.'}</p></div><div className="actions"><button className="secondary" onClick={()=>setVersion(v=>v+1)} disabled={loading}><RefreshCw size={17}/> Refresh</button><button className="secondary" onClick={()=>void download()} disabled={busy||!result}><Download size={17}/> Export Excel</button>{mode==='mine'&&<button className="primary" onClick={()=>{setError('');setCreating(true)}} disabled={!eligible?.length||eligible.length!==result?.approvers.length}><Plus size={17}/> Request WFH</button>}</div></header>
  {mode==='mine'&&result&&(!eligible?.length||eligible.length!==result.approvers.length)&&<p className="hint">Ask an Admin to set your Manager and HR Manager in Users &amp; access → Define hierarchy.</p>}
  <div className="panel wfh-filters">
   <DatePicker label="From" showLabel value={from} onChange={value=>filters({wfhFrom:value})}/>
   <DatePicker label="To" showLabel value={to} onChange={value=>filters({wfhTo:value})}/>
   {mode==='report'&&<SearchPicker label="Employee" placeholder="Search employees…" compact pageSize={50}
    options={[{id:'',name:'All employees'},...data.people.map(personOption)]} selectedIds={[employee]}
    onPick={value=>filters({wfhEmployee:value})}/>}
   <SearchPicker label="Request status" placeholder="All statuses" compact searchable={false} options={requestStatuses}
    selectedIds={[status||'all']} onPick={value=>filters({wfhStatus:value})}/>
  </div>
  {error&&<p className="form-error" role="alert">{error}</p>}{message&&<p className="wfh-success" role="status">{message}</p>}
  {totals&&<div className={mode==='mine'?'wfh-stats wfh-personal-stats':'wfh-stats'}>
   <Stat label="Approved WFH days" value={totals.approved} detail="Working dates in this period"/>
   <Stat label="Pending days" value={totals.pending} detail="Awaiting an assigned approver"/>
   {mode!=='mine'&&<Stat label="Recorded Home days" value={totals.home} detail="Distinct dates with logged hours, through today"/>}
  </div>}
  {mode==='report'&&result&&<TableReportCharts kind="wfh" data={data} chart={wfhSummaryChart(result.summary)}/>}
  {mode==='report'&&result&&<section className="panel"><h2>Employee summary</h2><p className="hint">Home entries do not prove WFH approval. Request status filters affect approved/pending totals; recorded Home time always covers the selected dates.</p><div className="wfh-table-wrap"><table><thead><tr><th>Employee</th><th>Department</th><th>Approved days</th><th>Pending days</th><th>Recorded Home days</th><th>Home hours</th></tr></thead><tbody>{result.summary.map(s=><tr key={s.id}><td>{s.display_name}<small>{s.employee_number||'—'}</small></td><td>{s.department||'—'}</td><td>{s.approved_days}</td><td>{s.pending_days}</td><td>{s.home_days}</td><td>{(s.home_minutes/60).toFixed(2)}</td></tr>)}</tbody></table></div>{!result.summary.length&&<p>No WFH or Home time in this period.</p>}</section>}
  <section className="panel" aria-busy={loading}>
   <h2>{mode==='mine'?'My requests':mode==='approvals'?'Assigned requests':'Request details'} {result&&<small>({result.total})</small>}</h2>
   {loading?<p role="status">Loading requests…</p>:result?.requests.length?<><div
    className={mode==='mine'?'wfh-table-wrap wfh-my-requests':'wfh-table-wrap'}
    role={mode==='mine'?'region':undefined} aria-label={mode==='mine'?'My requests table':undefined} tabIndex={mode==='mine'?0:undefined}>
    <table>
     <thead><tr>{mode!=='mine'&&<th scope="col">Employee</th>}<th scope="col">Dates</th><th scope="col">Days</th><th scope="col">Status</th><th scope="col">Approvers</th><th scope="col">Decision by</th><th scope="col">Details</th></tr></thead>
     <tbody>{result.requests.map(r=><tr key={r.id}>{mode!=='mine'&&<td>{r.employee_name}</td>}<td>{dateLabel(r.starts_on)}<small>to {dateLabel(r.ends_on)}</small></td><td>{r.days}</td><td><Badge>{r.status}</Badge></td><td>{r.approvers.map(p=>p.name).join(', ')}</td><td>{r.decision_by||'—'}</td><td><button type="button" className="request-action" onClick={()=>{setSelected(r);setError('');setDecision(null);setCancelling(false);setComment('')}}>View{mode==='approvals'&&r.status==='Pending'?' / Review':''}</button></td></tr>)}</tbody>
    </table>
   </div>
   <div className="wfh-pagination">
    <button className="secondary" disabled={page<=1} onClick={()=>setPortalOptions({wfhPage:String(page-1)})}>Previous</button>
    <span>Page {page} of {Math.max(1,Math.ceil(result.total/result.pageSize))}</span>
    <button className="secondary" disabled={page*result.pageSize>=result.total} onClick={()=>setPortalOptions({wfhPage:String(page+1)})}>Next</button>
   </div></>:<p>No requests match this selection.</p>}
  </section>
  {creating&&<Modal title="Request work from home" close={()=>{if(!busy)setCreating(false)}}><form onSubmit={submit}><p className="hint">Full working days only. Weekends and company holidays are excluded. WFH does not use your leave balance.</p><div className="form-grid"><DatePicker label="Start date" showLabel required value={start} min={today} onChange={v=>{setStart(v);if(end<v)setEnd(v)}}/><DatePicker label="End date" showLabel required value={end} min={start} onChange={setEnd}/></div><Field label="Reason"><textarea required minLength={3} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></Field><p className="hint">Notified approvers: {result?.approvers.map(p=>p.display_name).join(', ')}. The first approval or rejection is final.</p>{error&&<p className="form-error" role="alert">{error}</p>}<div className="actions"><button type="button" className="secondary" disabled={busy} onClick={()=>setCreating(false)}>Cancel</button><button className="primary" disabled={busy}>{busy?'Submitting…':'Submit request'}</button></div></form></Modal>}
  {selected&&<Modal title="Work-from-home request" close={()=>{if(!busy)setSelected(null)}}><dl className="wfh-details"><dt>Employee</dt><dd>{selected.employee_name}</dd><dt>Dates</dt><dd>{dateLabel(selected.starts_on)} – {dateLabel(selected.ends_on)}</dd><dt>Working days</dt><dd>{selected.days}</dd><dt>Status</dt><dd><Badge>{selected.status}</Badge></dd><dt>Approvers</dt><dd>{selected.approvers.map(p=>p.name).join(', ')}</dd><dt>Reason</dt><dd>{selected.reason}</dd>{selected.decision_by&&<><dt>Decision by</dt><dd>{selected.decision_by}{selected.decided_at?' · '+new Date(selected.decided_at).toLocaleString('en-GB',{timeZone:data.policy.timezone}):''}</dd><dt>Comment</dt><dd>{selected.decision_comment||'No comment'}</dd></>}</dl>
   {mode==='approvals'&&selected.status==='Pending'&&selected.approvers.some(p=>p.id===data.actor.id)&&<><Field label="Decision comment (required for rejection)"><textarea value={comment} maxLength={1000} onChange={e=>setComment(e.target.value)}/></Field><div className="actions"><button type="button" className="request-action" data-tone="approve" disabled={busy} onClick={()=>setDecision('Approved')}>Approve</button><button type="button" className="request-action" data-tone="reject" disabled={busy} onClick={()=>setDecision('Rejected')}>Reject</button></div></>}
   {selected.employee_id===data.actor.id&&(selected.status==='Pending'||selected.status==='Approved'&&selected.starts_on>today)&&<button type="button" className="request-action" data-tone="cancel" disabled={busy} onClick={()=>setCancelling(true)}>Cancel request</button>}
   {(decision||cancelling)&&<div className="wfh-confirm"><p>{cancelling?'Cancel this request? Everyone will be notified.':`${decision==='Approved'?'Approve':'Reject'} this request? This decision is final for all approvers.`}</p><div className="actions"><button type="button" className="request-action" data-tone={cancelling?'cancel':decision==='Approved'?'approve':'reject'} disabled={busy||decision==='Rejected'&&!comment.trim()} onClick={()=>void update()}>{busy?'Saving…':'Confirm'}</button><button className="secondary" disabled={busy} onClick={()=>{setDecision(null);setCancelling(false)}}>Go back</button></div></div>}{error&&<p className="form-error" role="alert">{error}</p>}
  </Modal>}
 </section>;
}
