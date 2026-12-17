'use client';
import DatePicker from './DatePicker';

import {useRef,useState,type FormEvent} from 'react';
import {useSearchParams} from 'next/navigation';
import {ArrowLeft,ArrowRight,BriefcaseBusiness,Building2,Clock3,MapPin,Pencil,Plus,Search,Trash2,UserPlus,UsersRound} from 'lucide-react';
import {localToday} from '@/domain/policy';
import {hr as canManageCompanies} from '@/domain/rules';
import {dateLabel,type Assignment,type Mutate,type Workspace} from './types';
import {Badge,Empty,Field,Modal,Panel} from './ui';
import ProjectStaffing from './ProjectStaffing';
import ProjectMemberEffort from './ProjectMemberEffort';
import {openPortalView} from './location';
import styles from './ProjectPortfolio.module.css';

type Dialog=
 | {kind:'company'|'editCompany'|'project'|'editProject'|'deleteProject'}
 | {kind:'removeEmployee'|'editAssignment';assignment:Assignment};

export default function ProjectPortfolio({data,mutate}:{data:Workspace;mutate:Mutate}){
 const search=useSearchParams();
 const projectId=search.get('project')??'';
 const staffing=search.get('staffing')==='add';
 const [companySearch,setCompanySearch]=useState('');
 const [projectSearch,setProjectSearch]=useState('');
 const [teamSearch,setTeamSearch]=useState({project:'',query:''});
 const [dialog,setDialog]=useState<Dialog|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const portfolio=useRef<HTMLElement>(null);
 const isAdmin=data.actor.roles.includes('Admin');
 const companyEditor=canManageCompanies(data.actor);
 const today=localToday(data.policy.timezone);
 const projects=data.projects.filter(project=>!project.deleted_on);
 const project=projects.find(item=>item.id===projectId);
 const companyId=project?(project.company_id??'unassigned'):(search.get('company')??'');
 const company=data.companies.find(item=>item.id===companyId);
 const unassignedProjects=projects.filter(item=>!item.company_id);
 const companyOpened=!!company||(companyId==='unassigned'&&unassignedProjects.length>0);
 const companyProjects=company?projects.filter(item=>item.company_id===company.id):unassignedProjects;
 const query=projectSearch.trim().toLowerCase();
 const visibleProjects=companyProjects.filter(project=>[project.name,project.location].some(value=>value?.toLowerCase().includes(query)));
 const companyRows=[...data.companies.map(item=>({id:item.id,name:item.name,registration:item.registration_number,active:item.active!==false,projects:projects.filter(project=>project.company_id===item.id)})),
  ...(unassignedProjects.length?[{id:'unassigned',name:'Unassigned projects',registration:undefined,active:null,projects:unassignedProjects}]:[])];
 const companyQuery=companySearch.trim().toLowerCase();
 const visibleCompanies=companyRows.filter(item=>[item.name,item.registration,...item.projects.flatMap(project=>[project.name,project.location])]
  .some(value=>value?.toLowerCase().includes(companyQuery)));
 const roster=data.assignments.filter(assignment=>assignment.project_id===projectId);
 const selectedMember=roster.find(assignment=>assignment.employee_id===search.get('employee'));
 const people=new Map(data.people.map(person=>[person.id,person]));
 const currentOrUpcoming=roster.filter(assignment=>!assignment.entry_cutoff&&(!assignment.ends_on||assignment.ends_on>=today));
 const past=roster.filter(assignment=>!currentOrUpcoming.includes(assignment));
 const searchText=teamSearch.project===projectId?teamSearch.query:'';
 const teamQuery=searchText.trim().toLowerCase();
 const matches=(assignment:Assignment)=>[assignment.employee_name,assignment.employee_email,people.get(assignment.employee_id)?.employee_number]
  .some(value=>value?.toLowerCase().includes(teamQuery));
 const currentMatches=currentOrUpcoming.filter(matches),pastMatches=past.filter(matches);
 const memberMatches=new Set([...currentMatches,...pastMatches].map(assignment=>assignment.employee_id)).size;
 const currentMembers=new Map<string,Set<string>>();
 for(const assignment of data.assignments){
  if(assignment.entry_cutoff||assignment.starts_on>today||(assignment.ends_on&&assignment.ends_on<today))continue;
  const members=currentMembers.get(assignment.project_id)??new Set<string>();
  members.add(assignment.employee_id);
  currentMembers.set(assignment.project_id,members);
 }
 const memberCount=(id:string)=>currentMembers.get(id)?.size??0;

 function open(next:Dialog){
  setError('');
  setDialog(next);
 }
 function close(){
  if(!busy)setDialog(null);
 }
 function showCompany(id:string,returnToParent=false){
  setProjectSearch('');
  openPortalView('Workforce','Companies & projects',{company:id},returnToParent);
  portfolio.current?.closest('main')?.scrollTo({top:0});
 }
 function showProject(id:string,returnToParent=false){
  const selected=projects.find(item=>item.id===id);
  openPortalView('Workforce','Companies & projects',{company:selected?(selected.company_id??'unassigned'):companyId,project:id},returnToParent);
  portfolio.current?.closest('main')?.scrollTo({top:0});
 }
 function showStaffing(){
  openPortalView('Workforce','Companies & projects',{company:companyId,project:projectId,staffing:'add'});
  portfolio.current?.closest('main')?.scrollTo({top:0});
 }
 function showMember(id:string){
  openPortalView('Workforce','Companies & projects',{company:companyId,project:projectId,employee:id});
  portfolio.current?.closest('main')?.scrollTo({top:0});
 }
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!dialog||busy)return;
  const fields=Object.fromEntries(new FormData(event.currentTarget));
  const payload:Record<string,unknown>={...fields,action:dialog.kind};
  if(dialog.kind==='editCompany')Object.assign(payload,{action:'updateCompany',id:company?.id,active:fields.active==='on'});
  if(dialog.kind==='project'){
   if(!company||company.active===false){setError('Open an active company before creating a project.');return}
   payload.companyId=company.id;
  }
  if(dialog.kind==='editProject')Object.assign(payload,{action:'updateProject',id:project?.id,active:fields.active==='on'});
  if(dialog.kind==='deleteProject')payload.id=project?.id;
  if(dialog.kind==='removeEmployee')Object.assign(payload,{action:'removeAssignment',projectId,id:dialog.assignment.id});
  if(dialog.kind==='editAssignment')Object.assign(payload,{action:'updateAssignment',id:dialog.assignment.id,endsOn:fields.endsOn||null});
  setBusy(true);
  setError('');
  try{
   const result=await mutate('/api/admin',payload);
   if(result&&typeof result==='object'&&'id' in result&&typeof result.id==='string'){
    if(dialog.kind==='company')showCompany(result.id);
    if(dialog.kind==='project')showProject(result.id);
   }
   if(dialog.kind==='deleteProject')showCompany(companyId,true);
   setDialog(null);
  }catch(cause){
   setError(cause instanceof Error?cause.message:'The change could not be saved.');
  }finally{
   setBusy(false);
  }
 }

 function memberTable(rows:Assignment[],history=false){
  return <div className="table-scroll"><table className={styles.members}>
   <thead><tr><th scope="col">Employee</th><th scope="col">Role</th><th scope="col">Assignment dates</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
   <tbody>{rows.map(assignment=>{
    const roles=people.get(assignment.employee_id)?.roles??[];
    const status=history?'Ended':assignment.starts_on>today?'Scheduled':'Current';
    const tone=['Admin','HR','Approver','Employee'].find(role=>roles.includes(role));
    const initials=assignment.employee_name.trim().split(/\s+/).slice(0,2).map(name=>name[0]).join('').toUpperCase();
    return <tr key={assignment.id}>
     <td><button type="button" className={styles.employeeLink} onClick={()=>showMember(assignment.employee_id)}>
      <span className={styles.employeeIcon} data-role={tone} aria-hidden="true">{initials}</span>
      <span><strong>{assignment.employee_name}</strong>{assignment.employee_email&&<small>{assignment.employee_email}</small>}</span>
     </button></td>
     <td data-label="Role"><span className={styles.roleList}>{roles.length?roles.map(role=>
      <span className={styles.rolePill} data-role={role} key={role}>{role}</span>):'—'}</span></td>
     <td data-label="Assignment dates"><span>{dateLabel(assignment.starts_on)}
      <small>{assignment.entry_cutoff?'Ended '+dateLabel(assignment.entry_cutoff):assignment.ends_on?'Through '+dateLabel(assignment.ends_on):'Ongoing'}</small>
     </span></td>
     <td data-label="Status"><span><span className={styles.assignmentStatus} data-status={status}>{status}</span></span></td>
     <td><div className={styles.teamActions}>
      <button type="button" className={styles.openProject} onClick={()=>showMember(assignment.employee_id)} aria-label={'View hours for '+assignment.employee_name}><Clock3 size={15}/>View hours</button>
      {!history&&isAdmin&&<button type="button" className={'secondary '+styles.editAssignment} onClick={()=>open({kind:'editAssignment',assignment})} aria-label={'Edit assignment dates for '+assignment.employee_name}><Pencil size={15}/>Edit dates</button>}
      {!history&&isAdmin&&<button type="button" className={styles.remove} onClick={()=>open({kind:'removeEmployee',assignment})} aria-label={'Remove '+assignment.employee_name}><Trash2 size={15}/>Remove</button>}
     </div></td>
    </tr>;
   })}</tbody>
  </table></div>;
 }

 const titles={
  company:'Create company',editCompany:'Edit company',project:'Create project',editProject:'Edit project',deleteProject:'Delete project',
  removeEmployee:'Remove employee',editAssignment:'Edit assignment dates',
 };
 const destructive=dialog?.kind==='deleteProject'||dialog?.kind==='removeEmployee';
 if(staffing&&project?.active&&isAdmin)return <section className="management-page" ref={portfolio}>
  <ProjectStaffing project={project} data={data} mutate={mutate} back={()=>showProject(project.id,true)}/>
 </section>;
 if(project&&selectedMember)return <section className="management-page" ref={portfolio}>
  <ProjectMemberEffort key={project.id+selectedMember.employee_id} project={project} member={selectedMember} back={()=>showProject(project.id,true)}/>
 </section>;

 return <section className="management-page" ref={portfolio}>
  {project?<button type="button" className={styles.back} onClick={()=>showCompany(companyId,true)}><ArrowLeft size={17}/>Back to {company?.name??'unassigned projects'}</button>:
   companyOpened&&<button type="button" className={styles.back} onClick={()=>showCompany('',true)}><ArrowLeft size={17}/>Back to companies</button>}
  <header className="page-heading">
   <div>
    <h1>{project?.name??(companyOpened?(company?.name??'Unassigned projects'):'Companies & projects')}</h1>
    {project?<div className={styles.metadata}>
     <span><Building2 size={17}/>{project.company_name}</span>
     <span><MapPin size={17}/>{project.location||'Location not set'}</span>
     <Badge>{project.active?'Active':'Inactive'}</Badge>
    </div>:companyOpened?<div className={styles.metadata}>{company?.registration_number&&<span>Registration {company.registration_number}</span>}<span><BriefcaseBusiness size={17}/>{companyProjects.length} {companyProjects.length===1?'project':'projects'}</span>{company&&<Badge>{company.active===false?'Inactive':'Active'}</Badge>}</div>:<p>Open a company to manage its projects and project teams.</p>}
   </div>
   <div className="actions">
    {!project&&!companyOpened&&companyEditor&&<button type="button" className="primary" onClick={()=>open({kind:'company'})}><Plus size={19}/>Create company</button>}
    {!project&&company&&companyEditor&&<button type="button" className="secondary" onClick={()=>open({kind:'editCompany'})}><Pencil size={16}/>Edit company</button>}
    {!project&&company&&company.active!==false&&isAdmin&&<button type="button" className="primary" onClick={()=>open({kind:'project'})}><Plus size={19}/>Create project</button>}
    {project&&isAdmin&&<button type="button" className="secondary" onClick={()=>open({kind:'editProject'})}><Pencil size={16}/>Edit project</button>}
    {project&&isAdmin&&data.localAuth&&<button type="button" className={styles.remove} onClick={()=>open({kind:'deleteProject'})}><Trash2 size={16}/>Delete project</button>}
   </div>
  </header>
  {project?<div className="stack">
   {project.description&&<p className={styles.description}>{project.description}</p>}
   <Panel className={styles.surface+' '+styles.teamPanel}>
    <div className="panel-header">
     <div><h2>Project team</h2><p>{memberCount(project.id)} current {memberCount(project.id)===1?'member':'members'}</p></div>
     {isAdmin&&<div className={'actions '+styles.projectTeamActions}>
      {project.active&&<button type="button" className={'primary '+styles.addEmployee} onClick={showStaffing}><UserPlus size={18}/>Add employees</button>}
     </div>}
    </div>
    <div className={styles.teamSearch}><label className={styles.search}>
     <Search size={19} aria-hidden="true"/>
     <input type="search" aria-label="Search project employees" placeholder="Search by name, email or employee ID…" value={searchText} onChange={event=>setTeamSearch({project:projectId,query:event.target.value})}/>
     <span role="status">{memberMatches} {memberMatches===1?'result':'results'}</span>
    </label></div>
    {currentMatches.length?memberTable(currentMatches):<Empty title={!teamQuery?'No current or upcoming assignments':pastMatches.length?'Matches in past assignments':'No matching employees'}/>}
   </Panel>
   {pastMatches.length>0&&<Panel className={styles.surface+' '+styles.teamPanel}>
    <details open={teamQuery?true:undefined}><summary className={styles.history}>Past assignments <span>{pastMatches.length}</span></summary>{memberTable(pastMatches,true)}</details>
   </Panel>}
  </div>:companyOpened?<Panel className={styles.surface+' '+styles.directory}>
   <div className={styles.directoryHeader}>
    <h2 id="project-directory-heading">Project directory</h2>
    <span className={styles.total} aria-label={companyProjects.length+' total projects'}>{companyProjects.length}</span>
   </div>
   <label className={styles.search}>
    <Search size={19} aria-hidden="true"/>
    <input type="search" aria-label="Search projects" placeholder="Search by project or location…" value={projectSearch} onChange={event=>setProjectSearch(event.target.value)}/>
    <span role="status">{visibleProjects.length} {visibleProjects.length===1?'project':'projects'}</span>
   </label>
   {visibleProjects.length?<table className={styles.directoryTable} aria-labelledby="project-directory-heading">
    <thead><tr>
     <th scope="col">Project</th><th scope="col">Location</th><th scope="col">Members</th><th scope="col">Status</th><th scope="col">Action</th>
    </tr></thead>
    <tbody>{visibleProjects.map(item=>{
     const count=memberCount(item.id);
     return <tr key={item.id} onClick={()=>showProject(item.id)}>
      <th scope="row" className={styles.nameCell}><span className={styles.projectName}>
       <span className={styles.projectIcon}><BriefcaseBusiness size={21} aria-hidden="true"/></span>
       <span className={styles.projectLabel}><strong>{item.name}</strong></span>
      </span></th>
      <td className={styles.locationCell}><span className={styles.location}><MapPin size={17} aria-hidden="true"/>{item.location||'Location not set'}</span></td>
      <td className={styles.memberCell}><span className={styles.memberCount}><UsersRound size={17} aria-hidden="true"/>{count} {count===1?'member':'members'}</span></td>
      <td className={styles.statusCell}><span className={item.active?styles.active:styles.inactive}>{item.active?'Active':'Inactive'}</span></td>
      <td className={styles.actionCell}><button type="button" className={styles.openProject} onClick={event=>{event.stopPropagation();showProject(item.id)}} aria-label={'Open '+item.name}>
       Open <ArrowRight size={16} aria-hidden="true"/>
      </button></td>
     </tr>;
    })}</tbody>
   </table>:companyProjects.length?<Empty title="No matching projects">Try another project or location.</Empty>:<Empty title="No projects in this company">{isAdmin&&company?.active!==false?'Create a project to start assigning employees.':undefined}</Empty>}
  </Panel>:<Panel className={styles.surface+' '+styles.directory}>
   <div className={styles.directoryHeader}>
    <h2 id="company-directory-heading">Company directory</h2>
    <span className={styles.total} aria-label={data.companies.length+' total companies'}>{data.companies.length}</span>
   </div>
   <label className={styles.search}>
    <Search size={19} aria-hidden="true"/>
    <input type="search" aria-label="Search companies" placeholder="Search by company, registration or project…" value={companySearch} onChange={event=>setCompanySearch(event.target.value)}/>
    <span role="status">{visibleCompanies.length} {visibleCompanies.length===1?'result':'results'}</span>
   </label>
   {visibleCompanies.length?<table className={styles.directoryTable} aria-labelledby="company-directory-heading">
    <thead><tr><th scope="col">Company</th><th scope="col">Registration number</th><th scope="col">Projects / members</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
    <tbody>{visibleCompanies.map(item=>{
     const members=new Set(item.projects.flatMap(project=>[...(currentMembers.get(project.id)??[])]));
     return <tr key={item.id} onClick={()=>showCompany(item.id)}>
      <th scope="row" className={styles.nameCell}><span className={styles.projectName}>
       <span className={styles.projectIcon}><Building2 size={21} aria-hidden="true"/></span>
       <span className={styles.projectLabel}><strong>{item.name}</strong></span>
      </span></th>
      <td className={styles.locationCell} data-label="Registration">{item.registration||'—'}</td>
      <td className={styles.memberCell}><strong>{item.projects.length} {item.projects.length===1?'project':'projects'}</strong><small>{members.size} {members.size===1?'member':'members'}</small></td>
      <td className={styles.statusCell}>{item.active===null?'—':<span className={item.active?styles.active:styles.inactive}>{item.active?'Active':'Inactive'}</span>}</td>
      <td className={styles.actionCell}><button type="button" className={styles.openProject} onClick={event=>{event.stopPropagation();showCompany(item.id)}} aria-label={'Open '+item.name}>Open <ArrowRight size={16} aria-hidden="true"/></button></td>
     </tr>;
    })}</tbody>
   </table>:companyRows.length?<Empty title="No matching companies">Try another company or project name.</Empty>:<Empty title="No companies yet">{companyEditor?'Create a company to start managing projects.':undefined}</Empty>}
  </Panel>}

  {dialog&&<Modal title={titles[dialog.kind]} close={close}>
   <form onSubmit={submit}>
    {(dialog.kind==='company'||dialog.kind==='editCompany')&&<>
     <Field label="Company name"><input name="name" required minLength={2} maxLength={150} defaultValue={dialog.kind==='editCompany'?company?.name:undefined}/></Field>
     <Field label="Registration number (optional)"><input name="registrationNumber" maxLength={80} defaultValue={dialog.kind==='editCompany'?company?.registration_number:undefined}/></Field>
     {dialog.kind==='editCompany'&&<label className="check-field"><input type="checkbox" name="active" defaultChecked={company?.active!==false}/>Active</label>}
    </>}
    {(dialog.kind==='project'||dialog.kind==='editProject')&&<>
     {dialog.kind==='project'&&<Field label="Company"><input readOnly value={company?.name??''}/></Field>}
     <Field label="Project name"><input name="name" required minLength={2} maxLength={150} defaultValue={dialog.kind==='editProject'?project?.name:undefined}/></Field>
     <Field label="Location"><input name="location" required={dialog.kind==='project'} maxLength={150} defaultValue={dialog.kind==='editProject'?project?.location:undefined}/></Field>
     <Field label="Description (optional)"><textarea name="description" maxLength={1000} defaultValue={dialog.kind==='editProject'?project?.description:undefined}/></Field>
     {dialog.kind==='editProject'&&<label className="check-field"><input type="checkbox" name="active" defaultChecked={project?.active}/>Active</label>}
    </>}
    {dialog.kind==='deleteProject'&&<>
     <p className={styles.warning}>Delete <strong>{project?.name}</strong> from the portfolio and end its assignments. Recorded hours stay available in reports.</p>
     <Field label="Type the project name"><input name="confirmationName" required maxLength={150} autoComplete="off"/></Field>
     <Field label="Your Admin password"><input name="password" type="password" required maxLength={200} autoComplete="current-password"/></Field>
    </>}
    {dialog.kind==='removeEmployee'&&<p className={styles.warning}>End <strong>{dialog.assignment.employee_name}</strong>’s assignment to <strong>{project?.name}</strong>. Their recorded hours stay available in reports.</p>}
    {dialog.kind==='editAssignment'&&<>
     <p>{dialog.assignment.employee_name} · {project?.name}</p>
     <div className="form-grid">
      <DatePicker label="Starts on" showLabel today={today} name="startsOn" defaultValue={dialog.assignment.starts_on} required/>
      <DatePicker label="Ends on (optional)" showLabel today={today} name="endsOn" defaultValue={dialog.assignment.ends_on??''}/>
     </div>
    </>}
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="actions">
     <button type="button" className="secondary" disabled={busy} onClick={close}>Cancel</button>
     <button className={destructive?styles.danger:'primary'} disabled={busy}>
      {busy?'Saving…':destructive||dialog.kind==='project'||dialog.kind==='company'?titles[dialog.kind]:'Save changes'}
     </button>
    </div>
   </form>
  </Modal>}
 </section>;
}
