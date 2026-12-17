'use client';
import {useEffect,useState,type FormEvent} from 'react';
import {Field,Panel} from './ui';
import {emailPreviewScenarios,renderEmail,sampleEmailContext} from '@/domain/email-templates';
import styles from './EmailTemplates.module.css';
type Template={key:string;name:string;description:string;subject:string;body:string;tokens:string[];version:number;defaultSubject:string;defaultBody:string};
export default function EmailTemplates(){
 const [templates,setTemplates]=useState<Template[]>([]),[selected,setSelected]=useState('leave_received');
 const [subject,setSubject]=useState(''),[body,setBody]=useState('');
 const [scenario,setScenario]=useState('default');
 const [editing,setEditing]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[preview,setPreview]=useState<{subject:string;html:string}|null>(null);
 const active=templates.find(t=>t.key===selected);
 let filled:{subject:string;text:string}|null=null,exampleError='';
 if(active&&!editing){
  try{
   filled=renderEmail(selected,sampleEmailContext(selected,scenario),window.location.origin,{subject,body});
  }catch(e){
   exampleError=e instanceof Error?e.message:'Unable to show the email example.';
  }
 }
 async function load(key=selected){
  const response=await fetch('/api/email-templates',{cache:'no-store'}),result=await response.json();
  if(!response.ok)throw Error(result.error||'Unable to load email templates.');
  setTemplates(result.templates);const next=result.templates.find((t:Template)=>t.key===key)??result.templates[0];
  if(next){setSelected(next.key);setSubject(next.subject);setBody(next.body);setScenario(emailPreviewScenarios(next.key)[0].value)}
 }
 useEffect(()=>{let cancelled=false;void(async()=>{
  try{const response=await fetch('/api/email-templates',{cache:'no-store'}),result=await response.json();if(!response.ok)throw Error(result.error||'Unable to load email templates.');if(cancelled)return;setTemplates(result.templates);const first=result.templates[0];if(first){setSelected(first.key);setSubject(first.subject);setBody(first.body);setScenario(emailPreviewScenarios(first.key)[0].value)}}catch(e){if(!cancelled)setError(e instanceof Error?e.message:'Unable to load templates.')}
 })();return()=>{cancelled=true}},[]);
 function select(key:string){const next=templates.find(t=>t.key===key);if(!next)return;setSelected(key);setSubject(next.subject);setBody(next.body);setScenario(emailPreviewScenarios(key)[0].value);setEditing(false);setPreview(null);setError('');setMessage('')}
 async function action(name:'save'|'reset'|'preview'){
  if(!active)return;setBusy(true);setError('');setMessage('');
  try{
   const response=await fetch('/api/email-templates',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:name,key:selected,subject,body,version:active.version,scenario})}),result=await response.json();
   if(!response.ok)throw Error(result.error||'Unable to update template.');
   if(name==='preview')setPreview(result);else{await load(selected);setEditing(false);setPreview(null);setMessage(name==='reset'?'Default template restored.':'Email template saved. New messages use this content when the worker prepares them.');}
  }catch(e){setError(e instanceof Error?e.message:'Unable to update template.')}finally{setBusy(false)}
 }
 function save(e:FormEvent){e.preventDefault();if(editing)void action('save')}
 return <Panel className="padded">
  <h2>Email templates</h2>
  <p>Edit the subject and message used for portal emails. Placeholders are replaced with real request details when an email is prepared. Private leave reasons are not included.</p>
  {error&&<p className="form-error" role="alert">{error}</p>}
  {message&&<p role="status">{message}</p>}
  {!active?<p>{error?'Templates could not be loaded.':'Loading templates…'} {error&&<button type="button" className="text-button" onClick={()=>void load().catch(e=>setError(e.message))}>Try again</button>}</p>:<>
   <Field label="Notification"><select value={selected} disabled={busy} onChange={e=>select(e.target.value)}>{templates.map(t=><option key={t.key} value={t.key}>{t.name}</option>)}</select></Field>
   <p className="hint">{active.description}</p>
   <form onSubmit={save} className={styles.form}>
    {emailPreviewScenarios(selected).length>1&&<Field label="Preview example"><select value={scenario} disabled={busy} onChange={e=>{setScenario(e.target.value);setPreview(null)}}>{emailPreviewScenarios(selected).map(example=><option key={example.value} value={example.value}>{example.label}</option>)}</select></Field>}
    <div className={styles.editorHeader}>
     <p className="hint">{editing?'Edit the template wording. Placeholder values change for each email.':'Filled example using sample names and dates.'}</p>
     <button type="button" className="secondary" disabled={busy} onClick={()=>{setEditing(value=>!value);setPreview(null)}}>{editing?'Show filled example':'Edit template'}</button>
    </div>
    {editing?<>
     <Field label="Email subject"><input value={subject} onChange={e=>{setSubject(e.target.value);setPreview(null)}} required maxLength={180}/></Field>
     <Field label="Email message"><textarea value={body} onChange={e=>{setBody(e.target.value);setPreview(null)}} rows={13} required minLength={20} maxLength={12000}/></Field>
     <p className="hint">Write plain text. {selected==='wfh_client_update'?'Additional manager emails include an information-only footer.':'The email automatically adds INFOCUS styling and an Open in INFOCUS button.'} Keep {'{{details}}'} in leave and work from home templates.</p>
     <details><summary>Available placeholders</summary><div className={styles.tokens}>{active.tokens.map(token=><code key={token}>{'{{'+token+'}}'}</code>)}</div></details>
    </>:filled?<>
     <Field label="Email subject"><input value={filled.subject} readOnly className={styles.filledExample}/></Field>
     <Field label="Email message"><textarea value={filled.text} readOnly className={styles.filledExample} rows={Math.max(10,Math.min(22,filled.text.split('\n').length+1))}/></Field>
    </>:<p role="alert" className="form-error">{exampleError}</p>}
    <div className={styles.actions}>
     {editing&&<button type="submit" className="primary" disabled={busy}>{busy?'Working…':'Save template'}</button>}
     <button type="button" className="secondary" disabled={busy} onClick={()=>void action('preview')}>Preview email</button>
     <button type="button" className="secondary" disabled={busy} onClick={()=>void action('reset')}>Reset to default</button>
    </div>
   </form>
   {preview&&<section className={styles.preview} aria-label="Email preview"><h3>Preview · {emailPreviewScenarios(selected).find(example=>example.value===scenario)?.label}</h3><p>This preview uses fictional details. No email is sent.</p><iframe title="Email template preview" sandbox="" srcDoc={preview.html}/></section>}
  </>}
 </Panel>;
}
