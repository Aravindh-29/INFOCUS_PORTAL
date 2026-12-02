'use client';

import {useEffect,useId,useRef,useState,type KeyboardEvent} from 'react';
import {CalendarDays,ChevronLeft,ChevronRight} from 'lucide-react';
import {monthBounds,utcDate,validKey} from '../../domain/effort-observation';
import {localToday} from '../../domain/policy';
import styles from './DatePicker.module.css';

type Props={
 label:string;showLabel?:boolean;name?:string;mode?:'date'|'month';value?:string;defaultValue?:string;
 min?:string;max?:string;required?:boolean;disabled?:boolean;timezone?:string;today?:string;
 onChange?:(value:string)=>void;
};

const monthDate=new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
const fullDate=new Intl.DateTimeFormat('en-GB',{dateStyle:'full',timeZone:'UTC'});
const shortDate=new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'});
const months=Array.from({length:12},(_,month)=>new Intl.DateTimeFormat('en-GB',{month:'short',timeZone:'UTC'}).format(new Date(Date.UTC(2024,month,1))));
const weekdays=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const iso=(date:Date)=>date.toISOString().slice(0,10);
const monthNumber=(key:string)=>Number(key.slice(0,4))*12+Number(key.slice(5,7))-1;
const monthKey=(number:number)=>String(Math.floor(number/12)).padStart(4,'0')+'-'+String(number%12+1).padStart(2,'0');
const clamp=(value:string,min:string,max:string)=>value<min?min:value>max?max:value;
const validMonth=(value:string)=>/^\d{4}-\d{2}$/.test(value)&&validKey(value+'-01');

export default function DatePicker({label,showLabel,name,mode='date',value,defaultValue='',min,max,required,disabled,timezone,today,onChange}:Props){
 const [ownValue,setOwnValue]=useState(defaultValue);
 const [open,setOpen]=useState(false);
 const [cursor,setCursor]=useState('');
 const id=useId();
 const trigger=useRef<HTMLButtonElement>(null);
 const popup=useRef<HTMLDivElement>(null);
 const focusGrid=useRef(false);
 const monthMode=mode==='month';
 const valid=monthMode?validMonth:validKey;
 const minKey=min&&valid(min)?min:monthMode?'0001-01':'0001-01-01';
 const maxKey=max&&valid(max)?max:monthMode?'9999-12':'9999-12-31';
 const selected=value??ownValue;
 const current=(today??localToday(timezone)).slice(0,monthMode?7:10);
 const shown=cursor||clamp(valid(selected)?selected:current,minKey,maxKey);
 const displayMonth=shown.slice(0,7);
 const year=displayMonth.slice(0,4);
 const monthIndex=monthNumber(displayMonth);
 const bounds=monthBounds(displayMonth);
 const leading=(utcDate(bounds.from).getUTCDay()+6)%7;

 function position(){
  const anchor=trigger.current,panel=popup.current;
  if(!anchor||!panel)return;
  const box=anchor.getBoundingClientRect();
  const viewport=window.visualViewport;
  const left=viewport?.offsetLeft??0,top=viewport?.offsetTop??0;
  const right=left+(viewport?.width??window.innerWidth),bottom=top+(viewport?.height??window.innerHeight);
  const above=box.top-top-14,below=bottom-box.bottom-14;
  const upwards=below<panel.scrollHeight&&above>below;
  panel.style.maxHeight=Math.max(0,upwards?above:below)+'px';
  panel.style.left=Math.max(left+10,Math.min(box.left,right-panel.offsetWidth-10))+'px';
  panel.style.top=(upwards?box.top-panel.offsetHeight-7:box.bottom+7)+'px';
 }

 useEffect(()=>{
  if(!open)return;
  position();
  const viewport=window.visualViewport;
  function onScroll(event:Event){
   if(event.target instanceof Node&&popup.current?.contains(event.target))return;
   position();
  }
  window.addEventListener('scroll',onScroll,true);
  window.addEventListener('resize',position);
  viewport?.addEventListener('resize',position);
  viewport?.addEventListener('scroll',position);
  return ()=>{
   window.removeEventListener('scroll',onScroll,true);
   window.removeEventListener('resize',position);
   viewport?.removeEventListener('resize',position);
   viewport?.removeEventListener('scroll',position);
  };
 },[open]);
 useEffect(()=>{
  if(open&&focusGrid.current){
   focusGrid.current=false;
   popup.current?.querySelector<HTMLButtonElement>('[data-cursor="true"]')?.focus({preventScroll:true});
  }
 },[open,shown]);

 function show(){
  if(disabled||!popup.current||popup.current.matches(':popover-open'))return;
  setCursor(clamp(valid(selected)?selected:current,minKey,maxKey));
  focusGrid.current=true;
  popup.current.showPopover({source:trigger.current??undefined});
  position();
  setOpen(true);
 }
 function close(restoreFocus=true){
  if(popup.current?.matches(':popover-open'))popup.current.hidePopover();
  setOpen(false);
  if(restoreFocus)trigger.current?.focus({preventScroll:true});
 }
 function select(key:string){
  if(key?key<minKey||key>maxKey:required)return;
  if(value===undefined)setOwnValue(key);
  onChange?.(key);
  close();
 }
 function changeMonth(index:number,focus=false){
  const month=monthKey(Math.max(monthNumber(minKey),Math.min(monthNumber(maxKey),index)));
  const last=monthBounds(month).to.slice(-2);
  const next=clamp(monthMode?month:month+'-'+(shown.slice(-2)>last?last:shown.slice(-2)),minKey,maxKey);
  if(next!==shown){
   focusGrid.current=focus;
   setCursor(next);
  }
 }
 function moveGrid(event:KeyboardEvent<HTMLButtonElement>,key:string){
  const movement:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:monthMode?-3:-7,ArrowDown:monthMode?3:7};
  if(event.key==='PageUp'||event.key==='PageDown'){
   event.preventDefault();
   changeMonth(monthIndex+(event.key==='PageUp'?-1:1)*(event.shiftKey||monthMode?12:1),true);
   return;
  }
  if(!Object.hasOwn(movement,event.key)&&!['Home','End'].includes(event.key))return;
  event.preventDefault();
  const offset=monthMode?(Number(key.slice(5,7))-1)%3:(utcDate(key).getUTCDay()+6)%7;
  const delta=event.key==='Home'?-offset:event.key==='End'?(monthMode?2:6)-offset:movement[event.key];
  if(monthMode){changeMonth(monthNumber(key)+delta,true);return}
  const next=utcDate(key);
  next.setUTCDate(next.getUTCDate()+delta);
  const day=next.getUTCFullYear()<1?minKey:next.getUTCFullYear()>9999?maxKey:clamp(iso(next),minKey,maxKey);
  if(day!==shown){focusGrid.current=true;setCursor(day)}
 }
 function cell(key:string,text:string,description:string){
  return <button key={key} type="button" className={styles.cell} disabled={key<minKey||key>maxKey}
   tabIndex={key===shown?0:-1} data-cursor={key===shown} aria-pressed={key===selected} aria-current={key===current?'date':undefined}
   aria-label={description} onClick={()=>select(key)} onFocus={()=>setCursor(key)} onKeyDown={event=>moveGrid(event,key)}>{text}</button>;
 }

 const display=valid(selected)?(monthMode?monthDate:shortDate).format(utcDate(monthMode?selected+'-01':selected)):'';
 const step=monthMode?12:1;
 return <div className={styles.field} data-date-picker data-labeled={showLabel||undefined}>
  {showLabel&&<label htmlFor={id}>{label}</label>}
  <button id={id} type="button" className={styles.trigger} aria-label={display?label+', '+display:label}
   aria-haspopup="dialog" aria-expanded={open} aria-controls={id+'-calendar'} disabled={disabled} ref={trigger}
   onClick={()=>open?close():show()} onKeyDown={event=>{if(event.key==='ArrowDown'){event.preventDefault();show()}}}>
   <CalendarDays size={18} aria-hidden="true"/><span data-placeholder={!display}>{display||(monthMode?'Select month':'Select date')}</span>
  </button>
  <input className={styles.formValue} type={mode} value={selected} name={name} min={min} max={max} required={required}
   disabled={disabled} onChange={()=>{}} tabIndex={-1} aria-hidden="true"
   onInvalid={event=>{
    event.preventDefault();
    const field=event.currentTarget;
    if(!field.form||field.form.querySelector('input:invalid,select:invalid,textarea:invalid')===field)show();
   }}/>
  <div id={id+'-calendar'} popover="auto" ref={popup} className={styles.calendar} role="dialog" aria-label={label+' calendar'}
   onToggle={event=>setOpen(event.newState==='open')}
   onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close()}}}>
   <div className={styles.heading}>
    <button type="button" className={styles.arrow} aria-label={monthMode?'Previous year':'Previous month'} disabled={monthMode?year<=minKey.slice(0,4):monthIndex<=monthNumber(minKey)} onClick={()=>changeMonth(monthIndex-step)}><ChevronLeft size={18}/></button>
    <div className={styles.selectors}>
     {!monthMode&&<select aria-label="Month" value={displayMonth.slice(5)} onChange={e=>changeMonth(Number(year)*12+Number(e.target.value)-1)}>
      {months.map((name,index)=><option key={name} value={String(index+1).padStart(2,'0')}>{name}</option>)}
     </select>}
     <input key={year} type="number" aria-label="Year" inputMode="numeric" min={Number(minKey.slice(0,4))} max={Number(maxKey.slice(0,4))} defaultValue={Number(year)}
      onBlur={e=>{
       const next=Number(e.currentTarget.value);
       if(Number.isInteger(next)&&next>=Number(minKey.slice(0,4))&&next<=Number(maxKey.slice(0,4)))changeMonth(next*12+monthIndex%12);
       else e.currentTarget.value=String(Number(year));
      }}
      onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}}}/>
    </div>
    <button type="button" className={styles.arrow} aria-label={monthMode?'Next year':'Next month'} disabled={monthMode?year>=maxKey.slice(0,4):monthIndex>=monthNumber(maxKey)} onClick={()=>changeMonth(monthIndex+step)}><ChevronRight size={18}/></button>
   </div>
   {monthMode?<div className={styles.months}>{months.map((name,index)=>{
    const key=year+'-'+String(index+1).padStart(2,'0');
    return cell(key,name,monthDate.format(utcDate(key+'-01')));
   })}</div>:
    <div className={styles.days}>
     {weekdays.map(day=><span key={day} className={styles.weekday} aria-hidden="true">{day}</span>)}
     {Array.from({length:leading},(_,index)=><span key={'blank'+index}/>)}
     {Array.from({length:Number(bounds.to.slice(-2))},(_,index)=>{
      const key=displayMonth+'-'+String(index+1).padStart(2,'0');
      return cell(key,String(index+1),fullDate.format(utcDate(key)));
     })}
    </div>}
   <div className={styles.footer}>
    {!required&&<button type="button" onClick={()=>select('')} disabled={!selected}>Clear</button>}
    <button type="button" onClick={()=>select(current)} disabled={current<minKey||current>maxKey}>{monthMode?'This month':'Today'}</button>
   </div>
  </div>
 </div>;
}
