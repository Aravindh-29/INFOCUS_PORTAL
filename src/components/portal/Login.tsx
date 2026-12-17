'use client';

import {useState,type FormEvent} from 'react';
import {ArrowRight,CalendarDays,Clock3,Eye,EyeOff,LoaderCircle,LockKeyhole,Mail,ShieldCheck} from 'lucide-react';
import InfocusWordmarkAnimation from '../brand/InfocusWordmarkAnimation';
import LoginRibbon from './LoginRibbon';
import {safeAuthReturn} from '../../domain/auth-return';
import './login.css';

function MicrosoftLogo(){
 return <svg width="22" height="22" viewBox="0 0 21 21" aria-hidden="true" focusable="false">
  <path fill="#f25022" d="M0 0h10v10H0z"/><path fill="#7fba00" d="M11 0h10v10H11z"/>
  <path fill="#00a4ef" d="M0 11h10v10H0z"/><path fill="#ffb900" d="M11 11h10v10H11z"/>
 </svg>;
}

export default function Login({microsoft=false,returnTo='/',sessionEnded=false}:{microsoft?:boolean;returnTo?:string;sessionEnded?:boolean}){
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const [showPassword,setShowPassword]=useState(false);
 const destination=safeAuthReturn(returnTo);

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(busy)return;
  setBusy(true);
  setError('');
  const form=new FormData(event.currentTarget);
  try{
   const response=await fetch('/api/auth/local',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({email:form.get('email'),password:form.get('password')})
   });
   const result=await response.json();
   if(!response.ok)throw new Error(result.error||'Unable to sign in.');
   window.location.assign(destination);
  }catch(cause){
   setError(cause instanceof Error?cause.message:'Unable to sign in.');
   setBusy(false);
  }
 }

 return <main className="login-shell portal-login">
  <LoginRibbon/>
  <section className="login-story" aria-label="INFOCUS Company Portal">
   <div className="brand"><InfocusWordmarkAnimation mode="intro"/><span>Consulting Services</span></div>
   <div className="login-story-content">
    <span className="eyebrow">CONNECTED WORK. CLEARER DAYS.</span>
    <h2>A little more focus.<br/>A lot more possibility.</h2>
    <p>Your projects, your time and your people.<br/>Together in one thoughtful workspace.</p>
    <div className="login-features">
     <span><CalendarDays aria-hidden="true"/><span>Resource planning</span></span>
     <span><Clock3 aria-hidden="true"/><span>Project time</span></span>
     <span><ShieldCheck aria-hidden="true"/><span>Leave approvals</span></span>
    </div>
   </div>
   <small>INFOCUS CONSULTING SERVICES</small>
  </section>
  <section className="login-card panel" aria-labelledby="login-heading">
   <span className="eyebrow">WELCOME TO YOUR WORKSPACE</span>
   <h1 id="login-heading">Good to see you.</h1>
   <p className={sessionEnded?'login-intro session-ended':'login-intro'}>{sessionEnded?'Your session has ended. Sign in again to return to your page.':'Sign in to access your company portal.'}</p>
   <form onSubmit={submit} aria-busy={busy}>
    <div className="sign-in-field">
     <label htmlFor="login-email">Username or email</label>
     <div className="login-input">
      <Mail className="login-field-icon" size={18} aria-hidden="true"/>
      <input id="login-email" type="text" name="email" autoComplete="username" maxLength={150} required placeholder="Admin or your email address"/>
     </div>
    </div>
    <div className="sign-in-field">
     <label htmlFor="login-password">Password</label>
     <div className="login-input login-password-field">
      <LockKeyhole className="login-field-icon" size={18} aria-hidden="true"/>
      <input id="login-password" type={showPassword?'text':'password'} name="password" autoComplete="current-password" maxLength={200} required placeholder="Enter your password"/>
      <button type="button" aria-label={showPassword?'Hide password':'Show password'} aria-pressed={showPassword} onClick={()=>setShowPassword(value=>!value)}>
       {showPassword?<EyeOff size={19} aria-hidden="true"/>:<Eye size={19} aria-hidden="true"/>}
      </button>
     </div>
    </div>
    {error&&<p role="alert" className="form-error login-error">{error}</p>}
    <button type="submit" className="primary wide" disabled={busy}>{busy?'Signing in…':'Sign in'}{busy?<LoaderCircle size={18} className="login-spinner" aria-hidden="true"/>:<ArrowRight size={18} aria-hidden="true"/>}</button>
   </form>
   {microsoft?<a className="microsoft-sign-in" href={'/auth/sign-in?'+new URLSearchParams({returnTo:destination})}><MicrosoftLogo/><span>Sign in with Microsoft</span></a>
    :<button type="button" className="microsoft-sign-in" disabled aria-describedby="microsoft-setup"><MicrosoftLogo/><span>Sign in with Microsoft</span></button>}
   {!microsoft&&<p id="microsoft-setup" className="microsoft-setup">Available after Microsoft Entra ID is connected.</p>}
   <div className="login-note"><ShieldCheck size={19} aria-hidden="true"/><span>Administrator setup access<br/>Local login is disabled when Microsoft SSO is enabled.</span></div>
  </section>
 </main>;
}
