'use client';
import EmployeeEmail from './EmployeeEmail';
import DatePicker from './DatePicker';

import {useRef,useState,type FormEvent} from 'react';
import {Mail,Plus,X} from 'lucide-react';
import {useSearchParams} from 'next/navigation';
import {applicationRoleOptions,type Workspace,type Mutate,type Person} from './types';
import {Field,Modal} from './ui';
import {EmployeeDirectory,EmployeeProfile,UsersAccess,readDirectoryFilters,type DirectoryChanges} from './EmployeeDirectory';
import {openPortalView,setPortalOptions} from './location';
import SearchPicker,{personOption} from './SearchPicker';
import ResetSetupAdminPassword from './ResetSetupAdminPassword';
import {setupAdminEmail} from '../../domain/setup-admin';
import {clientEmailsSchema,MAX_CLIENT_CONTACTS} from '../../domain/client-contacts';
import styles from './PeopleManagement.module.css';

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
 const [role,setRole]=useState('');
 const [relationships,setRelationships]=useState<{person:Person;managerId:string;hrPartnerId:string;clientEmails:string[]}|null>(null);
 const [managerEmailDraft,setManagerEmailDraft]=useState<string|null>(null);
 const [managerEmailError,setManagerEmailError]=useState('');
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
  setRole(person.roles.length===1&&applicationRoleOptions.some(option=>option.id===person.roles[0])?person.roles[0]:'');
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
  setRelationships({person,managerId:current?.manager_id??'',hrPartnerId:current?.hr_partner_id??'',clientEmails:[...(current?.client_emails??[])]});
  setManagerEmailDraft(null);
  setManagerEmailError('');
  setError('');
 }
 function addManagerEmail(){
  if(!relationships||busy||managerEmailDraft===null)return;
  const address=managerEmailDraft.trim().toLowerCase();
  if(relationships.clientEmails.includes(address)){
   setManagerEmailError('This email address is already added.');
   return;
  }
  const contacts=clientEmailsSchema.safeParse([...relationships.clientEmails,address]);
  if(!contacts.success){
   setManagerEmailError(contacts.error.issues[0]?.message??'Enter a valid email address.');
   return;
  }
  setRelationships({...relationships,clientEmails:contacts.data});
  setManagerEmailDraft(null);
  setManagerEmailError('');
 }
 async function saveRelationships(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(busy||!relationships||!validHierarchy)return;
  setBusy(true);
  setError('');
  try{
   const contacts=clientEmailsSchema.safeParse([
    ...relationships.clientEmails,
    ...(managerEmailDraft?.trim()?[managerEmailDraft]:[]),
   ]);
   if(!contacts.success)throw new Error(contacts.error.issues[0]?.message??'Check the client email addresses.');
   await mutate('/api/admin',{action:'hierarchy',employeeId:relationships.person.id,
    managerId:relationships.managerId,hrPartnerId:relationships.hrPartnerId,clientEmails:contacts.data});
   setRelationships(null);
  }catch(cause){
   setError(cause instanceof Error?cause.message:'Unable to save relationships.');
  }finally{setBusy(false)}
 }

 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(busy)return;
  if(!role){setError('Select one application role.');return}
  const form=new FormData(event.currentTarget);
  setBusy(true);
  setError('');
  try{
   const values={displayName:form.get('displayName'),roles:[role]};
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

 return <section className="management-page" data-directory-layout={admin||!profile?true:undefined} ref={root}>
  {refreshError&&<p role="alert" className="form-error">{refreshError}</p>}
  {admin?<UsersAccess refresh={()=>void reloadUsers()} refreshing={refreshing} data={data} filters={filters} update={updateDirectory} onOpen={openPerson} onHierarchy={editRelationships}
   create={()=>{setCreating(true);setEditing(null);setRole('Employee');setError('')}}/>:profile?<EmployeeProfile person={profile} data={data} back={()=>viewProfile()}/>:<EmployeeDirectory
   data={data} filters={filters} update={updateDirectory} onOpen={openPerson}/>}

  {admin&&relationships&&<Modal title="Define hierarchy" close={()=>{if(!busy)setRelationships(null)}}>
   <p className="hint">Set the Manager and HR Manager for <strong>{relationships.person.display_name}</strong>. Both review leave and work-from-home requests. Either can approve or reject; the first decision is final. They can also cancel a pending leave request.</p>
   <form className="hierarchy-form" onSubmit={saveRelationships}>
    <SearchPicker label="Manager" placeholder="Search managers…" options={managerOptions} selectedIds={[relationships.managerId]}
     onPick={managerId=>setRelationships({...relationships,managerId})} disabled={busy} compact required invalid={!managerOptions.some(person=>person.id===relationships.managerId)}/>
    <SearchPicker label="HR Manager" placeholder="Search HR managers…" options={hrOptions} selectedIds={[relationships.hrPartnerId]}
     onPick={hrPartnerId=>setRelationships({...relationships,hrPartnerId})} disabled={busy} compact required invalid={!hrOptions.some(person=>person.id===relationships.hrPartnerId)}/>
    <fieldset className={styles.clientContacts}>
     <legend>Additional manager emails (optional)</legend>
     <p className="hint">Add up to {MAX_CLIENT_CONTACTS} email addresses for work from home updates. The assigned Manager and HR Manager handle approvals.</p>
     {relationships.clientEmails.length?<ul className={styles.contactList} aria-label="Additional managers">
      {relationships.clientEmails.map(email=><li className={styles.contactItem} key={email}>
       <span className={styles.contactIcon}><Mail size={18} aria-hidden="true"/></span>
       <strong className={styles.contactAddress}>{email}</strong>
       <button type="button" className={styles.removeContact} aria-label={'Remove '+email} title="Remove email address" disabled={busy}
        onClick={()=>setRelationships({...relationships,clientEmails:relationships.clientEmails.filter(value=>value!==email)})}><X size={16} aria-hidden="true"/><span>Remove</span></button>
      </li>)}
     </ul>:<p className={styles.contactEmpty}>No additional managers added.</p>}
     {managerEmailDraft===null?<button type="button" className="secondary" disabled={busy||relationships.clientEmails.length>=MAX_CLIENT_CONTACTS}
      onClick={()=>{setManagerEmailDraft('');setManagerEmailError('')}}><Plus size={16} aria-hidden="true"/>Add email address</button>
     :<div className={styles.contactEditor}>
      <label>New email address
       <input type="email" autoFocus autoComplete="off" inputMode="email" maxLength={254} placeholder="manager@client.com" value={managerEmailDraft} disabled={busy}
        onChange={event=>{setManagerEmailDraft(event.target.value);setManagerEmailError('')}}
        onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();addManagerEmail()}}}/>
      </label>
      <div className={styles.contactEditorActions}>
       <button type="button" className="secondary" disabled={busy||!managerEmailDraft.trim()} onClick={addManagerEmail}>Add</button>
       <button type="button" className="icon-button" aria-label="Cancel adding email address" disabled={busy}
        onClick={()=>{setManagerEmailDraft(null);setManagerEmailError('')}}><X size={18}/></button>
      </div>
     </div>}
     {managerEmailError&&<p className="form-error" role="alert">{managerEmailError}</p>}
    </fieldset>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="actions">
     <button type="button" className="secondary" disabled={busy} onClick={()=>setRelationships(null)}>Cancel</button>
     <button className="primary" disabled={busy||!validHierarchy}>{busy?'Saving…':'Save hierarchy'}</button>
    </div>
   </form>
  </Modal>}

  {admin&&(editing||creating)&&<Modal title={creating?'Create local user':'Manage '+editing?.display_name} close={closeForm}>
   {editing && data.actor.roles.includes('Admin') && editing.auth_source==='local'
    && editing.roles.includes('Admin') && editing.email?.toLowerCase()===setupAdminEmail &&
    <ResetSetupAdminPassword key={editing.id} employeeId={editing.id} busy={busy} setBusy={setBusy}/>}
   <form className={styles.userForm} onSubmit={save}>
    {editing&&<Field label="Email address">{editing.email?.trim()?<EmployeeEmail key={editing.id} email={editing.email} full/>:<span className={styles.missing}>Email missing</span>}</Field>}<Field label="Display name *"><input name="displayName" defaultValue={editing?.display_name} required minLength={2} maxLength={150} placeholder="Enter display name"/></Field>
    {creating?<Field label="Email *"><input name="email" type="email" required placeholder="Enter email address"/></Field>:<div className="form-grid">
     {editableFields.map(([name,label,property])=><Field key={name} label={label}><input name={name} defaultValue={
      editing?.[property]?.trim()||(name==='employmentType'?'Permanent':name==='workArrangement'?'Office':'')
     } data-profile-detail={['employeeNumber','department','jobTitle'].includes(name)||undefined} placeholder={'Enter '+label.toLowerCase()} maxLength={name==='employeeNumber'?40:100}/></Field>)}
     <DatePicker label="Date of joining" showLabel timezone={data.policy.timezone} name="joinedOn" defaultValue={editing?.joined_on?.slice(0,10)}/>
     <Field label="Status"><select name="employmentStatus" defaultValue={editing?.employment_status||'Active'}><option>Active</option><option>Inactive</option></select></Field>
    </div>}
    <SearchPicker label="Application role *" compact searchable={false} required invalid={!role} disabled={busy}
     options={applicationRoleOptions} selectedIds={role?[role]:[]} placeholder="Select one application role" onPick={setRole}/>
    {editing&&editing.roles.length>1&&!role&&<p className={styles.missing}>Current roles: {editing.roles.map(value=>applicationRoleOptions.find(option=>option.id===value)?.name??value).join(', ')}. Select one role to save.</p>}

    {error&&<p className="form-error" role="alert">{error}</p>}
    <button className="primary" disabled={busy||!role}>{busy?'Saving…':creating?'Create user':'Save employee'}</button>
   </form>
  </Modal>}
  {password&&<Modal title="Local user created" close={()=>setPassword('')}>
   <p>Copy this generated local password now. It is only shown once here. This account is for the local verification environment.</p>
   <code className="management-password">{password}</code>
   <button className="secondary" onClick={()=>setPassword('')}>Close</button>
  </Modal>}
 </section>;
}
