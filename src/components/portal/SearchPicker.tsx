'use client';

import {useEffect,useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {Check,ChevronDown,Search,X} from 'lucide-react';
import type {Person} from './types';
import styles from './SearchPicker.module.css';

export type PickerOption={id:string;name:string;detail?:string;keyword?:string};

export const personOption=(person:Person):PickerOption=>({id:person.id,name:person.display_name,detail:person.email,keyword:person.employee_number});

type SearchPickerProps={
 label:string;
 options:PickerOption[];
 placeholder:string;
 searchLabel?:string;
 name?:string;
 required?:boolean;
 invalid?:boolean;
 compact?:boolean;
 searchable?:boolean;
 selectedIds:string[];
 selectionLabel?:string;
 footer?:ReactNode;
 pageSize?:number;
 multiple?:boolean;
 disabled?:boolean;
 onPick:(id:string)=>void;
};

export default function SearchPicker({label,options,selectedIds,multiple=false,disabled,onPick,placeholder,searchLabel,name,required=false,invalid=false,compact=false,searchable=true,selectionLabel,footer,pageSize}:SearchPickerProps){
 const [open,setOpen]=useState(false);
 const [search,setSearch]=useState('');
 const [visibleCount,setVisibleCount]=useState(pageSize??Infinity);
 const root=useRef<HTMLFieldSetElement>(null);
 const input=useRef<HTMLInputElement>(null);
 const triggerButton=useRef<HTMLButtonElement>(null);
 const anchor=useRef<HTMLDivElement>(null);
 const results=useRef<HTMLDivElement>(null);
 const listId=useId();
 const query=search.trim().toLowerCase();
 const matches=options.filter(person=>[person.name,person.detail,person.keyword]
  .some(value=>value?.toLowerCase().includes(query)));
 const chosen=options.filter(person=>selectedIds.includes(person.id));
 const selectionValid=!required||chosen.length>0;

 useEffect(()=>{input.current?.setCustomValidity(selectionValid?'':'Choose a value from the list.')},[selectionValid]);

 useLayoutEffect(()=>{
  const trigger=anchor.current,popup=results.current;
  if(!open||disabled||!trigger||!popup)return;
  const viewport=window.visualViewport;
  const surface=trigger.closest('main, .modal');
  const inset=8,gap=6;
  function position(){
   if(!trigger||!popup)return false;
   const rect=trigger.getBoundingClientRect(),bounds=surface?.getBoundingClientRect();
   const viewportLeft=viewport?.offsetLeft??0,viewportTop=viewport?.offsetTop??0;
   const viewportRight=viewportLeft+(viewport?.width??window.innerWidth);
   const viewportBottom=viewportTop+(viewport?.height??window.innerHeight);
   const left=Math.max(viewportLeft,bounds?.left??0)+inset;
   const right=Math.min(viewportRight,bounds?.right??viewportRight)-inset;
   const top=Math.max(viewportTop,bounds?.top??0)+inset;
   const bottom=Math.min(viewportBottom,bounds?.bottom??viewportBottom)-inset;
   if(rect.bottom<=top||rect.top>=bottom||right<=left)return false;
   const roomBelow=bottom-rect.bottom-gap,roomAbove=rect.top-top-gap;
   const above=roomBelow<250&&roomAbove>roomBelow;
   const width=Math.min(Math.max(rect.width,235),right-left);
   popup.style.width=width+'px';
   popup.style.left=Math.min(Math.max(rect.left,left),right-width)+'px';
   popup.style.maxHeight=Math.min(365,above?roomAbove:roomBelow)+'px';
   popup.style.top=above?'auto':rect.bottom+gap+'px';
   popup.style.bottom=above?window.innerHeight-rect.top+gap+'px':'auto';
   return true;
  }
  function reposition(){if(!position())setOpen(false)}
  if(!position()){setOpen(false);return}
  popup.showPopover();
  if(!searchable)(popup.querySelector<HTMLButtonElement>('[aria-pressed="true"]')??popup.querySelector<HTMLButtonElement>('li button'))?.focus({preventScroll:true});
  window.addEventListener('resize',reposition);
  window.addEventListener('scroll',reposition,true);
  viewport?.addEventListener('resize',reposition);
  viewport?.addEventListener('scroll',reposition);
  return ()=>{
   if(popup.matches(':popover-open'))popup.hidePopover();
   window.removeEventListener('resize',reposition);
   window.removeEventListener('scroll',reposition,true);
   viewport?.removeEventListener('resize',reposition);
   viewport?.removeEventListener('scroll',reposition);
  };
 },[open,disabled,searchable]);

 useEffect(()=>{
  if(!open)return;
  function dismiss(event:PointerEvent){
   if(event.target instanceof Node&&!root.current?.contains(event.target))setOpen(false);
  }
  document.addEventListener('pointerdown',dismiss);
  return ()=>document.removeEventListener('pointerdown',dismiss);
 },[open]);

 function close(){
  setOpen(false);
  (searchable?input.current:triggerButton.current)?.focus();
 }

 return <fieldset ref={root} className={styles.picker+(compact?' '+styles.compact:'')} disabled={disabled} data-invalid={invalid||undefined}
  onBlur={event=>{if(event.relatedTarget&&!event.currentTarget.contains(event.relatedTarget))setOpen(false)}}
  onKeyDown={event=>{
   if(event.key==='Escape'&&open){
    event.preventDefault();
    event.stopPropagation();
    close();
   }
  }}>
  <legend>{label}</legend>
  {name&&<input type="hidden" name={name} value={chosen[0]?.id??''}/> }
  {searchable?<div className={styles.searchField} ref={anchor}>
   <Search size={18} aria-hidden="true"/>
   <input ref={input} type="search" autoComplete="off" aria-label={searchLabel??'Search '+label.toLowerCase()} aria-controls={listId}
    value={open?search:''} aria-invalid={invalid||undefined} placeholder={!open?(selectionLabel??(compact?chosen[0]?.name:undefined)??placeholder):placeholder}
    onClick={()=>setOpen(true)} onInvalid={()=>setOpen(true)} onChange={event=>{setSearch(event.target.value);setVisibleCount(pageSize??Infinity);setOpen(true)}}
    onKeyDown={event=>{
     if(event.key==='Enter'||event.key==='ArrowDown'&&!open){
      event.preventDefault();
      setOpen(true);
     }
    }}/>
   <button type="button" aria-label={(open?'Hide ':'Show ')+label.toLowerCase()}
    aria-expanded={open} aria-controls={listId} onClick={()=>{
     if(!open)input.current?.focus();
     setOpen(!open);
    }}><ChevronDown size={18} aria-hidden="true"/></button>
  </div>:<div ref={anchor}>
   <button type="button" ref={triggerButton} className={styles.selectTrigger}
    aria-label={label+': '+(selectionLabel??chosen[0]?.name??placeholder)}
    aria-expanded={open} aria-controls={open?listId:undefined} aria-invalid={invalid||undefined}
    onClick={()=>setOpen(!open)}
    onKeyDown={event=>{
     if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();
      setOpen(true);
     }
    }}>
    {selectionLabel??chosen[0]?.name??placeholder}<ChevronDown size={18} aria-hidden="true"/>
   </button>
  </div>}
  {open&&<div id={listId} ref={results} popover="manual" className={styles.results}>
   {searchable&&<p className={styles.resultCount}>{matches.length} {matches.length===1?'result':'results'}</p>}
   <ul className={styles.peopleList+(searchable?'':' '+styles.optionList)} aria-label={searchable?'Matching '+label.toLowerCase():label}
    onKeyDown={event=>{
     if(searchable)return;
     const direction=event.key==='ArrowDown'?1:event.key==='ArrowUp'?-1:0;
     if(!direction&&event.key!=='Home'&&event.key!=='End')return;
     const buttons=Array.from(event.currentTarget.querySelectorAll('button'));
     if(!buttons.length)return;
     const current=buttons.findIndex(button=>button===event.target);
     const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(current+direction+buttons.length)%buttons.length;
     event.preventDefault();
     buttons[next].focus();
    }}>
    {matches.slice(0,visibleCount).map(person=>{
     const selected=selectedIds.includes(person.id);
     const initials=person.name.trim().split(/\s+/).slice(0,2).map(name=>name.charAt(0)).join('').toUpperCase();
     const identity=<>
      {searchable&&<span className={styles.avatar} aria-hidden="true">{initials}</span>}
      <span className={styles.identity}><strong>{person.name}</strong>{person.detail&&<small>{person.detail}</small>}</span>
     </>;
     return <li key={person.id}>
      {multiple?<label className={styles.personRow}>{identity}
       <input type="checkbox" checked={selected} onChange={()=>onPick(person.id)}/>
      </label>:<button type="button" className={styles.personRow} aria-pressed={selected} onClick={()=>{
       onPick(person.id);
       setSearch('');
       close();
      }}>{identity}{selected&&<Check className={styles.selectedIcon} size={20} aria-hidden="true"/>}</button>}
     </li>;
    })}
    {pageSize&&visibleCount<matches.length&&<li><button type="button" className={styles.personRow} onClick={()=>setVisibleCount(n=>n+pageSize)}>Show more {label.toLowerCase()}</button></li>}
   </ul>
   {!matches.length&&<p className={styles.empty}>{options.length?'No results match your search.':'No options available.'}</p>}
   {footer&&<div className={styles.footer}>{footer}<button type="button" className={styles.done} onClick={close}>Done</button></div>}
  </div>}
  {!compact&&<p className={styles.selection} role="status">{multiple
   ?`${chosen.length} ${chosen.length===1?'employee':'employees'} selected`
   :chosen[0]?`Selected: ${chosen[0].name}`:'Choose a time approver.'}</p>}
  {multiple&&!compact&&chosen.length>0&&<ul className={styles.chips} aria-label="Selected employees">
   {chosen.map(person=><li key={person.id}><button type="button" onClick={()=>onPick(person.id)} aria-label={'Deselect '+person.name}>
    {person.name}<X size={13} aria-hidden="true"/>
   </button></li>)}
  </ul>}
 </fieldset>;
}

