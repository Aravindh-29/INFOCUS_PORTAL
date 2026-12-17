'use client';

import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Field,Modal} from './ui';
import {verifyInMicrosoftWindow} from './secret-reveal-window';

export default function RevealClientSecret({tenant,client,close}:{tenant:string;client:string;close:()=>void}){
 const [secret,setSecret]=useState<string|null>(null);
 const [busy,setBusy]=useState<'local'|'microsoft'|null>(null);
 const [microsoftVerified,setMicrosoftVerified]=useState(false);
 const [error,setError]=useState('');
 const pending=useRef<AbortController|null>(null);

 useEffect(()=>()=>pending.current?.abort(),[]);
 useEffect(()=>{
  if(secret===null)return;
  function hideWhenAway(){if(document.visibilityState==='hidden')close()}
  document.addEventListener('visibilitychange',hideWhenAway);
  hideWhenAway();
  const timer=window.setTimeout(close,30_000);
  return ()=>{document.removeEventListener('visibilitychange',hideWhenAway);window.clearTimeout(timer)};
 },[secret,close]);

 async function reveal(method:'local'|'microsoft',password?:FormDataEntryValue|null){
  if(pending.current)return;
  const controller=new AbortController();
  pending.current=controller;
  setBusy(method);setError('');
  try{
   if(method==='microsoft'&&!microsoftVerified){
    await verifyInMicrosoftWindow(tenant,client,controller.signal);
    controller.signal.throwIfAborted();
    if(document.visibilityState==='hidden'){
     setMicrosoftVerified(true);
     return;
    }
   }
   setMicrosoftVerified(false);
   const response=await fetch('/api/azure',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',signal:controller.signal,
    body:JSON.stringify({action:'revealSecret',tenant,client,method,password})});
   const result=await response.json();
   if(!response.ok)throw new Error(result.error||'Unable to reveal the client secret.');
   if(typeof result.secret!=='string'||!result.secret)throw new Error('No saved client secret was returned.');
   if(!controller.signal.aborted){if(document.visibilityState==='hidden')close();else setSecret(result.secret)}
  }catch(cause){if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:'Unable to reveal the client secret.')}
  finally{if(pending.current===controller){pending.current=null;if(!controller.signal.aborted)setBusy(null)}}
 }
 function submitPassword(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const form=event.currentTarget;
  const password=new FormData(form).get('password');
  form.reset();
  void reveal('local',password);
 }
 function cancelVerification(){
  pending.current?.abort();
  pending.current=null;
  setBusy(null);
 }

 return <Modal title="Reveal client secret" close={close}>
  {secret===null?<div className="azure-reveal-options">
   <p>Verify with your Microsoft Admin account or the local Admin password to view the saved secret.</p>
   <button type="button" className="secondary" disabled={busy!==null} onClick={()=>void reveal('microsoft')}>{microsoftVerified?'Reveal verified secret':'Verify with Microsoft'}</button>
   {busy==='microsoft'&&<div className="azure-verification-pending"><span role="status">Complete sign-in in the Microsoft window.</span><button type="button" className="secondary" onClick={cancelVerification}>Cancel verification</button></div>}
   <form onSubmit={submitPassword}>
    <Field label="Local Admin password"><input type="password" name="password" autoComplete="off" required maxLength={200} disabled={busy!==null}/></Field>
    <div className="azure-confirm-actions"><button type="button" className="secondary" onClick={close}>Cancel</button><button className="primary" disabled={busy!==null}>{busy==='local'?'Verifying…':'Verify and reveal'}</button></div>
   </form>
   {error&&<p role="alert" className="form-error">{error}</p>}
  </div>:<>
   <Field label="Saved client secret"><input type="text" readOnly value={secret} autoComplete="off" spellCheck={false} className="azure-revealed-secret"/></Field>
   <p className="hint">The secret will be hidden automatically after 30 seconds.</p>
   <div className="azure-confirm-actions"><button type="button" className="primary" onClick={close}>Hide secret</button></div>
  </>}
 </Modal>;
}
