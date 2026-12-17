'use client';
import EmployeeEmail from './EmployeeEmail';
import EmployeeLeaveDetails from './EmployeeLeaveDetails';
import EmployeeWfhDetails from './EmployeeWfhDetails';

import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {ArrowDownUp,ArrowLeft,ArrowRight,BriefcaseBusiness,Building2,CalendarDays,ChevronDown,GitBranch,IdCard,Maximize2,Minimize2,Pencil,Plus,RefreshCw,RotateCcw,Search,ShieldCheck,SlidersHorizontal,UserCheck,UsersRound} from 'lucide-react';
import {localToday} from '@/domain/policy';
import {applicationRoleOptions,dateLabel,type Assignment,type Person,type Project,type Workspace} from './types';
import {Empty,Panel} from './ui';
import SearchPicker from './SearchPicker';
import styles from './EmployeeDirectory.module.css';

const collator=new Intl.Collator('en',{sensitivity:'base',numeric:true});
const rolePriority=['Admin','HR','Approver','Employee'];
const sourceLabel=(person:Person)=>person.auth_source==='entra'?'Microsoft Entra ID':'Local';
const statusOf=(person:Person)=>person.employment_status??'Active';
const initials=(name:string)=>name.trim().split(/\s+/).slice(0,2).map(word=>word.charAt(0)).join('').toUpperCase();
const assignmentState=(assignment:Assignment,today:string):'Ended'|'Upcoming'|'Current'=>assignment.entry_cutoff||(assignment.ends_on&&assignment.ends_on<today)
 ?'Ended':assignment.starts_on>today?'Upcoming':'Current';
const sortFields=[
 {id:'name',label:'Name'},{id:'number',label:'Employee ID'},{id:'email',label:'Email'},
 {id:'department',label:'Department'},{id:'title',label:'Job title'},{id:'project',label:'Project'},
 {id:'role',label:'Role'},{id:'status',label:'Status'},{id:'location',label:'Location'},
 {id:'source',label:'Identity source'},{id:'joined',label:'Date joined'},
] as const;
const directoryDefaults={query:'',project:'',projectCount:'',projectMatch:'any',department:'',role:'',status:'',source:'',sort:'name',order:'asc',hierarchy:''};
type Filters=typeof directoryDefaults;
export type DirectoryChanges=Partial<Filters>|((current:Filters)=>Partial<Filters>);

export function readDirectoryFilters(value:string|null){
 const params=new URLSearchParams(value??'');
 const filters={...directoryDefaults};
 for(const key of Object.keys(filters) as (keyof Filters)[])filters[key]=params.get(key)??filters[key];
 if(filters.project==='unassigned'){
  filters.project='';
  filters.projectCount='unassigned';
 }
 return filters;
}

function Avatar({person}:{person:Person}){
 return <span className={styles.avatar} data-role={rolePriority.find(role=>person.roles.includes(role))} aria-hidden="true">{initials(person.display_name)}</span>;
}
function Roles({roles}:{roles:string[]}){
 return roles.length?<span className={styles.badges}>{roles.map(role=><span key={role} className={styles.role} data-role={role}>{roleLabel(role)}</span>)}</span>:<span className={styles.muted}>No roles</span>;
}
const roleLabel=(role:string)=>role==='Approver'?'Manager / Approver':role;
function Status({label}:{label:string}){
 return <span className={styles.status} data-status={label}>{label}</span>;
}
function SummaryCard({label,value,tone,detail,children}:{label:string;value:number;tone:string;detail:string;children:ReactNode}){
 return <Panel><div className={styles.statContent} data-tone={tone}>
  <span className={styles.statIcon} aria-hidden="true">{children}</span><div><span>{label}</span><strong>{value}</strong><small>{detail}</small></div>
 </div></Panel>;
}

function CurrentProjects({projects,employeeName}:{projects:Project[];employeeName:string}){
 const id=useId();
 const trigger=useRef<HTMLButtonElement>(null);
 const popup=useRef<HTMLDivElement>(null);
 const [open,setOpen]=useState(false);

 function position(){
  const anchor=trigger.current,card=popup.current;
  if(!anchor||!card||!card.matches(':popover-open'))return;
  const rect=anchor.getBoundingClientRect();
  const viewport=window.visualViewport;
  const left=viewport?.offsetLeft??0,top=viewport?.offsetTop??0;
  const right=left+(viewport?.width??window.innerWidth),bottom=top+(viewport?.height??window.innerHeight);
  const above=rect.top-top-12,below=bottom-rect.bottom-12;
  card.style.maxHeight=Math.min(360,Math.max(above,below))+'px';
  const upwards=below<card.offsetHeight&&above>below;
  card.style.left=Math.max(left+8,Math.min(rect.left,right-card.offsetWidth-8))+'px';
  card.style.top=(upwards?rect.top-card.offsetHeight-6:rect.bottom+6)+'px';
 }

 useEffect(()=>{
  if(!open)return;
  function closeOnScroll(event:Event){
   const card=popup.current;
   if(event.target instanceof Node&&card?.contains(event.target))return;
   if(card?.matches(':popover-open'))card.hidePopover();
  }
  window.addEventListener('scroll',closeOnScroll,true);
  window.addEventListener('resize',position);
  window.visualViewport?.addEventListener('resize',position);
  return ()=>{
   window.removeEventListener('scroll',closeOnScroll,true);
   window.removeEventListener('resize',position);
   window.visualViewport?.removeEventListener('resize',position);
  };
 },[open]);

 if(!projects.length)return <span className={styles.muted}>Unassigned</span>;
 const count=projects.length;
 const label=`${count} ${count===1?'project':'projects'}`;
 return <>
  <button type="button" ref={trigger} className={styles.projectTrigger} aria-expanded={open} aria-controls={id}
   aria-label={`View ${label} for ${employeeName}`} popoverTarget={id} popoverTargetAction="toggle">
   <BriefcaseBusiness size={16} aria-hidden="true"/><span>{label}</span><ChevronDown size={16} aria-hidden="true"/></button>
  <div id={id} ref={popup} popover="auto" className={styles.projectPopover} role="region" aria-label={`${employeeName} current projects`}
   onToggle={event=>{if(event.newState==='open')position();setOpen(event.newState==='open')}}>
   <header><div><strong>Current projects</strong><small>{employeeName}</small></div><span>{label}</span></header>
   <ul>{projects.map(project=><li key={project.id}>
    <span className={styles.projectListIcon}><BriefcaseBusiness size={17} aria-hidden="true"/></span>
    <div><strong>{project.name}</strong>{project.company_name&&<small>{project.company_name}</small>}</div>
   </li>)}</ul>
  </div>
 </>;
}

type DirectoryProps={data:Workspace;filters:Filters;update:(changes:DirectoryChanges)=>void;onOpen:(person:Person)=>void};

function useDirectoryPaging<T>(rows:T[],filters:Filters){
 const [requestedPage,setPage]=useState(1);
 const [pageSize,setSize]=useState(25);
 const [horizontalOverflow,setHorizontalOverflow]=useState(true);
 const filterKey=JSON.stringify(filters);
 const pageCount=Math.max(1,Math.ceil(rows.length/pageSize));
 const page=Math.min(requestedPage,pageCount);
 const scrollRef=useRef<HTMLDivElement>(null);
 const pageNavigation=useRef(false);
 useEffect(()=>setPage(1),[filterKey]);
 useEffect(()=>setPage(current=>Math.min(current,pageCount)),[pageCount]);
 useEffect(()=>{
  if(pageNavigation.current){
   pageNavigation.current=false;
   scrollRef.current?.parentElement?.scrollIntoView({block:'start'});
  }
 },[page,pageSize]);
 useEffect(()=>{
  const region=scrollRef.current;
  const table=region?.querySelector('table');
  if(!region||!table)return;
  function measure(){if(region&&table)setHorizontalOverflow(table.getBoundingClientRect().width>region.clientWidth+1)}
  measure();
  const observer=new ResizeObserver(measure);
  observer.observe(region);
  observer.observe(table);
  return ()=>observer.disconnect();
 },[rows.length,page,pageSize]);
 return {page,pageSize,pageCount,setPage:(next:number)=>{pageNavigation.current=true;setPage(next)},
  setPageSize:(size:number)=>{pageNavigation.current=true;setSize(size);setPage(1)},scrollRef,horizontalOverflow,
  pageRows:rows.slice((page-1)*pageSize,page*pageSize)};
}

function DirectoryPager({matched,total,label,page,pageSize,pageCount,setPage,setPageSize}:{
 matched:number;total:number;label:string;page:number;pageSize:number;pageCount:number;setPage:(page:number)=>void;setPageSize:(size:number)=>void;
}){
 const first=matched?(page-1)*pageSize+1:0;
 const last=Math.min(page*pageSize,matched);
 const range=first===last?String(first):`${first}–${last}`;
 return <footer className={styles.directoryFooter}>
  <span>Showing {range} of {matched} {matched===1?label.slice(0,-1):label}{matched!==total?` (${total} total)`:''}</span>
  <div className={styles.pagerControls}>
   <label>Rows per page <select aria-label="Rows per page" value={pageSize} onChange={event=>setPageSize(Number(event.target.value))}>
    {[5,10,20,25,50,100].map(size=><option key={size} value={size}>{size}</option>)}
   </select></label>
   <button type="button" className="secondary" disabled={page<=1} onClick={()=>setPage(page-1)}>Previous</button>
   <span>Page {page} of {pageCount}</span>
   <button type="button" className="secondary" disabled={page>=pageCount} onClick={()=>setPage(page+1)}>Next</button>
  </div>
 </footer>;
}

function DirectoryHeaderActions({count,expanded,onToggle}:{count:number;expanded:boolean;onToggle:()=>void}){
 return <div className={styles.directoryHeaderActions}>
  <span className={styles.count} role="status">{count} {count===1?'result':'results'}</span>
  <button type="button" className={`secondary ${styles.expandTable}`} title={expanded?'Show summary cards and filters':'Use the full page height for the table'} aria-pressed={expanded} onClick={onToggle}>
   {expanded?<Minimize2 size={15} aria-hidden="true"/>:<Maximize2 size={15} aria-hidden="true"/>}{expanded?'Restore view':'Expand table'}
  </button>
 </div>;
}

function SummaryToggle({expanded,onToggle}:{expanded:boolean;onToggle:()=>void}){
 return <button type="button" className="secondary" aria-expanded={expanded} onClick={onToggle}>
  <ChevronDown size={17} aria-hidden="true" style={{transform:expanded?'rotate(180deg)':undefined}}/>{expanded?'Hide summary':'Show summary'}
 </button>;
}

export function UsersAccess({data,filters,update,onOpen,onHierarchy,create,refresh,refreshing}:DirectoryProps&{onHierarchy:(person:Person)=>void;create:()=>void;refresh:()=>void;refreshing:boolean}){
 const [expanded,setExpanded]=useState(false);
 const [showSummary,setShowSummary]=useState(true);
 const hierarchy=new Map(data.hierarchy.map(item=>[item.employee_id,item]));
 const departments=[...new Set(data.people.map(person=>person.department).filter(Boolean))].sort(collator.compare);
 const rolesInUse=new Set(data.people.flatMap(person=>person.roles)).size;
 const definedHierarchies=data.people.filter(person=>hierarchy.get(person.id)?.defined).length;
 const hasFilters=!!(filters.query||filters.role||filters.status||filters.department||filters.hierarchy);
 const query=filters.query.trim().toLowerCase();
 const users=data.people.filter(person=>{
  const defined=hierarchy.get(person.id)?.defined??false;
  return [person.display_name,person.employee_number,person.email]
   .some(value=>value?.toLowerCase().includes(query))
   &&(!filters.department||person.department===filters.department)
   &&(!filters.role||person.roles.includes(filters.role))
   &&(!filters.status||statusOf(person)===filters.status)
   &&(!filters.hierarchy||filters.hierarchy===(defined?'defined':'undefined'));
 }).sort((left,right)=>collator.compare(left.display_name,right.display_name)||left.id.localeCompare(right.id));
 const paging=useDirectoryPaging(users,filters);

 return <div className={styles.directoryPage} data-expanded={expanded}>
  <div className={styles.directoryControls}>
  <header className={`page-heading ${styles.userHeading}`}>
   <div><h1>Users &amp; access</h1><p>Manage accounts, roles and approval hierarchies.</p></div>
   <div className={styles.userHeadingActions}>
    <SummaryToggle expanded={showSummary} onToggle={()=>setShowSummary(value=>!value)}/>
    <button type="button" className="secondary" onClick={refresh} disabled={refreshing} aria-busy={refreshing}><RefreshCw size={17} aria-hidden="true" className={refreshing?styles.refreshing:undefined}/>{refreshing?'Refreshing…':'Refresh users'}</button>
    {data.localAuth&&<button type="button" className="primary" onClick={create}><Plus size={17} aria-hidden="true"/>Create local user</button>}
   </div>
  </header>
  {showSummary&&<div className={styles.stats}>
   <SummaryCard label="Total users" value={data.people.length} tone="orange" detail="All portal accounts"><UsersRound size={24}/></SummaryCard>
   <SummaryCard label="Active users" value={data.people.filter(person=>statusOf(person)==='Active').length} tone="green" detail="Enabled accounts"><UserCheck size={24}/></SummaryCard>
   <SummaryCard label="Roles in use" value={rolesInUse} tone="blue" detail="Distinct application roles"><ShieldCheck size={24}/></SummaryCard>
   <SummaryCard label="Defined hierarchies" value={definedHierarchies} tone="purple" detail="Approval hierarchy complete"><GitBranch size={24}/></SummaryCard>
  </div>}
  <Panel className={styles.toolbar}><div className={styles.userToolbar}>
   <label className={styles.searchInput}><Search size={19} aria-hidden="true"/>
    <input aria-label="Search users" type="search" value={filters.query} onChange={event=>update({query:event.target.value})} placeholder="Search name, employee ID or email…"/>
   </label>
   <SearchPicker label="Filter by role" compact searchable={false}
    options={[{id:'',name:'All roles'},...applicationRoleOptions]} selectedIds={[filters.role]} placeholder="All roles"
    onPick={role=>update({role})}/>
   <SearchPicker label="Filter by status" compact searchable={false} options={[{id:'',name:'All statuses'},{id:'Active',name:'Active'},{id:'Inactive',name:'Inactive'}]}
    selectedIds={[filters.status]} placeholder="All statuses" onPick={status=>update({status})}/>
   <SearchPicker label="Filter by department" compact options={[{id:'',name:'All departments'},...departments.map(name=>({id:name,name}))]}
    selectedIds={[filters.department]} placeholder="Search departments…" onPick={department=>update({department})}/>
   <SearchPicker label="Filter by hierarchy" compact searchable={false} options={[{id:'',name:'All hierarchies'},{id:'defined',name:'Defined'},{id:'undefined',name:'Not defined'}]}
    selectedIds={[filters.hierarchy]} placeholder="All hierarchies" onPick={hierarchy=>update({hierarchy})}/>
   <button type="button" className={`secondary ${styles.resetFilters}`} aria-label="Reset filters" title="Reset filters" disabled={!hasFilters}
    onClick={()=>update({query:'',role:'',status:'',department:'',hierarchy:''})}><RotateCcw size={16} aria-hidden="true"/></button>
  </div></Panel>
  </div>
  <Panel className={styles.userDirectory}>
   <header className="panel-header"><h2>All users</h2><DirectoryHeaderActions count={users.length} expanded={expanded} onToggle={()=>setExpanded(value=>!value)}/></header>
   {users.length?<div ref={paging.scrollRef} className={'table-scroll '+styles.directoryScroll} data-horizontal-overflow={paging.horizontalOverflow} role="region" aria-label="All users table" tabIndex={0}><table className={styles.userTable} aria-label="All users">
    <thead><tr><th scope="col">Name</th><th scope="col">Employee ID</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Department</th><th scope="col">Status</th><th scope="col">Hierarchy defined</th><th scope="col">Actions</th></tr></thead>
    <tbody>{paging.pageRows.map(person=>{
     const relation=hierarchy.get(person.id);
     return <tr key={person.id}>
      <td><div className={styles.identity}><Avatar person={person}/><strong className={styles.userName} title={person.display_name}>{person.display_name.trim()||<span className={styles.missing}>Name missing</span>}</strong></div></td>
      <td data-label="Employee ID">{person.employee_number?.trim()||<span className={styles.missing}>Missing</span>}</td>
      <td data-label="Email">{person.email?.trim()?<EmployeeEmail key={person.email} email={person.email}/>:<span className={styles.missing}>Missing</span>}</td>
      <td data-label="Role">{person.roles.length?<><Roles roles={person.roles}/>{person.roles.length>1&&<small className={styles.missing}>Choose one role</small>}</>:<span className={styles.missing}>Missing</span>}</td>
      <td data-label="Department"><span>{person.department?.trim()||<span className={styles.missing}>Missing</span>}{person.job_title?.trim()?<small>{person.job_title}</small>:<small className={styles.missing}>Job title missing</small>}</span></td>
      <td data-label="Status"><span>{person.employment_status?<Status label={statusOf(person)}/>:<span className={styles.missing}>Missing</span>}<small>{sourceLabel(person)}</small></span></td>
      <td data-label="Hierarchy defined"><span><span className={styles.hierarchyStatus} data-defined={!!relation?.defined}>{relation?.defined?'Defined':'Not defined'}</span>
       {relation?.defined&&<small>{relation.manager_name}</small>}</span></td>
      <td><div className={styles.userActions}>
       <button type="button" className={`${styles.open} ${styles.editUser}`} onClick={()=>onOpen(person)} aria-label={'View / Edit '+person.display_name}><Pencil size={15} aria-hidden="true"/>View / Edit</button>
       <button type="button" className={styles.open} onClick={()=>onHierarchy(person)} aria-label={'Define hierarchy for '+person.display_name}><GitBranch size={15} aria-hidden="true"/>Define hierarchy</button>
      </div></td>
     </tr>;
    })}</tbody>
   </table></div>:<div className={styles.directoryScroll}><Empty title="No users match these filters">Try a different search or filter.</Empty></div>}
   <DirectoryPager {...paging} matched={users.length} total={data.people.length} label="users"/>
  </Panel>
 </div>;
}

export function EmployeeDirectory({data,filters,update,onOpen}:DirectoryProps){
 const [expanded,setExpanded]=useState(false);
 const [showSummary,setShowSummary]=useState(true);
 const [moreFilters,setMoreFilters]=useState(false);
 const today=localToday(data.policy.timezone);
 const projects=data.projects.filter(project=>!project.deleted_on);
 const projectsById=new Map(projects.map(project=>[project.id,project]));
 const selectedProjects=filters.project.split(',').filter(id=>projectsById.has(id));
 const projectSelection=selectedProjects.length===0?'All projects':selectedProjects.length===1
  ?projects.find(project=>project.id===selectedProjects[0])?.name:`${selectedProjects.length} projects selected`;
 const projectsByEmployee=new Map<string,Map<string,Project>>();
 for(const assignment of data.assignments){
  const project=projectsById.get(assignment.project_id);
  if(!project||assignmentState(assignment,today)!=='Current')continue;
  const assigned=projectsByEmployee.get(assignment.employee_id)??new Map<string,Project>();
  assigned.set(project.id,project);
  projectsByEmployee.set(assignment.employee_id,assigned);
 }
 const departments=[...new Set(data.people.map(person=>person.department).filter(Boolean))].sort(collator.compare);
 const roles=[...new Set(data.people.flatMap(person=>person.roles))].sort(collator.compare);
 const sortField=sortFields.find(field=>field.id===filters.sort);
 const query=filters.query.trim().toLowerCase();
 const sorted=data.people.map(person=>{
  const assignments=projectsByEmployee.get(person.id);
  const currentProjects=[...(assignments?.values()??[])].sort((a,b)=>collator.compare(a.name,b.name)||collator.compare(a.company_name,b.company_name));
  const projectNames=currentProjects.map(project=>project.name);
  const sortValues={
   name:person.display_name,number:person.employee_number,email:person.email,department:person.department,
   title:person.job_title,project:projectNames[0],role:[...person.roles].sort(collator.compare)[0],
   status:statusOf(person),location:person.location,source:sourceLabel(person),joined:person.joined_on?.slice(0,10),
  };
  return {person,assignments,projectNames,currentProjects,sortValue:sortValues[sortField?.id??'name']??''};
 }).filter(({person,assignments,projectNames})=>{
  const matchesSearch=[person.display_name,person.email,person.employee_number,person.department,person.job_title,person.location,...person.roles,...projectNames]
   .some(value=>value?.toLowerCase().includes(query));
  const matchesProject=!selectedProjects.length||(filters.projectMatch==='all'
   ?selectedProjects.every(id=>assignments?.has(id)):selectedProjects.some(id=>assignments?.has(id)));
  const count=assignments?.size??0;
  const matchesCount=filters.projectCount==='multiple'?count>=2:filters.projectCount==='one'?count===1:filters.projectCount==='unassigned'?count===0:true;
  return matchesSearch&&matchesProject&&matchesCount&&(!filters.department||person.department===filters.department)
   &&(!filters.role||person.roles.includes(filters.role))&&(!filters.status||statusOf(person)===filters.status)
   &&(!filters.source||person.auth_source===filters.source);
 }).sort((left,right)=>{
  if(!left.sortValue&&right.sortValue)return 1;
  if(left.sortValue&&!right.sortValue)return -1;
  return collator.compare(left.sortValue,right.sortValue)*(filters.order==='desc'?-1:1)
   ||collator.compare(left.person.display_name,right.person.display_name)||left.person.id.localeCompare(right.person.id);
 });
 const selectedFilters=Object.entries(directoryDefaults).some(([key,value])=>filters[key as keyof Filters]!==value);
 const advancedCount=(['projectCount','source','sort','order'] as const).filter(key=>filters[key]!==directoryDefaults[key]).length;
 const paging=useDirectoryPaging(sorted,filters);

 function change(key:keyof Filters,value:string){update({[key]:value})}
 function toggleProject(id:string){
  update(current=>{
   const selected=new Set(current.project.split(',').filter(projectId=>projectsById.has(projectId)));
   if(selected.has(id))selected.delete(id);
   else selected.add(id);
   return {project:[...selected].join(',')};
  });
 }

 return <div className={styles.directoryPage} data-expanded={expanded}>
  <div className={styles.directoryControls}>
  <header className="page-heading">
   <div>
    <h1>Employee directory</h1>
    <p>Find employees by project, department, or role.</p>
   </div>
   <SummaryToggle expanded={showSummary} onToggle={()=>setShowSummary(value=>!value)}/>
  </header>
  {showSummary&&<div className={styles.stats}>
   <SummaryCard label="Total employees" value={data.people.length} tone="orange" detail="All employee accounts"><UsersRound size={24}/></SummaryCard>
   <SummaryCard label="Active employees" value={data.people.filter(person=>statusOf(person)==='Active').length} tone="green" detail="Enabled accounts"><UserCheck size={24}/></SummaryCard>
   <SummaryCard label="Employees with projects" value={projectsByEmployee.size} tone="blue" detail="Currently staffed"><BriefcaseBusiness size={24}/></SummaryCard>
   <SummaryCard label="Roles in use" value={roles.length} tone="purple" detail="Distinct application roles"><ShieldCheck size={24}/></SummaryCard>
  </div>}
  <Panel className={styles.toolbar}>
   <div className={styles.filters}>
    <label className={styles.search}>
     <span className={styles.visuallyHidden}>Search employees</span>
     <span className={styles.searchInput}><Search size={18} aria-hidden="true"/>
      <input aria-label="Search employees" type="search" value={filters.query} onChange={event=>change('query',event.target.value)} placeholder="Name, email, employee ID or project…"/>
     </span>
    </label>
    <SearchPicker label="Project" compact multiple options={projects.map(project=>({id:project.id,name:project.name,detail:project.company_name}))}
     selectedIds={selectedProjects} selectionLabel={projectSelection} placeholder="Search projects…" onPick={toggleProject}
     footer={<div className={styles.projectOptions}>
      <label>Match <select aria-label="Match selected projects" value={filters.projectMatch} onChange={event=>change('projectMatch',event.target.value)}>
       <option value="any">Any selected</option><option value="all">All selected</option>
      </select></label>
      <button type="button" className="text-button" disabled={!selectedProjects.length} onClick={()=>change('project','')}>Clear</button>
     </div>}/>
    <SearchPicker label="Department" compact options={[{id:'',name:'All departments'},...departments.map(name=>({id:name,name}))]}
     selectedIds={[filters.department]} placeholder="Search departments…" onPick={value=>change('department',value)}/>
    <SearchPicker label="Role" compact searchable={false} options={[{id:'',name:'All roles'},...applicationRoleOptions]}
     selectedIds={[filters.role]} placeholder="All roles" onPick={value=>change('role',value)}/>
    <SearchPicker label="Status" compact searchable={false} options={[{id:'',name:'All statuses'},{id:'Active',name:'Active'},{id:'Inactive',name:'Inactive'}]}
     selectedIds={[filters.status]} placeholder="All statuses" onPick={value=>change('status',value)}/>
    <button type="button" className={`secondary ${styles.moreFilters}`} aria-expanded={moreFilters} aria-controls="employee-directory-more-filters"
     onClick={()=>setMoreFilters(value=>!value)}><SlidersHorizontal size={16} aria-hidden="true"/>More filters{advancedCount>0?` (${advancedCount})`:''}</button>
    <button type="button" className={`secondary ${styles.resetFilters}`} aria-label="Reset filters" title="Reset filters"
     disabled={!selectedFilters} onClick={()=>update(directoryDefaults)}><RotateCcw size={16} aria-hidden="true"/></button>
   </div>
   {moreFilters&&<div id="employee-directory-more-filters" className={styles.sortbar}>
    <label className={styles.filter}>Project count<select value={filters.projectCount} onChange={event=>change('projectCount',event.target.value)}>
     <option value="">Any project count</option><option value="multiple">Multiple projects (2+)</option>
     <option value="one">One project</option><option value="unassigned">Unassigned</option>
    </select></label>
    <label className={styles.filter}>Identity source<select value={filters.source} onChange={event=>change('source',event.target.value)}>
     <option value="">All sources</option><option value="local">Local</option><option value="entra">Microsoft Entra ID</option>
    </select></label>
    <label className={styles.filter}><span><ArrowDownUp size={15} aria-hidden="true"/> Sort by</span><select value={sortField?.id??'name'} onChange={event=>change('sort',event.target.value)}>
     {sortFields.map(field=><option key={field.id} value={field.id}>{field.label}</option>)}
    </select></label>
    <label className={styles.filter}>Order<select value={filters.order} onChange={event=>change('order',event.target.value)}>
     <option value="asc">Ascending</option><option value="desc">Descending</option>
    </select></label>
   </div>}
  </Panel>
  </div>
  <Panel className={styles.directory}>
   <header className="panel-header">
    <h2>Employees</h2>
    <DirectoryHeaderActions count={sorted.length} expanded={expanded} onToggle={()=>setExpanded(value=>!value)}/>
   </header>
   {sorted.length?<div ref={paging.scrollRef} className={'table-scroll '+styles.directoryScroll} data-horizontal-overflow={paging.horizontalOverflow} role="region" aria-label="Employee directory table" tabIndex={0}><table className={styles.table} aria-label="Employee directory">
    <thead><tr><th scope="col">Employee</th><th scope="col">Employee ID</th><th scope="col">Email</th><th scope="col">Department / Title</th><th scope="col">Current projects</th><th scope="col">Roles</th><th scope="col">Status / Source</th><th scope="col">Action</th></tr></thead>
    <tbody>{paging.pageRows.map(({person,currentProjects})=><tr key={person.id}>
     <td><div className={styles.identity}><Avatar person={person}/><strong>{person.display_name}</strong></div></td>
     <td data-label="Employee ID">{person.employee_number||'—'}</td>
     <td data-label="Email" className={styles.directoryEmail}>{person.email||'—'}</td>
     <td data-label="Department / title"><span>{person.department||'—'}{person.job_title&&<small>{person.job_title}</small>}</span></td>
     <td data-label="Current projects"><CurrentProjects projects={currentProjects} employeeName={person.display_name}/></td>
     <td data-label="Roles"><Roles roles={person.roles}/></td>
     <td data-label="Status / source"><span><Status label={statusOf(person)}/><small>{sourceLabel(person)}</small></span></td>
     <td><button type="button" className={styles.open} onClick={()=>onOpen(person)} aria-label={'View profile for '+person.display_name}>
      View profile<ArrowRight size={15} aria-hidden="true"/>
     </button></td>
    </tr>)}</tbody>
   </table></div>:<div className={styles.directoryScroll}><Empty title="No employees match these filters">Try a different search or reset the filters.</Empty></div>}
   <DirectoryPager {...paging} matched={sorted.length} total={data.people.length} label="employees"/>
  </Panel>
 </div>;
}

export function EmployeeProfile({person,data,back}:{person:Person;data:Workspace;back:()=>void}){
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus({preventScroll:true})},[person.id]);
 const today=localToday(data.policy.timezone);
 const relation=data.hierarchy.find(item=>item.employee_id===person.id);
 const order={Current:0,Upcoming:1,Ended:2};
 const assignments=data.assignments.filter(assignment=>assignment.employee_id===person.id)
  .map(assignment=>({assignment,status:assignmentState(assignment,today)}))
  .sort((left,right)=>order[left.status]-order[right.status]||collator.compare(left.assignment.project_name,right.assignment.project_name));
 const details=[
  ['Employee ID',person.employee_number],['Work location',person.location],['Phone',person.phone],['Primary skill',person.primary_skill],
  ['Department',person.department],['Job title',person.job_title],['Date joined',person.joined_on?dateLabel(person.joined_on):''],
  ['Employment type',person.employment_type],['Work arrangement',person.work_arrangement],['Identity source',sourceLabel(person)],
 ];

 return <div className={styles.profile}>
  <button type="button" className={styles.back} onClick={back}><ArrowLeft size={17}/>Back to employee directory</button>
  <Panel className={styles.profileHeader}>
   <Avatar person={person}/>
   <div className={styles.profileIdentity}>
    <h1 ref={heading} tabIndex={-1}>{person.display_name}</h1>
    {(person.job_title||person.department)&&<p>{[person.job_title,person.department].filter(Boolean).join(' · ')}</p>}
    {person.email&&<a href={'mailto:'+person.email}>{person.email}</a>}
   </div>
   <div className={styles.profileStatus}><Status label={statusOf(person)}/><Roles roles={person.roles}/></div>
  </Panel>
  <div className={styles.profileGrid}>
   <Panel className={styles.profilePanel}>
    <h2><IdCard size={21} aria-hidden="true"/>Employee details</h2>
    <dl className={styles.detailGrid}>{details.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'—'}</dd></div>)}</dl>
   </Panel>
   <Panel className={styles.profilePanel}>
    <h2><UsersRound size={21} aria-hidden="true"/>Reporting relationships</h2>
    <dl className={styles.relationships}>{[
     ['Manager',relation?.manager_name],['HR Manager',relation?.hr_name],
    ].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'Not assigned'}</dd></div>)}</dl>
   </Panel>
  </div>
  <Panel className={styles.profilePanel}>
   <h2><BriefcaseBusiness size={21} aria-hidden="true"/>Project assignments <span className={styles.count}>{assignments.length}</span></h2>
   {assignments.length?<ul className={styles.assignmentList}>{assignments.map(({assignment,status},index)=><li key={assignment.id} data-color={index%4}>
    <span className={styles.assignmentIcon}><BriefcaseBusiness size={19} aria-hidden="true"/></span>
    <div className={styles.assignmentIdentity}>
     <strong>{assignment.project_name}</strong>
     {assignment.company_name!==assignment.project_name&&<small><Building2 size={14} aria-hidden="true"/>{assignment.company_name}</small>}
    </div>
    <div className={styles.assignmentDates}><span><CalendarDays size={14} aria-hidden="true"/>{dateLabel(assignment.starts_on)} – {assignment.entry_cutoff?dateLabel(assignment.entry_cutoff):assignment.ends_on?dateLabel(assignment.ends_on):'Ongoing'}</span><Status label={status}/></div>
   </li>)}</ul>:<p className={styles.muted}>No project assignments.</p>}
  </Panel>
  <EmployeeLeaveDetails key={'leave:'+person.id} employeeId={person.id} timezone={data.policy.timezone}/>
  <EmployeeWfhDetails key={'wfh:'+person.id} employeeId={person.id} timezone={data.policy.timezone}/>
 </div>;
}
