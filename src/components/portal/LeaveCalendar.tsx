'use client';
import DatePicker from './DatePicker';

import {useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {monthBounds,validKey} from '../../domain/effort-observation';
import {setPortalOptions} from './location';
import SearchPicker from './SearchPicker';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import {localToday} from '../../domain/policy';
import {initialLeaveDate} from '../../domain/leave-calendar';
import type {Leave,Workspace} from './types';
import {dateLabel,key} from './types';
import './time-dashboard.css';
import './leave-calendar.css';

export default function LeaveCalendar({data,openRequest}:{data:Workspace;openRequest:(leave:Leave)=>void}){
 const today=localToday(data.policy.timezone);
 const ownRequests=data.leaveRequests.filter(l=>l.employee_id===data.actor.id&&['Approved','Pending'].includes(l.status));
 const initial=initialLeaveDate(ownRequests,today);
 const search=useSearchParams();
 const optionTypes=data.leaveTypes.filter(type=>type.active||ownRequests.some(leave=>leave.leave_type_id===type.id));
 const storedMonth=search.get('leaveMonth')??'',storedDate=search.get('leaveDate')??'',storedType=search.get('leaveType');
 const month=monthBounds(storedMonth).from?storedMonth:initial.slice(0,7);
 const selected=validKey(storedDate)?storedDate:initial;
 const leaveType=storedType&&optionTypes.some(type=>type.id===storedType)?storedType:'all';
 const [jump,setJump]=useState(today);
 const nextLeave=ownRequests.filter(l=>key(l.ends_on)>=today).sort((a,b)=>key(a.starts_on).localeCompare(key(b.starts_on)))[0];
 const requests=ownRequests.filter(l=>leaveType==='all'||l.leave_type_id===leaveType);
 const first=new Date(month+'-01T12:00:00Z'),offset=(first.getUTCDay()+6)%7,count=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
 const monthLabel=first.toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
 function dateInfo(day:string){
  const holiday=data.holidays.find(h=>key(h.day)===day),off=!data.policy.working_days.includes(new Date(day+'T12:00:00Z').getUTCDay());
  const leave=holiday||off?[]:requests.filter(l=>key(l.starts_on)<=day&&key(l.ends_on)>=day);
  const state=holiday?'holiday':off?'off':leave.some(l=>l.status==='Pending')?'partial':leave.length?'filled':'working';
  const label=holiday?'Holiday':off?'Off':leave.length>1?'AM / PM leave':leave.length?leave[0].leave_name+(leave[0].half_day?' · '+leave[0].half_day_period:''):'—';
  return {day,holiday,off,leave,state,label};
 }
 const dates=Array.from({length:count},(_,i)=>dateInfo(month+'-'+String(i+1).padStart(2,'0'))),chosen=dateInfo(selected);
 const units=(status:string)=>dates.reduce((sum,d)=>sum+d.leave.filter(l=>l.status===status).reduce((n,l)=>n+(l.half_day?0.5:1),0),0);
 const approved=units('Approved'),pending=units('Pending');
 function moveMonth(n:number){const d=new Date(month+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);chooseMonth(d.toISOString().slice(0,7));}
 function chooseMonth(value:string){if(monthBounds(value).from)setPortalOptions({leaveMonth:value,leaveDate:selected.slice(0,7)===value?selected:value+'-01'});}
 function goDate(value:string,resetType=false){if(!validKey(value))return;setPortalOptions({leaveMonth:value.slice(0,7),leaveDate:value,...(resetType?{leaveType:'all'}:{})});setJump(value);}
 return <div className="time-dashboard leave-calendar-view"><section className="td-card td-calendar-card" aria-label="Leave calendar">
  <header className="td-card-header"><div><h2>Your leave calendar</h2><p>Select a day to see your leave details.</p></div><div className="leave-calendar-actions"><button className="td-text-button" onClick={()=>goDate(today)}>Today</button>{nextLeave&&<button className="td-text-button" onClick={()=>goDate(key(nextLeave.starts_on)<today?today:key(nextLeave.starts_on),true)}>Next leave</button>}</div></header>
  <div className="td-calendar-workspace"><div className="td-calendar-main">
   <div className="td-calendar-toolbar"><div className="td-month-switch"><button className="icon-button" aria-label="Previous leave month" onClick={()=>moveMonth(-1)}><ChevronLeft size={19}/></button><DatePicker mode="month" label="Leave calendar month" today={today} value={month} min="2020-01" max="2200-12" required onChange={chooseMonth}/><button className="icon-button" aria-label="Next leave month" onClick={()=>moveMonth(1)}><ChevronRight size={19}/></button></div><SearchPicker label="Leave type" searchLabel="Filter calendar by leave type" compact options={[{id:'all',name:'All leave types'},...optionTypes.map(t=>({id:t.id,name:t.name}))]} selectedIds={[leaveType]} placeholder="Search leave types…" onPick={id=>setPortalOptions({leaveType:id})}/></div>
   <div className="td-calendar-grid">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=><div className="td-weekday" key={d}>{d}</div>)}{Array.from({length:offset},(_,i)=><div key={'empty'+i}/>)}{dates.map(d=><button key={d.day} className={'td-calendar-day '+d.state+(selected===d.day?' selected':'')} aria-label={`${dateLabel(d.day)} — ${d.holiday?.name||d.leave.map(l=>l.leave_name+' '+l.status+(l.half_day?' '+l.half_day_period:'')).join(', ')||(d.off?'Weekly off':'No leave planned')}`} aria-pressed={selected===d.day} aria-current={d.day===today?'date':undefined} onClick={()=>setPortalOptions({leaveDate:d.day})}><strong>{Number(d.day.slice(-2))}</strong><span>{d.label}</span></button>)}</div>
   <div className="td-calendar-footer"><div className="td-calendar-legend"><span><i className="filled"/>Approved</span><span><i className="partial"/>Pending</span><span><i className="leave-holiday-dot"/>Holiday</span><span><i className="leave-off-dot"/>Weekly off</span></div><details className="td-jump"><summary>Find a date</summary><form onSubmit={e=>{e.preventDefault();goDate(jump)}}><DatePicker label="Jump to leave date" today={today} value={jump} required onChange={setJump}/><button className="secondary">Go</button></form></details></div>
  </div><aside className="td-month-summary" aria-label="Leave month summary"><span className="td-section-label">{monthLabel}</span><h3>Monthly leave</h3><div className="td-hero-number"><strong>{approved}</strong><span>{approved===1?'day':'days'} approved</span></div><div className="td-remaining"><strong>{pending} {pending===1?'day':'days'}</strong><span>pending approval</span></div><div className="leave-selected-date" aria-live="polite"><h4>{dateLabel(selected)}</h4>{chosen.holiday?<p>{chosen.holiday.name}</p>:chosen.off?<p>Weekly off</p>:chosen.leave.length?chosen.leave.map(l=><button className="leave-calendar-request" key={l.id} onClick={()=>openRequest(l)}><strong>{l.leave_name}</strong><span>{l.status}{l.half_day?' · Half day ('+l.half_day_period+')':' · Full day'}</span><small>View request →</small></button>):<p>No leave planned for this date.</p>}</div><p className="td-summary-note">{leaveType==='all'?'All leave types':data.leaveTypes.find(t=>t.id===leaveType)?.name} · Days shown are within this month, excluding company holidays and non-working days.</p></aside></div>
 </section></div>;
}
