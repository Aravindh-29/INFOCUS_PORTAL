'use client';
import EmployeeEmail from './EmployeeEmail';
import DatePicker from './DatePicker';

import {useRef,useState,type FormEvent} from 'react';
import {useSearchParams} from 'next/navigation';
import type {Workspace,Mutate,Person} from './types';
import {Field,Modal} from './ui';
import {EmployeeDirectory,EmployeeProfile,UsersAccess,readDirectoryFilters,type DirectoryChanges} from './EmployeeDirectory';
import {openPortalView,setPortalOptions} from './location';
import SearchPicker,{personOption} from './SearchPicker';

const editableFields=[
 ['employeeNumber','Employee ID','employee_number'],
 ['department','Department','department'],
 ['jobTitle','Job title','job_title'],
 ['location','Location','location'],
 ['employmentType','Employment type','employment_type'],
 ['workArrangement','Work arrangement','work_arrangement'],
] as const;

export default function PeopleManagement({data,mutate,refresh,admin=false}:{data:Workspace;mutate:Mutate;refresh:()=>Promise<void>;admin?:boolean}){
 const search=useSearchParams();
 const filters=readDirectoryFilters(search.get('people'));
 const profile=admin?undefined:data.people.find(person=>person.id===search.get('employee'));
 const [editing,setEditing]=useState<Person|null>(null);
 const [creating,setCreating]=useState(false);
 const [relationships,setRelationships]=useState<{person:Person;managerId:string;hrPartnerId:string}|null>(null);
 const [password,setPassword]=useState('');
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const [refreshing,setRefreshing]=useState(false);
 const [refreshError,setRefreshError]=useState('');
 async function reloadUsers(){setRefreshing(true);setRefreshError('');try{await refresh()}catch(e){setRefreshError(e instanceof Error?e.message:'Unable to refresh users.')}finally{setRefreshing(false)}}
 const root=useRef<HTMLElement>(null);

 function viewProfile(employee?:string){
  const people=new URL(window.location.href).searchParams.get('people')||undefined;
  openPortalView('Workforce','Employee directory',{people,employee},!employee);
  root.current?.closest('main')?.scrollTo({top:0});
 }
 function updateDirectory(changes:DirectoryChanges){
  const current=readDirectoryFilters(new URL(window.location.href).searchParams.get('people'));
  const patch=typeof changes==='function'?changes(current):changes;
  setPortalOptions({people:new URLSearchParams({...current,...patch}).toString()});
 }
 function openPerson(person:Person){
  if(!admin){viewProfile(person.id);return}
  setEditing(person);
  setError('');
 }
 function closeForm(){
  if(busy)return;
  setCreating(false);
  setEditing(null);
 }
 const activePeople=relationships?data.people.filter(person=>person.employment_status==='Active'&&person.id!==relationships.person.id):[];
 const managerOptions=activePeople.filter(person=>person.roles.some(role=>['Admin','HR','Approver'].includes(role))).map(personOption);
 const hrOptions=activePeople.filter(person=>person.roles.includes('HR')).map(personOption);
 const validHierarchy=managerOptions.some(person=>person.id===relationships?.managerId)&&hrOptions.some(person=>person.id===relationships?.hrPartnerId);
 function editRelationships(person:Person){
  const current=data.hierarchy.find(item=>item.employee_id===person.id);
  setRelationships({person,managerId:current?.manager_id??'',hrPartnerId:current?.hr_partner_id??''});
  setError('');
 }
 async function saveRelationships(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(busy||!relationships||!validHierarchy)return;
  setBusy(true);
  setError('');
  try{
   await mutate('/api/admin',{action:'hierarchy',employeeId:relationships.person.id,
    managerId:relationships.managerId,hrPartnerId:relationships.hrPartnerId});
   setRelationships(null);
  }catch(cause){
   setError(cause instanceof Error?cause.message:'Unable to save relationships.');
  }finally{setBusy(false)}
 }

 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const form=new FormData(event.currentTarget);
  setBusy(true);
  setError('');
  try{
   const values={displayName:form.get('displayName'),roles:form.getAll('roles')};
   if(creating){
    const result=await mutate('/api/configuration',{action:'createLocalUser',...values,email:form.get('email')}) as {password:string};
    setPassword(result.password);
    setCreating(false);
   }else{
    await mutate('/api/configuration',{
     action:'user',id:editing?.id,...values,
     ...Object.fromEntries(editableFields.map(([name])=>[name,form.get(name)])),
     employmentStatus:form.get('employmentStatus'),joinedOn:form.get('joinedOn')||null,
    });
    setEditing(null);
   }
  }catch(cause){
   setError(cause instanceof Error?cause.message:'Unable to save.');
  }finally{
   setBusy(false);
  }
 }

 return <section className="management-page" ref={root}>
  {refreshError&&<p role="alert" className="form-error">{refreshError}</p>}
  {admin?<UsersAccess refresh={()=>void reloadUsers()} refreshing={refreshing} data={data} filters={filters} update={updateDirectory} onOpen={openPerson} onHierarchy={editRelationships}
   create={()=>{setCreating(true);setEditing(null);setError('')}}/>:profile?<EmployeeProfile person={profile} data={data} back={()=>viewProfile()}/>:<EmployeeDirectory
   data={data} filters={filters} update={updateDirectory} onOpen={openPerson}/>}

  {admin&&relationships&&<Modal title="Define hierarchy" close={()=>{if(!busy)setRelationships(null)}}>
   <p className="hint">Set the Manager and HR Manager for <strong>{relationships.person.display_name}</strong>. The Manager receives leave requests that need a decision.</p>
   <form className="hierarchy-form" onSubmit={saveRelationships}>
    <SearchPicker label="Manager" placeholder="Search managers…" options={managerOptions} selectedIds={[relationships.managerId]}
     onPick={managerId=>setRelationships({...relationships,managerId})} disabled={busy} compact required/>
    <SearchPicker label="HR Manager" placeholder="Search HR managers…" options={hrOptions} selectedIds={[relationships.hrPartnerId]}
     onPick={hrPartnerId=>setRelationships({...relationships,hrPartnerId})} disabled={busy} compact required/>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="actions">
     <button type="button" className="secondary" disabled={busy} onClick={()=>setRelationships(null)}>Cancel</button>
     <button className="primary" disabled={busy||!validHierarchy}>{busy?'Saving…':'Save hierarchy'}</button>
    </div>
   </form>
  </Modal>}

  {admin&&(editing||creating)&&<Modal title={creating?'Create local user':'Manage '+editing?.display_name} close={closeForm}>
   <form onSubmit={save}>
    {editing&&<Field label="Email address"><EmployeeEmail key={editing.id} email={editing.email} full/></Field>}<Field label="Display name"><input name="displayName" defaultValue={editing?.display_name} required minLength={2} maxLength={150}/></Field>
    {creating?<Field label="Email"><input name="email" type="email" required/></Field>:<div className="form-grid">
     {editableFields.map(([name,label,property])=><Field key={name} label={label}><input name={name} defaultValue={
      editing?.[property]||(name==='employmentType'?'Permanent':name==='workArrangement'?'Office':'')
     } maxLength={name==='employeeNumber'?40:100}/></Field>)}
     <DatePicker label="Date of joining" showLabel timezone={data.policy.timezone} name="joinedOn" defaultValue={editing?.joined_on?.slice(0,10)}/>
     <Field label="Status"><select name="employmentStatus" defaultValue={editing?.employment_status||'Active'}><option>Active</option><option>Inactive</option></select></Field>
    </div>}
    <fieldset className="management-roles">
     <legend>Application roles</legend>
     {['Employee','Approver','HR','Admin'].map(role=><label key={role}>
      <input type="checkbox" name="roles" value={role} defaultChecked={editing?editing.roles.includes(role):role==='Employee'}/>{role==='Approver'?'Manager / Approver':role}
     </label>)}
    </fieldset>

    {error&&<p className="form-error" role="alert">{error}</p>}
    <button className="primary" disabled={busy}>{busy?'Saving…':creating?'Create user':'Save employee'}</button>
   </form>
  </Modal>}
  {password&&<Modal title="Local user created" close={()=>setPassword('')}>
   <p>Copy this generated local password now. It is only shown once here. This account is for the local verification environment.</p>
   <code className="management-password">{password}</code>
   <button className="secondary" onClick={()=>setPassword('')}>Close</button>
  </Modal>}
 </section>;
}
