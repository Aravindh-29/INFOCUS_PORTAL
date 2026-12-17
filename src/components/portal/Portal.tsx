'use client';
import {highestRoleLabel} from './types';
import {useEffect,useRef,useState,useMemo} from 'react';
import {createLatestLoader} from '../../domain/latest-loader';
import {useSearchParams} from 'next/navigation';
import {UsersRound,Clock3,CalendarMinus,CalendarDays,LogOut,Menu,Check,CircleAlert,X,ChevronDown,Settings2,BarChart3,BriefcaseBusiness,ClipboardCheck} from 'lucide-react';
import type {Workspace} from './types';
import {localToday} from '../../domain/policy';
import {admin,canApprove,hr} from '../../domain/rules';
import Sidebar,{type NavigationSection} from './Sidebar';
import NotificationBell,{type NotificationTarget} from './NotificationBell';
import {openPortalView,setPortalOptions,timesheetReportsView,type ViewDetails} from './location';
import {markRequestOpened} from './notification-client';
import {Modal} from './ui';
import './navigation.css';
import './shell-preview.css';
import InfocusWordmarkAnimation from '../brand/InfocusWordmarkAnimation';
import PSPDetails from './PSPDetails';
import Time from './Time';
import ProjectPortfolio from './ProjectPortfolio';
import AzureIntegration from './AzureIntegration';
import Configuration from './Configuration';
import PeopleManagement from './PeopleManagement';
import Reports from './Reports';
import AuditLog from './AuditLog';
import './management.css';
import './list-views.css';
import LeaveManagement from './LeaveManagement';
import WorkFromHome from './WorkFromHome';
import SessionGuard from './SessionGuard';
import {checkSessionResponse} from './auth-client';
import noticeStyles from './PortalNotice.module.css';
const fullDateLabel=new Intl.DateTimeFormat('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
const shortDateLabel=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});

export default function Portal({initial,initialDate}:{initial:Workspace;initialDate:string}){
 const [requestCount,setRequestCount]=useState(0);
 const [approvalCount,setApprovalCount]=useState(0);
 const [wfhCounts,setWfhCounts]=useState({approvals:0,updates:0});
 const [data,setData]=useState(initial),[mobile,setMobile]=useState(false),[collapsed,setCollapsed]=useState(false),[notice,setNotice]=useState<{text:string;error:boolean}|null>(null),[pending,setPending]=useState(0);
 const search=useSearchParams(),main=useRef<HTMLElement>(null);
 const [today,setToday]=useState(initialDate);
 const [localGreeting,setLocalGreeting]=useState<string|null>(null);
 const timezone=data.policy.timezone;
 useEffect(()=>{
  const refreshDate=()=>setToday(localToday(timezone));
  refreshDate();
  const timer=window.setInterval(refreshDate,60_000);
  window.addEventListener('focus',refreshDate);
  return ()=>{window.clearInterval(timer);window.removeEventListener('focus',refreshDate)};
 },[timezone]);
 useEffect(()=>{
  function refreshGreeting(){
   const hour=new Date().getHours();
   setLocalGreeting(hour<12?'Good morning':hour<17?'Good afternoon':'Good evening');
  }
  refreshGreeting();
  const timer=window.setInterval(refreshGreeting,60_000);
  window.addEventListener('focus',refreshGreeting);
  document.addEventListener('visibilitychange',refreshGreeting);
  return ()=>{
   window.clearInterval(timer);
   window.removeEventListener('focus',refreshGreeting);
   document.removeEventListener('visibilitychange',refreshGreeting);
  };
 },[]);
 const [firstName,secondName]=data.actor.display_name.trim().split(/\s+/);
 const greetingName=secondName&&/^\p{L}\.?$/u.test(firstName)?secondName:firstName==='Employee'&&/^\d+$/.test(secondName)?data.actor.display_name:firstName;
 const greeting=(localGreeting??'Hi')+(greetingName?', '+greetingName:'');
 const displayDate=new Date(today+'T00:00:00Z');
 const [openedNotification,setOpenedNotification]=useState<NotificationTarget|null>(null);
 const isAdmin=admin(data.actor),isHR=hr(data.actor),review=canApprove(data.actor);
 const managementLabel=isAdmin?'Administration':isHR?'HR':undefined;
 const workspaceLoader=useMemo(()=>createLatestLoader(async()=>{const response=await fetch('/api/workspace',{cache:'no-store'});checkSessionResponse(response);const result=await response.json();if(!response.ok)throw new Error(result.error);return result as Workspace},setData),[]);
 const refresh=workspaceLoader.refresh;
 useEffect(()=>{workspaceLoader.invalidate();setData(initial)},[initial,workspaceLoader]);
 useEffect(()=>()=>workspaceLoader.invalidate(),[workspaceLoader]);
 async function mutate(url:string,body:unknown,method='POST'){
  workspaceLoader.invalidate();setPending(n=>n+1);
  try{
   const response=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   checkSessionResponse(response);
   const result=await response.json();
   if(!response.ok)throw new Error(result.error||'Unable to complete the request.');
   await refresh();
   const success=url==='/api/timesheets'&&method==='POST'?'Timesheet saved successfully.':
    url==='/api/leaves'&&method==='POST'?(result.status==='Approved'?'Leave approved automatically.':'Leave request submitted.'):'Changes saved successfully.';
   setNotice({text:success,error:false});
   return result;
  }catch(e){
   setNotice({text:e instanceof Error?e.message:'Unable to complete the request.',error:true});
   throw e;
  }finally{
   setPending(n=>n-1);
  }
 }
 useEffect(()=>{
  if(!notice||notice.error)return;
  const timer=window.setTimeout(()=>setNotice(current=>current===notice?null:current),3000);
  return ()=>window.clearTimeout(timer);
 },[notice]);
 const sections:NavigationSection[]=[
  {name:'PSP',subtitle:'Personal Staffing Page',icon:UsersRound,page:'Personal Staffing Page',tabs:[]},
  {name:'myTime',subtitle:'Timesheet management',icon:Clock3,tabs:[
   'Dashboard','Fill timesheet','Work from home',
  ]},
  {name:'Leave management',subtitle:'Plan. Request. Recharge.',icon:CalendarMinus,tabs:['Overview','My requests']},
 ];
 if(review)sections.push({name:'Approvals',subtitle:'Requests assigned to you',icon:ClipboardCheck,tabs:['Leave approvals','WFH approvals']});
 if(isHR)sections.push({
  name:'Workforce',subtitle:'People, projects and insights',icon:BarChart3,management:true,
  tabs:[timesheetReportsView,'Leave reports','Employee directory','Companies & projects'],
 });
 if(isAdmin)sections.push({
  name:'Administration',subtitle:'Company configuration',
  icon:Settings2,management:true,
  tabs:['Configuration','Users & access','Azure integration','Audit history'],
 });
 const savedSection=search.get('section'),savedView=search.get('view');
 const retiredAllowanceView=savedSection==='Leave management'&&savedView==='Entitlements & holidays';
 const legacyLeaveApprovals=savedView==='Leave approvals'&&savedSection==='Leave management';
 const retiredRegister=savedSection==='myTime'&&savedView==='Timesheet register'?timesheetReportsView:
  savedSection==='Leave management'&&savedView==='Leave register'?'Leave reports':null;
 const legacyReports=isHR&&savedSection==='Workforce'&&savedView==='Reports';
 const requestedSection=legacyLeaveApprovals?(review?'Approvals':'Leave management'):
  retiredAllowanceView&&isAdmin?'Administration':retiredRegister&&isHR?'Workforce':savedSection;
 const legacyWorkforceView=requestedSection==='Workforce'&&savedView==='Overview';
 const retiredTimeView=requestedSection==='myTime'&&['My timesheets','My submissions','Time approvals'].some(view=>view===savedView);
 const replacementView=legacyLeaveApprovals?(review?'Leave approvals':'My requests'):
  retiredAllowanceView?(isAdmin?'Configuration':'Overview'):
  legacyReports?(search.get('reportRows')==='leaves'?'Leave reports':timesheetReportsView):
  retiredRegister?(isHR?retiredRegister:savedSection==='myTime'?'Dashboard':'My requests'):
  retiredTimeView?'Dashboard':legacyWorkforceView&&isHR?timesheetReportsView:null;
 const requestedView=replacementView??(requestedSection==='Workforce'&&(savedView==='Project assignments'||savedView==='Approval hierarchy')?'Companies & projects':savedView);
 useEffect(()=>{
  if(!replacementView)return;
  setPortalOptions(retiredAllowanceView&&isAdmin
   ?{section:'Administration',view:replacementView,configTab:'leave'}
   :{section:requestedSection,view:replacementView});
 },[replacementView,retiredAllowanceView,isAdmin,requestedSection]);
 const valid=sections.some(item=>item.name===requestedSection&&(item.page===requestedView||item.tabs.some(label=>label===requestedView)));
 const landingPage=['Dashboard','Fill timesheet','Personal Staffing Page'].includes(data.policy.default_landing_page)?data.policy.default_landing_page:'Dashboard';
 const section=valid&&requestedSection?requestedSection:isHR?'Workforce':landingPage==='Personal Staffing Page'?'PSP':'myTime';
 const tab=valid&&requestedView?requestedView:isHR?timesheetReportsView:landingPage;
 const current=sections.find(item=>item.name===section)||sections[0];
 useEffect(()=>{
  if(tab!=='Users & access'&&tab!=='Employee directory')return;
  const reload=()=>{if(document.visibilityState==='visible')void refresh().catch(e=>setNotice({text:e instanceof Error?e.message:'Unable to refresh users.',error:true}))};
  reload();
  const timer=window.setInterval(reload,15_000);
  window.addEventListener('focus',reload);
  document.addEventListener('visibilitychange',reload);
  return ()=>{window.clearInterval(timer);window.removeEventListener('focus',reload);document.removeEventListener('visibilitychange',reload)};
 },[section,tab,refresh]);
 useEffect(()=>{main.current?.scrollTo({top:0})},[section,tab]);
 useEffect(()=>{
  function onBack(){setOpenedNotification(null);setMobile(false)}
  window.addEventListener('popstate',onBack);
  return ()=>window.removeEventListener('popstate',onBack);
 },[]);
 function navigate(s:string,t:string,details?:ViewDetails){
  setOpenedNotification(null);openPortalView(s,t,details);setMobile(false);
  if(s==='PSP')void markRequestOpened('profile',data.actor.id);
  if(s==='Approvals'||(s==='Leave management'&&t==='My requests'))void refresh().catch(()=>{});
  if(s==='Leave management'&&t==='Overview'){
   void markRequestOpened('leave_balance',data.actor.id);
   void refresh().catch(()=>{});
  }
 }
 function openNotified(target:NotificationTarget){
  setOpenedNotification(target);setMobile(false);void refresh().catch(()=>{});
  if(target.type==='leave'){
   if(target.leave.employee_id===data.actor.id)openPortalView('Leave management','My requests');
   else if(review)openPortalView('Approvals','Leave approvals');
  }
  else if(target.type==='profile')openPortalView('PSP','Personal Staffing Page');
  else if(target.type==='leave_balance')openPortalView('Leave management','Overview');
  else if(target.type==='wfh'){openPortalView(target.own?'myTime':'Approvals',target.own?'Work from home':'WFH approvals');setPortalOptions({wfhStatus:'all',wfhFrom:target.startsOn,wfhTo:target.endsOn});}
 }
 async function signOut(){await fetch('/api/auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});window.location.assign('/login')}
 function toggleNavigation(){if(window.matchMedia('(max-width: 700px)').matches)setMobile(!mobile);else setCollapsed(!collapsed)}
 return <div className={'app-shell portal-navigation shell-preview'+(collapsed?' sidebar-collapsed':'')} aria-busy={pending>0}>
 <SessionGuard/>
 <header className="topbar">
  <a className="brand portal-header-brand" href="/" aria-label="Infocus home"><InfocusWordmarkAnimation mode="intro"/><span>Consulting Services</span></a>
  <div className="portal-workspace-header">
   <button className="icon-button" onClick={toggleNavigation} aria-label="Toggle navigation" aria-controls="portal-sidebar"><Menu size={21}/></button>
   <div key={greeting} className="portal-header-greeting" data-ready={!!localGreeting}><strong title={greeting} style={{"--greeting-steps":Array.from(greeting).length} as React.CSSProperties}>{greeting}</strong><span style={{"--greeting-steps":12} as React.CSSProperties}>Welcome back</span></div>
  </div>
  <div className="topbar-right">
   <time className="portal-header-date" dateTime={today} title={fullDateLabel.format(displayDate)}>
    <CalendarDays size={20} aria-hidden="true"/>
    <span className="portal-header-date-full">{fullDateLabel.format(displayDate)}</span>
    <span className="portal-header-date-short">{shortDateLabel.format(displayDate)}</span>
   </time>
   <NotificationBell onWfhCounts={(approvals,updates)=>setWfhCounts({approvals,updates})} onRequestCount={setRequestCount} onApprovalCount={setApprovalCount} actorId={data.actor.id} timezone={timezone} onOpen={openNotified}/>
   <details className="portal-profile-menu">
    <summary aria-label={'Account menu for '+data.actor.display_name}><span className="avatar">{data.actor.display_name.split(' ').map(s=>s[0]).slice(0,2).join('')}</span><span className="identity"><strong>{data.actor.display_name}</strong><span>{highestRoleLabel(data.actor.roles)}</span></span><ChevronDown size={19}/></summary>
    <div className="portal-profile-dropdown"><span className="portal-profile-environment"><span className="live-dot"/>{data.localAuth?'Local workspace':'Connected workspace'}</span>{data.profile.auth_source==='local'&&<a href="/change-password">Change password</a>}<button onClick={signOut}><LogOut size={17}/>Sign out</button></div>
   </details>
  </div>
 </header>
 <Sidebar wfhCounts={wfhCounts} requestCount={requestCount} leaveCount={approvalCount} data={data} managementLabel={managementLabel} sections={sections} section={section} tab={tab} collapsed={collapsed&&!mobile} mobile={mobile} navigate={navigate} toggle={toggleNavigation} close={()=>setMobile(false)}/>
 <main className="main" ref={main}>{tab==='Work from home'?<WorkFromHome data={data}/>:tab==='WFH approvals'?<WorkFromHome data={data} mode="approvals"/>:section==='PSP'?<PSPDetails data={data} mutate={mutate}/>:section==='myTime'?<Time data={data} today={today} tab={tab} mutate={mutate} go={(t,details)=>navigate('myTime',t,details)}/>:section==='Administration'?(tab==='Azure integration'?<AzureIntegration/>:tab==='Configuration'?<Configuration data={data} mutate={mutate} initialTab={retiredAllowanceView?'leave':undefined}/>:tab==='Users & access'?<PeopleManagement data={data} mutate={mutate} refresh={refresh} admin/>:<AuditLog initialTimeZone={timezone}/>):section==='Workforce'?(tab===timesheetReportsView||tab==='Leave reports'?<Reports key={tab} data={data} kind={tab==='Leave reports'?'leave':'time'}/>:tab==='Employee directory'?<PeopleManagement data={data} mutate={mutate} refresh={refresh}/>:<ProjectPortfolio data={data} mutate={mutate}/>):<><LeaveManagement data={data} tab={tab} mutate={mutate} requestedLeave={openedNotification?.type==='leave'?openedNotification.leave:undefined}/></>}<footer className="page-footer"><span>INFOCUS · PEOPLE & PROJECTS</span><span>{current.subtitle} · {data.policy.timezone}</span></footer></main>
 {openedNotification?.type==='retired'&&<Modal title={openedNotification.title} close={()=>setOpenedNotification(null)}><p>{openedNotification.message}</p></Modal>}
 {notice&&<div className={noticeStyles.notice+(notice.error?' '+noticeStyles.error:'')}>
  <span className={noticeStyles.icon} aria-hidden="true">{notice.error?<CircleAlert size={21}/>:<Check size={22} strokeWidth={2.6}/>}</span>
  <span className={noticeStyles.text} role={notice.error?'alert':'status'}>{notice.text}</span>
  <button type="button" className={noticeStyles.dismiss} onClick={()=>setNotice(null)} aria-label="Dismiss notification"><X size={17} aria-hidden="true"/></button>
 </div>}
 </div>
}



