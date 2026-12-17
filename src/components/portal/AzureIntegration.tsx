'use client';
import MailboxIntegration from './MailboxIntegration';
import ChangeTenant from './ChangeTenant';
import RevealClientSecret from './RevealClientSecret';
import {useCallback,useEffect,useState,type FormEvent} from 'react';
import {Eye,RefreshCw} from 'lucide-react';
import './azure-integration.css';
import {Field,Modal,Panel} from './ui';
import AzureSetupGuide from './AzureSetupGuide';

type Status={ssoEnabled:boolean;nextRun:number;syncing:boolean;tenant?:string;client?:string;redirect:string;last?:{status:string;processed:number;message:string;finished_at:string}};
export default function AzureIntegration(){
 const [tab,setTab]=useState("sync");
 const [now,setNow]=useState(Date.now);
 const [guideOpen,setGuideOpen]=useState(false);
 const [changingTenant,setChangingTenant]=useState(false);
 const [revealConnection,setRevealConnection]=useState<{tenant:string;client:string}|null>(null);
 const closeReveal=useCallback(()=>setRevealConnection(null),[]);
 const [pendingSso,setPendingSso]=useState<boolean|null>(null);
 const [status,setStatus]=useState<Status|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 async function refresh(){
  const response=await fetch('/api/azure',{cache:'no-store'});
  if(!response.ok)throw Error('Unable to load connection status.');
  setStatus(await response.json());
 }
 useEffect(()=>{const load=()=>refresh().catch(e=>setMessage(e.message));void load();const timer=setInterval(load,3000);const clock=setInterval(()=>setNow(Date.now()),1000);return()=>{clearInterval(timer);clearInterval(clock)}},[]);
 async function run(body:Record<string,unknown>){
  setBusy(true);setMessage('');
  try{const response=await fetch('/api/azure',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   const result=await response.json();if(!response.ok)throw Error(result.error);
   setMessage(body.action==="sso"?"Sign-in settings saved.":"Sync complete. "+result.processed+" enabled directory members checked.");await refresh();
  }catch(e){setMessage(e instanceof Error?e.message:'Sync failed.')}finally{setBusy(false)}
 }
 function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();const form=event.currentTarget;const values=Object.fromEntries(new FormData(form));if(!values.secret && status?.tenant && (values.tenant!==status.tenant || values.client!==status.client)){setMessage('Enter the client secret for the changed connection.');return;}(form.elements.namedItem('secret') as HTMLInputElement).value='';void run(values.secret ? values : {action:'sync'})}
 const seconds=Math.max(0,Math.ceil(((status?.nextRun||0)-now)/1000));
 const syncing=busy||!!status?.syncing;
 return <section><header className="psp-page-heading"><h1>Azure integration</h1><button type="button" className="secondary" aria-haspopup="dialog" onClick={()=>setGuideOpen(true)}>Guide</button></header>
 {changingTenant&&<ChangeTenant close={()=>setChangingTenant(false)}/>}
 {revealConnection&&<RevealClientSecret {...revealConnection} close={closeReveal}/>}
 {guideOpen&&<AzureSetupGuide redirect={status?.redirect} initialTopic={tab==='sso'?'sso':'sync'} close={()=>setGuideOpen(false)}/>}
 {pendingSso!==null&&<Modal title={pendingSso?'Disable password login?':'Enable password login?'} close={()=>setPendingSso(null)}>
  <p>{pendingSso?'Password-based login will be disabled for everyone, including local administrators. Users will sign in with Microsoft. Existing local login sessions will end.':'Password-based login will be enabled for eligible local accounts alongside Microsoft sign-in. Microsoft accounts will continue to use Microsoft sign-in.'}</p>
  <p>{pendingSso?'Make sure you have tested Microsoft sign-in with an active administrator account before continuing.':'Users will be able to choose the available sign-in method on the login page.'}</p>
  <div className="azure-confirm-actions"><button type="button" className="secondary" onClick={()=>setPendingSso(null)}>Cancel</button><button type="button" className="primary" disabled={busy} onClick={()=>{const enabled=pendingSso;setPendingSso(null);void run({action:'sso',enabled})}}>Confirm</button></div>
 </Modal>}
 <div className="azure-tabs" aria-label="Azure integration settings">
  <button type="button" aria-pressed={tab==='sync'} onClick={()=>setTab('sync')}>Directory sync</button>
  <button type="button" aria-pressed={tab==='mailbox'} onClick={()=>setTab('mailbox')}>Mailbox integration</button>
  <button type="button" aria-pressed={tab==='sso'} onClick={()=>setTab('sso')}>Microsoft SSO</button>
 </div>
 {tab==='mailbox'?<MailboxIntegration/>:tab==='sso'?<Panel><div className="psp-detail-body"><h2>Microsoft single sign-on</h2>
 <p>Employees sign in with their Microsoft organization account. INFOCUS administrators activate users, assign roles and define their hierarchy.</p>
 {status&&<><dl><dt>Directory ID</dt><dd>{status.tenant}</dd><dt>Application ID</dt><dd>{status.client}</dd><dt>Web redirect URI</dt><dd><code>{status.redirect}</code></dd></dl>
 <p>The saved Azure connection supplies the credentials for SSO. Update them in Directory sync.</p>
 <label><input type="checkbox" checked={status.ssoEnabled} disabled={busy} onChange={e=>setPendingSso(e.target.checked)}/> Use Microsoft SSO as the login entry point</label>
 <p>In Azure, open App registrations → INFOCUS Company Portal → Authentication, and register the Web redirect URI above. In Enterprise applications → Properties, set Assignment required to No for portal-managed access. Activate each user and assign their role in INFOCUS → Users &amp; access.</p>
 <a className="secondary" href="/auth/sign-in" target="_blank" rel="noopener noreferrer">Test Microsoft sign-in</a></>}
 <p role="status">{message}</p></div></Panel>:<Panel><div className="psp-detail-body"><h2>Microsoft Entra ID</h2><p>Sync enabled directory members every five minutes. New employees start inactive until an administrator completes onboarding.</p>
 {status&&<><p>Web redirect URI <code>{status.redirect}</code></p><form onSubmit={submit} className="form-grid" key={status.tenant}><Field label="Directory (tenant) ID"><input name="tenant" required defaultValue={status.tenant}/></Field><Field label="Application (client) ID"><input name="client" required defaultValue={status.client}/></Field><Field label="Client secret value"><div className="azure-secret-field"><input name="secret" type="password" autoComplete="new-password" placeholder={status.tenant ? "••••••••••••" : undefined} title={status.tenant ? "Saved secret. Enter a new value to replace it." : undefined} required={!status.tenant}/><button type="button" className="icon-button" aria-label="Reveal saved client secret" aria-haspopup="dialog" disabled={!status.tenant||!status.client||syncing} title={status.tenant?'Verify your identity to reveal the saved client secret':'Save the Azure connection first'} onClick={()=>{if(status.tenant&&status.client)setRevealConnection({tenant:status.tenant,client:status.client})}}><Eye size={20} aria-hidden="true"/></button></div></Field>
 <button className="primary" disabled={busy}>{busy?'Connecting…':'Save connection and sync'}</button></form>
 {status.tenant&&<div className="azure-schedule"><button className="secondary" disabled={syncing} onClick={()=>run({action:'sync'})}><RefreshCw aria-hidden="true" size={17} className={syncing?'azure-spinning':undefined}/>{syncing?'Syncing…':'Sync now'}</button>
 {status.nextRun>0&&<div>Next automatic sync <strong>{new Date(status.nextRun).toLocaleTimeString()}</strong> <span className="azure-countdown" role="timer" aria-label="Time until next automatic sync">{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</span></div>}</div>}
 {status.last&&<p>Last run · {new Date(status.last.finished_at).toLocaleString()} · {status.last.status} · {status.last.status==='Succeeded'?status.last.processed+' members':status.last.message}</p>}</>}
 <button type="button" className="secondary" disabled={syncing} aria-haspopup="dialog" onClick={()=>setChangingTenant(true)}>Change tenancy</button>
 <p role="status">{message}</p></div></Panel>}</section>
}
