'use client';
import {useState} from 'react';
import {Check,Copy} from 'lucide-react';
import './employee-email.css';

export default function EmployeeEmail({email,full=false}:{email?:string;full?:boolean}){
 const [copied,setCopied]=useState(false),[error,setError]=useState(false);
 async function copy(){
  try{await navigator.clipboard.writeText(email!);setCopied(true);setError(false)}
  catch{setError(true);setCopied(false)}
 }
 if(!email)return <span>—</span>;
 return <span className={'employee-email'+(full?' employee-email-full':'')}>
  <span className="employee-email-text" title={email}>{email}</span>
  <button type="button" className="employee-email-copy" onClick={copy} aria-label={copied?'Email copied':'Copy email '+email} title={copied?'Copied':'Copy email'}>
   {copied?<Check size={16} aria-hidden="true"/>:<Copy size={16} aria-hidden="true"/>}
  </button>
  <span role="status" className={error?'employee-email-error':'employee-email-status'}>{error?'Copy failed. Select and copy the email.':copied?'Email copied':''}</span>
 </span>;
}
