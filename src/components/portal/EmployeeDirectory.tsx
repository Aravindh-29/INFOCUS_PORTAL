'use client';
import EmployeeEmail from './EmployeeEmail';

import {useEffect,useRef,type ReactNode} from 'react';
import {ArrowDownUp,ArrowLeft,ArrowRight,BriefcaseBusiness,Building2,CalendarDays,GitBranch,IdCard,Pencil,Plus,Search,ShieldCheck,UserCheck,UsersRound} from 'lucide-react';
import {localToday} from '@/domain/policy';
import {dateLabel,type Assignment,type Person,type Workspace} from './types';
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
function SummaryCard({label,value,tone,children}:{label:string;value:number;tone:string;children:ReactNode}){
 return <Panel><div className={styles.statContent} data-tone={tone}>
  <span className={styles.statIcon} aria-hidden="true">{children}</span><div><span>{label}</span><strong>{value}</strong></div>
 </div></Panel>;
}

type DirectoryProps={data:Workspace;filters:Filters;update:(changes:DirectoryChanges)=>void;onOpen:(person:Person)=>void};

export function UsersAccess({data,filters,update,onOpen,onHierarchy,create,refresh,refreshing}:DirectoryProps&{onHierarchy:(person:Person)=>void;create:()=>void;refresh:()=>void;refreshing:boolean}){
 const hierarchy=new Map(data.hierarchy.map(item=>[item.employee_id,item]));
 const departments=[...new Set(data.people.map(person=>person.department).filter(Boolean))].sort(collator.compare);
 const roles=[...new Set(data.people.flatMap(person=>person.roles))].sort(collator.compare);
 const query=filters.query.trim().toLowerCase();
 const users=data.people.filter(person=>{
  const defined=hierarchy.get(person.id)?.defined??false;
  return [person.display_name,person.employee_number,person.email,person.department,...person.roles.map(roleLabel)]
   .some(value=>value?.toLowerCase().includes(query))
   &&(!filters.department||person.department===filters.department)
   &&(!filters.role||person.roles.includes(filters.role))
   &&(!filters.status||statusOf(person)===filters.status)
   &&(!filters.hierarchy||filters.hierarchy===(defined?'defined':'undefined'));
 }).sort((left,right)=>collator.compare(left.display_name,right.display_name)||left.id.localeCompare(right.id));

 return <>
  <header className="page-heading">
   <div><span className="eyebrow">ADMINISTRATION</span><h1>Users &amp; access</h1><p>Manage accounts, roles and approval hierarchies.</p></div>
   <button type="button" className="secondary" onClick={refresh} disabled={refreshing}>{refreshing?'Refreshing…':'Refresh users'}</button>
   {data.localAuth&&<button type="button" className="primary" onClick={create}><Plus size={17} aria-hidden="true"/>Create local user</button>}
  </header>
  <Panel className={styles.userToolbar}>
   <label className={styles.searchInput}><Search size={19} aria-hidden="true"/>
    <input aria-label="Search users" type="search" value={filters.query} onChange={event=>update({query:event.target.value})} placeholder="Search name, employee ID, email or role…"/>
   </label>
   <select aria-label="Filter by role" value={filters.role} onChange={event=>update({role:event.target.value})}>
    <option value="">All roles</option>{roles.map(role=><option key={role} value={role}>{roleLabel(role)}</option>)}
   </select>
   <select aria-label="Filter by status" value={filters.status} onChange={event=>update({status:event.target.value})}>
    <option value="">All statuses</option><option>Active</option><option>Inactive</option>
   </select>
   <select aria-label="Filter by department" value={filters.department} onChange={event=>update({department:event.target.value})}>
    <option value="">All departments</option>{departments.map(department=><option key={department}>{department}</option>)}
   </select>
   <select aria-label="Filter by hierarchy" value={filters.hierarchy} onChange={event=>update({hierarchy:event.target.value})}>
    <option value="">All hierarchies</option><option value="defined">Defined</option><option value="undefined">Not defined</option>
   </select>
  </Panel>
  <Panel className={styles.userDirectory}>
   <header className="panel-header"><h2>All users</h2><span className={styles.count} role="status">{users.length} {users.length===1?'result':'results'}</span></header>
   {users.length?<div className="table-scroll"><table className={styles.userTable} aria-label="All users">
    <thead><tr><th scope="col">Name</th><th scope="col">Employee ID</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Department</th><th scope="col">Status</th><th scope="col">Hierarchy defined</th><th scope="col">Actions</th></tr></thead>
    <tbody>{users.map(person=>{
     const relation=hierarchy.get(person.id);
     return <tr key={person.id}>
      <td><div className={styles.identity}><Avatar person={person}/><strong className={styles.userName} title={person.display_name}>{person.display_name}</strong></div></td>
      <td data-label="Employee ID">{person.employee_number||'—'}</td>
      <td data-label="Email"><EmployeeEmail key={person.email} email={person.email}/></td>
      <td data-label="Role"><Roles roles={person.roles}/></td>
      <td data-label="Department"><span>{person.department||'—'}{person.job_title&&<small>{person.job_title}</small>}</span></td>
      <td data-label="Status"><span><Status label={statusOf(person)}/><small>{sourceLabel(person)}</small></span></td>
      <td data-label="Hierarchy defined"><span><span className={styles.hierarchyStatus} data-defined={!!relation?.defined}>{relation?.defined?'Defined':'Not defined'}</span>
       {relation?.defined&&<small>{relation.manager_name}</small>}</span></td>
      <td><div className={styles.userActions}>
       <button type="button" className={styles.open} onClick={()=>onOpen(person)} aria-label={'View / Edit '+person.display_name}><Pencil size={15} aria-hidden="true"/>View / Edit</button>
       <button type="button" className={styles.open} onClick={()=>onHierarchy(person)} aria-label={'Define hierarchy for '+person.display_name}><GitBranch size={15} aria-hidden="true"/>Define hierarchy</button>
      </div></td>
     </tr>;
    })}</tbody>
   </table></div>:<Empty title="No users match these filters">Try a different search or filter.</Empty>}
  </Panel>
 </>;
}

export function EmployeeDirectory({data,filters,update,onOpen}:DirectoryProps){
 const today=localToday(data.policy.timezone);
 const projects=data.projects.filter(project=>!project.deleted_on);
 const projectIds=new Set(projects.map(project=>project.id));
 const selectedProjects=filters.project.split(',').filter(id=>projectIds.has(id));
 const projectSelection=selectedProjects.length===0?'All projects':selectedProjects.length===1
  ?projects.find(project=>project.id===selectedProjects[0])?.name:`${selectedProjects.length} projects selected`;
 const projectsByEmployee=new Map<string,Map<string,string>>();
 for(const assignment of data.assignments){
  if(!projectIds.has(assignment.project_id)||assignmentState(assignment,today)!=='Current')continue;
  const assigned=projectsByEmployee.get(assignment.employee_id)??new Map<string,string>();
  assigned.set(assignment.project_id,assignment.project_name);
  projectsByEmployee.set(assignment.employee_id,assigned);
 }
 const departments=[...new Set(data.people.map(person=>person.department).filter(Boolean))].sort(collator.compare);
 const roles=[...new Set(data.people.flatMap(person=>person.roles))].sort(collator.compare);
 const sortField=sortFields.find(field=>field.id===filters.sort);
 const query=filters.query.trim().toLowerCase();
 const sorted=data.people.map(person=>{
  const assignments=projectsByEmployee.get(person.id);
  const projectNames=[...new Set(assignments?.values())].sort(collator.compare);
  const sortValues={
   name:person.display_name,number:person.employee_number,email:person.email,department:person.department,
   title:person.job_title,project:projectNames[0],role:[...person.roles].sort(collator.compare)[0],
   status:statusOf(person),location:person.location,source:sourceLabel(person),joined:person.joined_on?.slice(0,10),
  };
  return {person,assignments,projectNames,sortValue:sortValues[sortField?.id??'name']??''};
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

 function change(key:keyof Filters,value:string){update({[key]:value})}
 function toggleProject(id:string){
  update(current=>{
   const selected=new Set(current.project.split(',').filter(projectId=>projectIds.has(projectId)));
   if(selected.has(id))selected.delete(id);
   else selected.add(id);
   return {project:[...selected].join(',')};
  });
 }

 return <>
  <header className="page-heading">
   <div>
    <span className="eyebrow">WORKFORCE / PEOPLE</span>
    <h1>Employee directory</h1>
    <p>Find employees by project, department, or role.</p>
   </div>
  </header>
  <div className={styles.stats}>
   <SummaryCard label="Total employees" value={data.people.length} tone="purple"><UsersRound size={23}/></SummaryCard>
   <SummaryCard label="Active employees" value={data.people.filter(person=>statusOf(person)==='Active').length} tone="green"><UserCheck size={23}/></SummaryCard>
   <SummaryCard label="Employees with projects" value={projectsByEmployee.size} tone="blue"><BriefcaseBusiness size={23}/></SummaryCard>
   <SummaryCard label="Roles in use" value={roles.length} tone="amber"><ShieldCheck size={23}/></SummaryCard>
  </div>
  <Panel className={styles.toolbar}>
   <div className={styles.filters}>
    <label className={styles.search}>
     <span>Search employees</span>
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
    <label className={styles.filter}>Role<select value={filters.role} onChange={event=>change('role',event.target.value)}>
     <option value="">All roles</option>{roles.map(role=><option key={role}>{role}</option>)}
    </select></label>
    <label className={styles.filter}>Status<select value={filters.status} onChange={event=>change('status',event.target.value)}>
     <option value="">All statuses</option><option>Active</option><option>Inactive</option>
    </select></label>
   </div>
   <div className={styles.sortbar}>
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
    <button type="button" className="secondary" disabled={!selectedFilters} onClick={()=>update(directoryDefaults)}>Reset filters</button>
   </div>
  </Panel>
  <Panel className={styles.directory}>
   <header className="panel-header">
    <h2>Employees</h2>
    <span className={styles.count} role="status">{sorted.length} {sorted.length===1?'result':'results'}</span>
   </header>
   {sorted.length?<div className="table-scroll"><table className={styles.table} aria-label="Employee directory">
    <thead><tr><th scope="col">Employee</th><th scope="col">Department / Title</th><th scope="col">Current projects</th><th scope="col">Roles</th><th scope="col">Status / Source</th><th scope="col">Action</th></tr></thead>
    <tbody>{sorted.map(({person,projectNames})=><tr key={person.id}>
     <td><div className={styles.identity}><Avatar person={person}/><div>
      <strong>{person.display_name}</strong><small>{person.email}</small>{person.employee_number&&<small>{person.employee_number}</small>}
     </div></div></td>
     <td data-label="Department / title"><span>{person.department||'—'}{person.job_title&&<small>{person.job_title}</small>}</span></td>
     <td data-label="Current projects"><span className={styles.projects}>{projectNames.length?projectNames.map(name=><span key={name}>{name}</span>):<span className={styles.muted}>Unassigned</span>}</span></td>
     <td data-label="Roles"><Roles roles={person.roles}/></td>
     <td data-label="Status / source"><span><Status label={statusOf(person)}/><small>{sourceLabel(person)}</small></span></td>
     <td><button type="button" className={styles.open} onClick={()=>onOpen(person)} aria-label={'View profile for '+person.display_name}>
      View profile<ArrowRight size={15} aria-hidden="true"/>
     </button></td>
    </tr>)}</tbody>
   </table></div>:<Empty title="No employees match these filters">Try a different search or reset the filters.</Empty>}
  </Panel>
 </>;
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
 </div>;
}
