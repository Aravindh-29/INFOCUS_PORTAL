'use client';
import {useEffect,useState} from 'react';
import {mailCases} from '../../domain/mail-cases';
import {Field,Panel} from './ui';
type Config={enabled:boolean;sender:string;leave_enabled:boolean;staffing_enabled:boolean;other_enabled:boolean;reminder_enabled:boolean;reminder_days:number;worker_at?:string};
type Log={id:string;subject:string;email:string;status:string;last_error:string;created_at:string};
export default function MailboxIntegration(){
 const [config,setConfig]=useState<Config|null>(null),[logs,setLogs]=useState<Log[]>([]),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[worker,setWorker]=useState<string>(),[azure,setAzure]=useState(false);
 async function refresh(initial=false){const r=await fetch('/api/mailbox',{cache:'no-store'});const b=await r.json();if(!r.ok)throw Error(b.error);if(initial)setConfig(b.config);setWorker(b.config.worker_at);setLogs(b.log);setAzure(b.azureConfigured)}
 useEffect(()=>{void refresh(true).catch(e=>setMessage(e.message));const t=setInterval(()=>void refresh().catch(e=>setMessage(e.message)),5000);return()=>clearInterval(t)},[]);
 async function action(body:Record<string,unknown>){setBusy(true);setMessage('');try{const r=await fetch('/api/mailbox',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const b=await r.json();if(!r.ok)throw Error(b.error);setMessage(body.action==='save'?'Mailbox settings saved.':'Email queued. The background worker checks every minute.');await refresh()}catch(e){setMessage(e instanceof Error?e.message:'Request failed')}finally{setBusy(false)}}
 const stale=!worker||Date.now()-new Date(worker).getTime()>180000;
 return <Panel><div className="psp-detail-body"><h2>Mailbox integration</h2>
 <p>Send notifications from your Microsoft 365 mailbox using the saved Azure connection. Employees receive mail at their current profile email address.</p>
 <details><summary>Setup guide — Microsoft 365 email</summary><ol>
 <li>Save your tenant ID, client ID and secret in Directory sync.</li>
 <li>In Azure → App registrations → your INFOCUS app → API permissions → Add a permission → Microsoft Graph → Application permissions, add <b>Mail.Send</b>. Grant admin consent.</li>
 <li>Use an existing Exchange Online mailbox, for example notifications@yourcompany.com. Have your Microsoft 365 administrator restrict this application's mailbox access to that sender.</li>
 <li>Enter the sender below and save. Keep automatic notifications disabled until your test succeeds.</li>
 <li>Click Send test email. It goes to your own signed-in administrator profile email. Check the activity table, mailbox inbox and Sent Items.</li>
 <li>Enable notifications and select the categories. Only new events are queued; old notifications are not emailed.</li>
 </ol><p>Accepted means Microsoft accepted the message for processing, not confirmed inbox delivery. For Failed entries, correct the configuration before retrying. For Unknown entries, check Sent Items first; retrying may send a duplicate.</p></details>
 {!azure&&<p role="alert">Save an Azure connection in Directory sync before enabling mail.</p>}
 {config&&<form className="form-grid" onSubmit={e=>{e.preventDefault();void action({action:'save',config})}}>
 <Field label="Sender mailbox"><input type="email" required value={config.sender} onChange={e=>setConfig({...config,sender:e.target.value})} placeholder="notifications@yourcompany.com"/></Field>
 <Field label="Remind after more than this many incomplete working days"><input type="number" min={1} max={30} required value={config.reminder_days} onChange={e=>setConfig({...config,reminder_days:Number(e.target.value)})}/></Field>
 {([['enabled','Enable automatic email notifications'],['leave_enabled','Leave requests and decisions'],['staffing_enabled','Projects and reporting hierarchy'],['other_enabled','Account, leave allowance and other notifications'],['reminder_enabled','Incomplete timesheet reminders']] as const).map(([key,label])=><label key={key}><input type="checkbox" checked={config[key]} onChange={e=>setConfig({...config,[key]:e.target.checked})}/> {label}</label>)}
 <button className="primary" disabled={busy}>Save mailbox settings</button><button className="secondary" type="button" disabled={busy} onClick={()=>void action({action:'test'})}>Send test email to me</button>
 </form>}
 <p>Default reminder: four or more incomplete working days in the last 30 days, once per day. Uses the company timezone and expected daily hours; excludes holidays and approved full-day leave, and reduces expected hours for half-day leave. Counts only days since onboarding and email enablement. Saving missing hours stops further reminders when fewer than four days remain.</p>
 <p role="status">{message}</p><p role={stale?'alert':undefined}>{stale?'Background worker has not checked in recently. Start or restart infocus-worker to send queued mail.':'Background worker last checked: '+new Date(worker!).toLocaleString()}</p>
 <h3>Notification checklist</h3><div style={{overflowX:"auto"}}><table style={{width:"100%",textAlign:"left"}}><thead><tr><th>Event</th><th>Recipients</th></tr></thead><tbody>{mailCases.map(([event,recipients])=><tr key={event}><td>{event}</td><td>{recipients}</td></tr>)}</tbody></table></div>
 <h3>Email activity — latest 50 messages</h3><div style={{overflowX:'auto'}}><table style={{width:'100%',textAlign:'left'}}><thead><tr><th>Time</th><th>Recipient</th><th>Subject</th><th>Status</th><th>Details</th></tr></thead><tbody>{logs.map(l=><tr key={l.id}><td>{new Date(l.created_at).toLocaleString()}</td><td>{l.email||'Removed user'}</td><td>{l.subject}</td><td>{l.status}</td><td>{l.last_error}{['Failed','Unknown'].includes(l.status)&&<button className="secondary" disabled={busy} onClick={()=>{if(window.confirm('Check Sent Items first. Retrying an unknown result may send a duplicate. Queue this email again?'))void action({action:'retry',id:l.id})}}>Retry</button>}</td></tr>)}</tbody></table>{!logs.length&&<p>No emails queued yet.</p>}</div>
 </div></Panel>;
}
