'use client';
import {useEffect,useState,type FormEvent} from 'react';
import {Field,Modal} from './ui';
type Preview={users:number;timesheets:number;leaves:number;setupAdminReady:boolean;tenant:string|null};
export default function ChangeTenant({close}:{close:()=>void}){
 const [preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let active=true;void fetch('/api/azure',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'tenantPreview'})}).then(async response=>{const data=await response.json();if(!response.ok)throw Error(data.error);if(active)setPreview(data)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[]);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy||!preview)return;
  const form=new FormData(event.currentTarget);setBusy(true);setError('');
  try{
   const response=await fetch('/api/azure',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'changeTenant',tenant:preview.tenant,confirmation:form.get('confirmation'),password:form.get('password')})});
   const result=await response.json();if(!response.ok)throw Error(result.error);
   window.location.assign('/login');
  }catch(e){setError(e instanceof Error?e.message:'Unable to change tenancy.');setBusy(false)}
 }
 return <Modal title="Change tenancy" close={()=>{if(!busy)close()}}>
  <p>This permanently removes every user except the local setup Admin, including Microsoft administrators. It also clears <strong>all</strong> timesheets, leave requests, leave balances, assignments, hierarchy, notifications and email history, including any belonging to the setup Admin.</p>
  <p>Companies, projects, company configuration and audit history remain. SSO and email will be disabled, the saved Azure connection will be removed, and everyone will be signed out. Take a database backup before continuing.</p>
  {preview?<><p><strong>{preview.users} users, {preview.timesheets} timesheets and {preview.leaves} leave requests</strong> will be removed. Counts may change if others are using the portal.</p>
  {!preview.setupAdminReady?<p role="alert">Activate the local setup Admin and complete its initial password setup before changing tenancy.</p>:<form onSubmit={submit}>
   <p>After confirmation, sign in as the local setup Admin, then enter the new tenant details in Directory sync. Your setup Admin password will not be reset.</p>
   <Field label="Local setup Admin password"><input type="password" name="password" autoComplete="off" required maxLength={200}/></Field>
   <Field label="Type CHANGE TENANT to confirm"><input name="confirmation" required pattern="CHANGE TENANT" autoComplete="off"/></Field>
   <div className="azure-confirm-actions"><button type="button" className="secondary" disabled={busy} onClick={close}>Cancel</button><button className="primary" disabled={busy}>{busy?'Changing tenancy…':'Confirm change tenancy'}</button></div>
  </form>}</>:<p>Loading affected users…</p>}
  {error&&<p className="form-error" role="alert">{error}</p>}
 </Modal>;
}
