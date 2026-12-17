'use client';

import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Field,Modal} from './ui';

export default function RevealClientSecret({tenant,client,close}:{tenant:string;client:string;close:()=>void}){
 const [secret,setSecret]=useState<string|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const pending=useRef<AbortController|null>(null);

 useEffect(()=>{
  function hideWhenAway(){if(document.visibilityState==='hidden')close()}
  document.addEventListener('visibilitychange',hideWhenAway);
  return ()=>{
   document.removeEventListener('visibilitychange',hideWhenAway);
   pending.current?.abort();
  };
 },[close]);
 useEffect(()=>{
  if(secret===null)return;
  const timer=window.setTimeout(close,30_000);
  return ()=>window.clearTimeout(timer);
 },[secret,close]);

 async function reveal(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(busy)return;
  const form=event.currentTarget;
  const password=new FormData(form).get('password');
  form.reset();
  const controller=new AbortController();
  pending.current=controller;
  setBusy(true);setError('');
  try{
   const response=await fetch('/api/azure',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',signal:controller.signal,
    body:JSON.stringify({action:'revealSecret',tenant,client,password})});
   const result=await response.json();
   if(!response.ok)throw new Error(result.error||'Unable to reveal the client secret.');
   if(typeof result.secret!=='string'||!result.secret)throw new Error('No saved client secret was returned.');
   if(!controller.signal.aborted)setSecret(result.secret);
  }catch(cause){if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:'Unable to reveal the client secret.')}
  finally{if(!controller.signal.aborted)setBusy(false)}
 }

 return <Modal title="Reveal client secret" close={close}>
  {secret===null?<form onSubmit={reveal}>
   <p>Confirm your local Admin password to view the saved client secret. If you sign in with Microsoft, enter the local setup Admin password.</p>
   <Field label="Admin password"><input type="password" name="password" autoComplete="off" required maxLength={200} disabled={busy}/></Field>
   {error&&<p role="alert" className="form-error">{error}</p>}
   <div className="azure-confirm-actions"><button type="button" className="secondary" onClick={close}>Cancel</button><button className="primary" disabled={busy}>{busy?'Verifying…':'Verify and reveal'}</button></div>
  </form>:<>
   <Field label="Saved client secret"><input type="text" readOnly value={secret} autoComplete="off" spellCheck={false} className="azure-revealed-secret"/></Field>
   <p className="hint">The secret will be hidden automatically after 30 seconds.</p>
   <div className="azure-confirm-actions"><button type="button" className="primary" onClick={close}>Hide secret</button></div>
  </>}
 </Modal>;
}
