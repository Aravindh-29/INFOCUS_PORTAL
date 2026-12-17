'use client';

import {useState} from 'react';
import {CalendarDays} from 'lucide-react';
import SearchPicker from './SearchPicker';
import {Empty,Modal} from './ui';
import {dateLabel,key,type Workspace} from './types';
import styles from './CompanyHolidays.module.css';

const weekday=new Intl.DateTimeFormat('en-GB',{weekday:'long',timeZone:'UTC'});

export default function CompanyHolidays({holidays,today}:{holidays:Workspace['holidays'];today:string}){
 const currentYear=Number(today.slice(0,4));
 const [open,setOpen]=useState(false);
 const [year,setYear]=useState(currentYear);
 const years=[...new Set([currentYear-1,currentYear,currentYear+1,...holidays.map(holiday=>Number(key(holiday.day).slice(0,4)))])].sort((a,b)=>a-b);
 const rows=holidays.filter(holiday=>key(holiday.day).startsWith(String(year)+'-')).sort((a,b)=>key(a.day).localeCompare(key(b.day)));
 const upcoming=rows.find(holiday=>key(holiday.day)>=today);

 return <>
  <button type="button" className="secondary" onClick={()=>{setYear(currentYear);setOpen(true)}}>
   <CalendarDays size={18}/>Company holidays
  </button>
  {open&&<Modal title="Company holidays" close={()=>setOpen(false)}>
   <div className={styles.toolbar}>
    <div><strong>{rows.length} {rows.length===1?'holiday':'holidays'}</strong><p>Company holidays for {year}</p></div>
    <div className={styles.year}>
     <SearchPicker label="Year" compact searchable={false} options={years.map(value=>({id:String(value),name:String(value)}))}
      selectedIds={[String(year)]} placeholder="Select year" onPick={value=>setYear(Number(value))}/>
    </div>
   </div>
   {upcoming&&<div className={styles.upcoming}>
    <CalendarDays size={22} aria-hidden="true"/>
    <div><span>{key(upcoming.day)===today?'Today’s holiday':'Next holiday'}</span><strong>{upcoming.name}</strong></div>
    <time dateTime={key(upcoming.day)}>{dateLabel(upcoming.day)}</time>
   </div>}
   {rows.length?<div className={styles.tableScroll}>
    <table className="portal-data-table" aria-label={`Company holidays in ${year}`}>
     <thead><tr><th scope="col">Date</th><th scope="col">Day</th><th scope="col">Holiday</th></tr></thead>
     <tbody>{rows.map(holiday=><tr key={key(holiday.day)}>
      <td><time dateTime={key(holiday.day)}>{dateLabel(holiday.day)}</time></td>
      <td>{weekday.format(new Date(key(holiday.day)+'T12:00:00Z'))}</td>
      <td>{holiday.name}</td>
     </tr>)}</tbody>
    </table>
   </div>:<Empty title={`No company holidays for ${year}`}>Holidays will appear here when added by an administrator.</Empty>}
   <p className={styles.note}>Company holidays are excluded when calculating working days for leave requests.</p>
  </Modal>}
 </>;
}
