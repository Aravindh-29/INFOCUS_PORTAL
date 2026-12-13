'use client';
import {useState,type FormEvent} from 'react';
import {Field} from './ui';
import './login.css';
export default function ChangePassword({required=false}:{required?:boolean}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy)return;setBusy(true);setError('');
  const form=new FormData(event.currentTarget);
  try{
   const response=await fetch('/api/auth/password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(form))});
   const result=await response.json();if(!response.ok)throw new Error(result.error||'Unable to change password.');
   setSaved(true);
  }catch(e){setError(e instanceof Error?e.message:'Unable to change password.')}finally{setBusy(false)}
 }
 return <main className="login-shell"><section className="login-story"><div className="brand">INFOCUS<span>Consulting Services</span></div><h1>Keep your account secure.</h1><p>{required?'Choose your own password before continuing to the portal.':'Update your local portal password.'}</p></section><section className="login-card panel"><h2>{required?'Change initial password':'Change password'}</h2>{saved?<><p role="status">Password changed. All existing sessions have been signed out.</p><a className="microsoft-sign-in" href="/login">Sign in with your new password</a></>:<><form onSubmit={submit}><Field label="Current password"><input type="password" name="currentPassword" autoComplete="current-password" maxLength={200} required/></Field><Field label="New password"><input type="password" name="newPassword" autoComplete="new-password" minLength={12} maxLength={200} required/></Field><Field label="Confirm new password"><input type="password" name="confirmPassword" autoComplete="new-password" minLength={12} maxLength={200} required/></Field><p>Use at least 12 characters. After saving, sign in again with your new password.</p>{error&&<p className="form-error" role="alert">{error}</p>}<button type="submit" className="primary wide" disabled={busy}>{busy?'Saving…':'Save new password'}</button></form>{!required&&<p><a href="/">Back to portal</a></p>}</>}</section></main>;
}
