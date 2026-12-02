'use client';
import {profileRoleLabel} from './types';

import {useCallback,useLayoutEffect,useRef,useState} from 'react';
import {
 ChevronDown,LayoutDashboard,CalendarDays,CalendarPlus,CalendarCheck,Clock3,
 FileClock,Settings,ShieldUser,PanelLeftClose,
 PanelLeftOpen,LogOut,UsersRound,BriefcaseBusiness,X,type LucideIcon,
} from 'lucide-react';
import InfocusWordmarkAnimation from '../brand/InfocusWordmarkAnimation';
import type {Workspace} from './types';

export type NavigationSection={
 name:string;
 subtitle:string;
 icon:LucideIcon;
 tabs:string[];
 page?:string;
 management?:boolean;
};

const icons:Record<string,LucideIcon>={
 Dashboard:LayoutDashboard,
 'Fill timesheet':Clock3,
 Overview:CalendarDays,
 'My requests':CalendarPlus,
 'Leave approvals':CalendarCheck,
 'Leave reports':CalendarDays,
 'Employee directory':UsersRound,
 'Companies & projects':BriefcaseBusiness,
 Configuration:Settings,
 'Users & access':ShieldUser,
 'Audit history':FileClock,
};

type SidebarProps={
 data:Workspace;
 leaveCount:number;
 requestCount:number;
 managementLabel?:'Administration'|'HR';
 sections:NavigationSection[];
 section:string;
 tab:string;
 collapsed:boolean;
 mobile:boolean;
 navigate:(section:string,tab:string)=>void;
 toggle:()=>void;
 close:()=>void;
 signOut:()=>void;
};

export default function Sidebar({data,leaveCount,requestCount,managementLabel,sections,section,tab,collapsed,mobile,navigate,toggle,close,signOut}:SidebarProps){
 const groupNames=sections.filter(item=>item.tabs.length>0).map(item=>item.name).join('\n');
 const activeGroup=groupNames.split('\n').includes(section)?section:null;
 const storageKey='infocus.sidebar.'+data.actor.id;
 const [openSection,setOpenSection]=useState<string|null>(activeGroup);
 const [savedScrollTop,setSavedScrollTop]=useState<number|null>(null);
 const nav=useRef<HTMLElement>(null);
 const previousSection=useRef(section);

 useLayoutEffect(()=>{
  try{
   const group=sessionStorage.getItem(storageKey);
   if(group===''||(group&&groupNames.split('\n').includes(group)))setOpenSection(group||null);
   const top=Number(sessionStorage.getItem(storageKey+'.scroll'));
   if(Number.isFinite(top)&&top>0)setSavedScrollTop(top);
  }catch{}
 },[storageKey,groupNames]);
 useLayoutEffect(()=>{
  if(nav.current&&savedScrollTop!==null)nav.current.scrollTop=savedScrollTop;
 },[savedScrollTop]);

 const changeOpenSection=useCallback((group:string|null)=>{
  setOpenSection(group);
  try{sessionStorage.setItem(storageKey,group??'')}catch{}
 },[storageKey]);
 useLayoutEffect(()=>{
  if(previousSection.current===section)return;
  previousSection.current=section;
  changeOpenSection(activeGroup);
 },[activeGroup,changeOpenSection,section]);

 const initials=data.actor.display_name.split(' ').map(s=>s[0]).slice(0,2).join('');

 const approvals=sections.find(item=>item.name==='Approvals');

 function renderItem(item:NavigationSection,label:string){
  const TabIcon=icons[label]||item.icon;
  const targetSection=item.name;
  const active=targetSection===section&&tab===label;
  const count=label==='Leave approvals'?leaveCount:label==='My requests'?requestCount:0;
  return <button type="button" key={label} className={'portal-nav-item'+(active?' active':'')}
   onClick={()=>navigate(targetSection,label)} aria-current={active?'page':undefined}
   aria-label={collapsed?label:undefined} title={collapsed?label:undefined}>
   {label==='Azure integration'
    ? <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
       <path fill="#0078d4" d="M8 2h7L8.5 22H1.8z"/>
       <path fill="#005a9e" d="m9 15 7.5 7h5.7l-6.8-7z"/>
       <path fill="#28a8ea" d="M10.4 2h6.8l6.3 20h-6.9z"/>
      </svg>
    : <TabIcon size={19} strokeWidth={1.8}/>}
   <span className="portal-nav-item-label">{label}</span>
   {count>0&&<span className="portal-nav-count" aria-label={count+(label==='My requests'?' unread leave decisions':' unread approvals')}>{count>99?'99+':count}</span>}
  </button>;
 }

 function renderSection(item:NavigationSection){
  const Icon=item.icon;
  const page=item.page;
  if(page){
   return <section className="portal-nav-section" key={item.name}>
    <button type="button" className={'portal-nav-group-button'+(section===item.name?' current':'')}
     aria-label="PSP — Personal Staffing Page" title={collapsed?'PSP — Personal Staffing Page':undefined}
     aria-current={section===item.name?'page':undefined}
     onClick={()=>{changeOpenSection(null);navigate(item.name,page)}}>
     <Icon size={21} strokeWidth={1.8}/>
     <span className="portal-nav-group-label">PSP<small>Personal Staffing Page</small></span>
    </button>
   </section>;
  }

  const groupUnreadCount=item.name==='Approvals'?leaveCount:item.tabs.includes('My requests')?requestCount:0;
  const expanded=!collapsed&&openSection===item.name;
  const current=item.name===section&&item.tabs.includes(tab);
  const groupId='portal-group-'+item.name.toLowerCase().replaceAll(' ','-');
  const GroupTitle=managementLabel||approvals?'h3':'h2';
  return <section className="portal-nav-section" key={item.name} aria-label={item.name}>
   <GroupTitle className="portal-nav-group-title">
    <button type="button" className={'portal-nav-group-button'+(current?' current':'')+(expanded?' expanded':'')}
     aria-label={groupUnreadCount ? item.name+', '+groupUnreadCount+' unread' : item.name} title={collapsed?item.name:undefined}
     aria-expanded={expanded} aria-controls={groupId}
     onClick={()=>{
      if(collapsed){toggle();changeOpenSection(item.name)}
      else changeOpenSection(openSection===item.name?null:item.name);
     }}>
     <Icon size={21} strokeWidth={1.8}/>
     <span className="portal-nav-group-label">{item.name}</span>
     {groupUnreadCount>0&&<span className="portal-nav-count">{groupUnreadCount>99?'99+':groupUnreadCount}</span>}
     <ChevronDown size={17} className="portal-nav-chevron" aria-hidden="true"/>
    </button>
   </GroupTitle>
   <div id={groupId} className="portal-nav-children" hidden={!expanded}>
    {item.tabs.map(label=>renderItem(item,label))}
   </div>
  </section>;
 }

 return <>
  {mobile&&<button className="portal-nav-backdrop" onClick={close} aria-label="Close navigation"/>}
  <aside id="portal-sidebar" className={'portal-sidebar'+(mobile?' open':'')} aria-label="Workspace navigation">
   <div className="portal-sidebar-brand">
    <a href="/" className="brand" aria-label="Infocus home">
     {collapsed?<span className="portal-brand-monogram" aria-hidden="true">I</span>:<><InfocusWordmarkAnimation mode="intro"/><span>Consulting Services</span></>}
    </a>
    <button className="icon-button portal-mobile-close" onClick={close} aria-label="Close sidebar"><X size={20}/></button>
   </div>
   <nav className="portal-sidebar-nav" aria-label="Portal sections" ref={nav} onScroll={event=>{
    try{sessionStorage.setItem(storageKey+'.scroll',String(event.currentTarget.scrollTop))}catch{}
   }}>
    {managementLabel||approvals?
     <div className="portal-nav-category" role="group" aria-label="Employee workspace">
      <h2 className="portal-nav-heading">Employee</h2>
      {sections.filter(item=>!item.management&&item!==approvals).map(renderSection)}
     </div>
     :<div className="portal-nav-category">{sections.filter(item=>item!==approvals).map(renderSection)}</div>}
    {approvals&&<div className="portal-nav-category" role="group" aria-labelledby="portal-approvals-heading">
     <h2 className="portal-nav-heading" id="portal-approvals-heading">{approvals.name}</h2>
     {renderSection(approvals)}
    </div>}
    {managementLabel&&
     <div className="portal-nav-category" role="group" aria-label={managementLabel+' workspace'}>
      <h2 className="portal-nav-heading">{managementLabel}</h2>
      {sections.filter(item=>item.management).map(renderSection)}
     </div>}
   </nav>
   <div className="portal-sidebar-footer">
    <div className="portal-sidebar-user">
     <span className="portal-sidebar-avatar" aria-hidden="true">{initials}</span>
     <div className="portal-sidebar-user-info"><strong>{data.actor.display_name}</strong><span>{profileRoleLabel(data.actor.roles)}</span></div>
     <button className="icon-button portal-sidebar-logout" aria-label="Sign out from sidebar" title="Sign out" onClick={signOut}><LogOut size={17}/></button>
    </div>
    <button className="portal-sidebar-collapse" type="button" onClick={toggle} aria-label={collapsed?'Expand sidebar':'Collapse sidebar'} aria-expanded={!collapsed} aria-controls="portal-sidebar">
     {collapsed?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}<span>{collapsed?'Expand navigation':'Collapse navigation'}</span>
    </button>
   </div>
  </aside>
 </>;
}
