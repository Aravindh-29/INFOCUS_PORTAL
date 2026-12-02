'use client';
import DatePicker from './DatePicker';

import {useRef,useState,type FormEvent} from 'react';
import {useSearchParams} from 'next/navigation';
import {ArrowLeft,ArrowRight,BriefcaseBusiness,Building2,Clock3,MapPin,Pencil,Plus,Search,Trash2,UserPlus,UsersRound} from 'lucide-react';
import {localToday} from '@/domain/policy';
import {dateLabel,type Assignment,type Mutate,type Workspace} from './types';
import {Badge,Empty,Field,Modal,Panel} from './ui';
import ProjectStaffing from './ProjectStaffing';
import ProjectMemberEffort from './ProjectMemberEffort';
import {openPortalView} from './location';
import styles from './ProjectPortfolio.module.css';

type Dialog=
 | {kind:'project'|'editProject'|'deleteProject'}
 | {kind:'removeEmployee'|'editAssignment';assignment:Assignment};

export default function ProjectPortfolio({data,mutate}:{data:Workspace;mutate:Mutate}){
 const search=useSearchParams();
 const projectId=search.get('project')??'';
 const staffing=search.get('staffing')==='add';
 const [projectSearch,setProjectSearch]=useState('');
 const [teamSearch,setTeamSearch]=useState({project:'',query:''});
 const [dialog,setDialog]=useState<Dialog|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const portfolio=useRef<HTMLElement>(null);
 const isAdmin=data.actor.roles.includes('Admin');
 const today=localToday(data.policy.timezone);
 const projects=data.projects.filter(project=>!project.deleted_on);
 const query=projectSearch.trim().toLowerCase();
 const visibleProjects=projects.filter(project=>[project.name,project.location].some(value=>value.toLowerCase().includes(query)));
 const project=projects.find(item=>item.id===projectId);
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
 const memberCount=(id:string)=>new Set(data.assignments.filter(assignment=>assignment.project_id===id
  &&!assignment.entry_cutoff&&assignment.starts_on<=today&&(!assignment.ends_on||assignment.ends_on>=today)
 ).map(assignment=>assignment.employee_id)).size;

 function open(next:Dialog){
  setError('');
  setDialog(next);
 }
 function close(){
  if(!busy)setDialog(null);
 }
 function showProject(id:string,returnToParent=false){
  openPortalView('Workforce','Companies & projects',{project:id},returnToParent);
  portfolio.current?.closest('main')?.scrollTo({top:0});
 }
 function showStaffing(){
  openPortalView('Workforce','Companies & projects',{project:projectId,staffing:'add'});
  portfolio.current?.closest('main')?.scrollTo({top:0});
 }
 function showMember(id:string){
  openPortalView('Workforce','Companies & projects',{project:projectId,employee:id});
  portfolio.current?.closest('main')?.scrollTo({top:0});
 }
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!dialog||busy)return;
  const fields=Object.fromEntries(new FormData(event.currentTarget));
  const payload:Record<string,unknown>={...fields,action:dialog.kind};
  if(dialog.kind==='editProject')Object.assign(payload,{action:'updateProject',id:project?.id,active:fields.active==='on'});
  if(dialog.kind==='deleteProject')payload.id=project?.id;
  if(dialog.kind==='removeEmployee')Object.assign(payload,{action:'removeAssignment',projectId,id:dialog.assignment.id});
  if(dialog.kind==='editAssignment')Object.assign(payload,{action:'updateAssignment',id:dialog.assignment.id,endsOn:fields.endsOn||null});
  setBusy(true);
  setError('');
  try{
   const result=await mutate('/api/admin',payload);
   if(dialog.kind==='project'&&result&&typeof result==='object'&&'id' in result&&typeof result.id==='string')showProject(result.id);
   if(dialog.kind==='deleteProject')showProject('',true);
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
  project:'Create project',editProject:'Edit project',deleteProject:'Delete project',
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
  {project&&<button type="button" className={styles.back} onClick={()=>showProject('',true)}><ArrowLeft size={17}/>Companies &amp; projects</button>}
  <header className="page-heading">
   <div>
    <span className="eyebrow">WORKFORCE / {project?'PROJECT DETAILS':'COMPANIES & PROJECTS'}</span>
    <h1>{project?.name??'Companies & projects'}</h1>
    {project?<div className={styles.metadata}>
     <span><Building2 size={17}/>{project.company_name}</span>
     <span><MapPin size={17}/>{project.location||'Location not set'}</span>
     <Badge>{project.active?'Active':'Inactive'}</Badge>
    </div>:<p>Find a project and open its team roster.</p>}
   </div>
   <div className="actions">
    {!project&&isAdmin&&<button type="button" className="primary" onClick={()=>open({kind:'project'})}><Plus size={19}/>Create project</button>}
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
  </div>:<Panel className={styles.surface+' '+styles.directory}>
   <div className={styles.directoryHeader}>
    <h2 id="project-directory-heading">Project directory</h2>
    <span className={styles.total} aria-label={projects.length+' total projects'}>{projects.length}</span>
   </div>
   <label className={styles.search}>
    <Search size={19} aria-hidden="true"/>
    <input type="search" aria-label="Search projects" placeholder="Search by project name or location…" value={projectSearch} onChange={event=>setProjectSearch(event.target.value)}/>
    <span role="status">{visibleProjects.length} {visibleProjects.length===1?'project':'projects'}</span>
   </label>
   {visibleProjects.length?<table className={styles.directoryTable} aria-labelledby="project-directory-heading">
    <thead><tr>
     <th scope="col">Project name</th><th scope="col">Location</th><th scope="col">Status</th><th scope="col">Members</th><th scope="col">Action</th>
    </tr></thead>
    <tbody>{visibleProjects.map(item=>{
     const count=memberCount(item.id);
     return <tr key={item.id}>
      <th scope="row" className={styles.nameCell}><span className={styles.projectName}>
       <span className={styles.projectIcon}><BriefcaseBusiness size={21} aria-hidden="true"/></span><strong>{item.name}</strong>
      </span></th>
      <td className={styles.locationCell}><span className={styles.location}><MapPin size={17} aria-hidden="true"/>{item.location||'Location not set'}</span></td>
      <td className={styles.statusCell}><span className={item.active?styles.active:styles.inactive}>{item.active?'Active':'Inactive'}</span></td>
      <td className={styles.memberCell}><span className={styles.memberCount}><UsersRound size={17} aria-hidden="true"/>{count} {count===1?'member':'members'}</span></td>
      <td className={styles.actionCell}><button type="button" className={styles.openProject} onClick={()=>showProject(item.id)} aria-label={'Open '+item.name}>
       Open <ArrowRight size={16} aria-hidden="true"/>
      </button></td>
     </tr>;
    })}</tbody>
   </table>:projects.length?<Empty title="No matching projects">Try another project name or location.</Empty>:<Empty title="No projects yet"/>}
  </Panel>}

  {dialog&&<Modal title={titles[dialog.kind]} close={close}>
   <form onSubmit={submit}>
    {(dialog.kind==='project'||dialog.kind==='editProject')&&<>
     <Field label="Project name"><input name="name" required minLength={2} maxLength={150} defaultValue={dialog.kind==='editProject'?project?.name:undefined}/></Field>
     <Field label="Location"><input name="location" required={dialog.kind==='project'} maxLength={150} defaultValue={dialog.kind==='editProject'?project?.location:undefined}/></Field>
     {dialog.kind==='project'?<Field label="Company name (optional)">
      <input name="companyName" list="project-company-names" maxLength={150} autoComplete="off"/>
      <datalist id="project-company-names">{data.companies.filter(company=>company.active).map(company=><option key={company.id} value={company.name}/>)}</datalist>
     </Field>:<>
      <Field label="Description"><textarea name="description" maxLength={1000} defaultValue={project?.description}/></Field>
      <label className="check-field"><input type="checkbox" name="active" defaultChecked={project?.active}/>Active</label>
     </>}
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
      {busy?'Saving…':destructive||dialog.kind==='project'?titles[dialog.kind]:'Save changes'}
     </button>
    </div>
   </form>
  </Modal>}
 </section>;
}
