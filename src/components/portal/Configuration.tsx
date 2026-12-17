'use client';

import {useEffect,useId,useRef,useState,type FormEvent,type KeyboardEvent} from 'react';
import {useSearchParams} from 'next/navigation';
import DatePicker from './DatePicker';
import EmailTemplates from './EmailTemplates';
import {setPortalOptions} from './location';
import {dateLabel,type Workspace,type Mutate,type LeaveType} from './types';
import {Panel,Field,Modal,Badge} from './ui';
import styles from './Configuration.module.css';

const tabs=[
 {id:'working-time',label:'Working time'},
 {id:'leave',label:'Leave'},
 {id:'page-defaults',label:'Page defaults'},
 {id:'automation',label:'Approval automation'},
 {id:'email-templates',label:'Email templates'},
] as const;
type ConfigurationTab=typeof tabs[number]['id'];

function approvalRuleDescription(type:LeaveType){
 if(!type.active)return 'Leave type is inactive.';
 if(!type.auto_approve)return 'Requires a manual decision.';
 if(!type.approval_wait_hours)return 'Automatically approved on submission.';
 const days=Number((type.approval_wait_hours/24).toFixed(2));
 return 'Automatically approved after '+days+(days===1?' day':' days')+' if still pending.';
}

export default function Configuration({data,mutate,initialTab}:{data:Workspace;mutate:Mutate;initialTab?:ConfigurationTab}){
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const [leave,setLeave]=useState<LeaveType|null|undefined>();
 const [message,setMessage]=useState('');
 const [removing,setRemoving]=useState<LeaveType|null>(null);
 const [holidayOpen,setHolidayOpen]=useState(false);
 const search=useSearchParams();
 const id=useId();
 const tabList=useRef<HTMLDivElement>(null);
 const invalidField=useRef<HTMLInputElement|HTMLSelectElement|null>(null);
 const requestedTab=initialTab??search.get('configTab');
 const legacyLeaveTab=requestedTab==='leave-approvals'||requestedTab==='leave-types';
 const active=legacyLeaveTab?'leave':tabs.find(tab=>tab.id===requestedTab)?.id??tabs[0].id;
 const showPolicy=active==='working-time'||active==='page-defaults';
 const leaveTypes=data.leaveTypes.filter(type=>!type.removed_at);
 const p=data.policy;

 function selectTab(tab:ConfigurationTab){
  setPortalOptions({configTab:tab===tabs[0].id?null:tab});
 }

 function moveTab(event:KeyboardEvent<HTMLButtonElement>,index:number){
  const next={
   ArrowLeft:(index+tabs.length-1)%tabs.length,
   ArrowRight:(index+1)%tabs.length,
   Home:0,
   End:tabs.length-1,
  }[event.key];
  if(next===undefined)return;
  event.preventDefault();
  selectTab(tabs[next].id);
  tabList.current?.querySelectorAll('button')[next]?.focus();
 }

 function panelProps(tab:ConfigurationTab){
  return {role:'tabpanel',id:id+'-panel-'+tab,'aria-labelledby':id+'-tab-'+tab,hidden:active!==tab};
 }

 useEffect(()=>{
  if(legacyLeaveTab)setPortalOptions({configTab:'leave'});
 },[legacyLeaveTab]);

 useEffect(()=>{
  const field=invalidField.current;
  if(field?.closest('[role="tabpanel"][hidden]'))return;
  invalidField.current=null;
  field?.reportValidity();
 },[active]);

 async function policy(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const form=event.currentTarget;
  const invalid=Array.from(form.elements).find((field):field is HTMLInputElement|HTMLSelectElement=>
   (field instanceof HTMLInputElement||field instanceof HTMLSelectElement)&&!field.validity.valid
  );
  if(invalid){
   const target=invalid.closest<HTMLElement>('[data-policy-tab]')?.dataset.policyTab;
   const tab=tabs.find(item=>item.id===target);
   if(tab&&tab.id!==active){
    invalidField.current=invalid;
    selectTab(tab.id);
   }else invalid.reportValidity();
   return;
  }
  const fields=new FormData(form);
  setBusy(true);
  setError('');
  setMessage('');
  try{
   await mutate('/api/configuration',{
    action:'policy',version:p.version,dailyMinutes:Number(fields.get('dailyHours'))*60,
    timezone:fields.get('timezone'),workStart:fields.get('workStart'),workEnd:fields.get('workEnd'),
    workingDays:fields.getAll('workingDays').map(Number),weekendEntryEnabled:fields.has('weekendEntryEnabled'),
    defaultLocation:fields.get('defaultLocation'),defaultLandingPage:fields.get('defaultLandingPage'),
   });
   setMessage('Company configuration saved.');
  }catch(cause){
   setError(cause instanceof Error?cause.message:'Unable to save.');
  }finally{
   setBusy(false);
  }
 }

 async function leaveSave(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const fields=new FormData(event.currentTarget);
  setBusy(true);
  setError('');
  setMessage('');
  try{
   await mutate('/api/configuration',{
    action:'leaveType',...(leave?.id?{id:leave.id}:{}),name:fields.get('name'),
    active:fields.has('active'),defaultDays:fields.get('defaultDays')===''?null:Number(fields.get('defaultDays')),
   });
   setLeave(undefined);
  }catch(cause){
   setError(cause instanceof Error?cause.message:'Unable to save.');
  }finally{
   setBusy(false);
  }
 }

 async function saveRule(event:FormEvent<HTMLFormElement>,type:LeaveType){
  event.preventDefault();
  const fields=new FormData(event.currentTarget);
  const waitingDays=Number(fields.get('waitingDays'));
  setBusy(true);
  setError('');
  setMessage('');
  try{
   await mutate('/api/configuration',{
    action:'leaveApprovalRule',id:type.id,enabled:fields.has('enabled'),
    waitHours:waitingDays===0?0:Math.max(1,Math.round(waitingDays*24)),
   });
   setMessage('Approval rule saved for '+type.name+'.');
  }catch(cause){
   setError(cause instanceof Error?cause.message:'Unable to save the approval rule.');
  }finally{
   setBusy(false);
  }
 }

 async function removeLeaveType(){
  if(!removing)return;
  setBusy(true);
  setError('');
  setMessage('');
  try{
   await mutate('/api/configuration',{action:'removeLeaveType',id:removing.id});
   setMessage(removing.name+' was removed from the available leave types.');
   setRemoving(null);
  }catch(cause){
   setError(cause instanceof Error?cause.message:'Unable to remove the leave type.');
  }finally{
   setBusy(false);
  }
 }

 async function saveHoliday(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const fields=new FormData(event.currentTarget);
  setBusy(true);
  setError('');
  setMessage('');
  try{
   await mutate('/api/configuration',{action:'holiday',day:fields.get('day'),name:fields.get('name')});
   setHolidayOpen(false);
   setMessage('Company holiday saved.');
  }catch(cause){
   setError(cause instanceof Error?cause.message:'Unable to save the holiday.');
  }finally{
   setBusy(false);
  }
 }

 async function checkApprovals(){
  setBusy(true);
  setError('');
  setMessage('');
  try{
   const result=await mutate('/api/configuration',{action:'runAutomation'}) as {processed:number;failed:number;disabled?:boolean};
   setMessage(result.disabled?'Automatic approvals are disabled in configuration.':result.processed+' approved, '+result.failed+' deferred for validation.');
  }catch(cause){
   setError(cause instanceof Error?cause.message:'Automation failed.');
  }finally{
   setBusy(false);
  }
 }

 function editLeave(type:LeaveType|null){
  setError('');
  setMessage('');
  setLeave(type);
 }

 const savePolicy=<div className={styles.actions}>
  <button className="primary" disabled={busy}>{busy?'Saving…':'Save company configuration'}</button>
 </div>;

 return <section className="management-page">
  <div className="page-heading">
   <div>
    <h1>Company configuration</h1>
    <p>Work rules, leave approvals, leave allowances and portal defaults.</p>
   </div>
  </div>

  <div className={styles.tabs} role="tablist" aria-label="Company configuration sections" ref={tabList}>
   {tabs.map(({id:tab,label},index)=><button
    key={tab} id={id+'-tab-'+tab} type="button" role="tab" aria-selected={active===tab}
    aria-controls={id+'-panel-'+tab} tabIndex={active===tab?0:-1}
    onClick={()=>selectTab(tab)} onKeyDown={event=>moveTab(event,index)}
   >{label}</button>)}
  </div>

  {error&&<p className="form-error" role="alert">{error}</p>}
  {message&&<p className="management-success" role="status">{message}</p>}

  <form className="panel" noValidate onSubmit={policy} hidden={!showPolicy}>
   <section {...panelProps('working-time')} className="padded" data-policy-tab="working-time" key={'working-'+p.version}>
    <h2>Working time</h2>
    <div className="management-form-grid">
     <Field label="Standard workday for leave (hours)">
      <input name="dailyHours" type="number" min="1" max="24" step="0.25" defaultValue={p.daily_minutes/60} required/>
     </Field>
     <Field label="Work starts"><input type="time" name="workStart" defaultValue={p.work_start.slice(0,5)} required/></Field>
     <Field label="Work ends"><input type="time" name="workEnd" defaultValue={p.work_end.slice(0,5)} required/></Field>
     <Field label="Time zone"><input name="timezone" defaultValue={p.timezone} placeholder="Asia/Singapore" required/></Field>
    </div>
    <fieldset className="management-weekdays">
     <legend>Required working days</legend>
     {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((day,index)=>
      <label key={day}><input type="checkbox" name="workingDays" value={index} defaultChecked={p.working_days.includes(index)}/>{day}</label>
     )}
    </fieldset>
    <label className="check-field">
     <input type="checkbox" name="weekendEntryEnabled" defaultChecked={p.weekend_entry_enabled}/>Allow effort entry on optional non-working days
    </label>
    <p>Combined effort can be recorded up to 24 hours per day. The standard workday is used for partial-day leave.</p>
   </section>

   <section {...panelProps('page-defaults')} className="padded" data-policy-tab="page-defaults" key={'defaults-'+p.version}>
    <h2>Page defaults</h2>
    <div className="management-form-grid">
     <Field label="Default work location">
      <select name="defaultLocation" defaultValue={p.default_location}>
       {['Office','Home','Client office'].map(location=><option key={location}>{location}</option>)}
      </select>
     </Field>
     <Field label="Employee landing page">
      <select name="defaultLandingPage" defaultValue={p.default_landing_page}>
       {['Dashboard','Personal Staffing Page','Fill timesheet'].map(page=><option key={page}>{page}</option>)}
      </select>
     </Field>
    </div>
    <p>Work schedules use this configuration. Client and project lists, assignments and hierarchy come from your management records.</p>
   </section>

   {showPolicy&&savePolicy}
  </form>

  <section {...panelProps('leave')} className={styles.leavePanel}>
   <Panel>
    <div className="panel-header">
     <div><h2>Leave approval rules</h2><p>Set the waiting period for each leave type. Use 0 days to approve on submission.</p></div>
    </div>
    {leaveTypes.length?<div className={styles.rules}>
     {leaveTypes.map(type=><form className={styles.rule}
      key={type.id+':'+type.auto_approve+':'+type.approval_wait_hours}
      onSubmit={event=>saveRule(event,type)}
     >
      <div><h3>{type.name}</h3><p>{approvalRuleDescription(type)}</p></div>
      <label className={styles.toggle}>
       <input name="enabled" type="checkbox" role="switch" aria-label={'Automatic approval for '+type.name} defaultChecked={type.auto_approve}/>
       <span>Auto-approve</span>
      </label>
      <label className={styles.wait}>
       <span>Wait (days)</span>
       <input name="waitingDays" type="number" min="0" max="365" step="any" required
        aria-label={'Waiting days for '+type.name}
        defaultValue={Number((type.approval_wait_hours/24).toFixed(4))}
       />
      </label>
      <button className="secondary" disabled={busy} aria-label={'Save approval rule for '+type.name}>Save rule</button>
     </form>)}
    </div>:<p className="padded">Add a leave type to configure its approval rule.</p>}
   </Panel>

   <Panel>
    <div className="panel-header">
     <div>
      <h2>Leave types &amp; annual allowances</h2>
      <p>Each active leave type has one annual allowance for everyone.</p>
     </div>
     <button type="button" className="primary" onClick={()=>editLeave(null)}>Add leave type</button>
    </div>
    {leaveTypes.length?<div className="table-scroll">
     <table className="portal-data-table">
      <thead><tr><th>Leave type</th><th>Annual days</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>{leaveTypes.map(type=><tr key={type.id}>
       <td><strong>{type.name}</strong></td>
       <td>{type.requires_balance?Number(type.default_days):'No fixed allowance'}</td>
       <td><Badge>{type.active?'Active':'Inactive'}</Badge></td>
       <td><div className={styles.rowActions}>
        <button type="button" className="text-button" aria-label={'Edit '+type.name} onClick={()=>editLeave(type)}>Edit</button>
        <button type="button" className={styles.remove} aria-label={'Remove '+type.name}
         onClick={()=>{setError('');setMessage('');setRemoving(type)}}>Remove</button>
       </div></td>
      </tr>)}</tbody>
     </table>
    </div>:<p className="padded">No leave types have been created.</p>}
   </Panel>

   <Panel>
    <div className="panel-header">
     <div><h2>Company holidays</h2><p>Holidays are excluded from leave and workday calculations.</p></div>
     <button type="button" className="primary" onClick={()=>{setError('');setMessage('');setHolidayOpen(true)}}>Add holiday</button>
    </div>
    {data.holidays.length?<div className="table-scroll">
     <table className="portal-data-table">
      <thead><tr><th>Date</th><th>Holiday</th></tr></thead>
      <tbody>{data.holidays.map(holiday=><tr key={holiday.day}><td>{dateLabel(holiday.day)}</td><td>{holiday.name}</td></tr>)}</tbody>
     </table>
    </div>:<p className="padded">No company holidays have been added.</p>}
   </Panel>
  </section>

  <section {...panelProps('automation')}>
   <Panel className="padded">
    <h2>Approval automation</h2>
    <p>The background worker checks every enabled leave rule once a minute. You can also run those checks now.</p>
    <button type="button" className="secondary" disabled={busy} onClick={checkApprovals}>Check due approvals now</button>
   </Panel>
  </section>

  <section {...panelProps('email-templates')}>
   {active==='email-templates'&&<EmailTemplates/>}
  </section>

  {removing&&<Modal title={'Remove '+removing.name} close={()=>{if(!busy)setRemoving(null)}}>
   <p>This leave type will be unavailable for new requests. Existing requests and balances stay in the leave history.</p>
   {error&&<p className="form-error" role="alert">{error}</p>}
   <div className="actions">
    <button type="button" className="secondary" disabled={busy} onClick={()=>setRemoving(null)}>Cancel</button>
    <button type="button" className={styles.removeButton} disabled={busy} onClick={removeLeaveType}>
     {busy?'Removing…':'Remove leave type'}
    </button>
   </div>
  </Modal>}

  {holidayOpen&&<Modal title="Add company holiday" close={()=>{if(!busy)setHolidayOpen(false)}}>
   <form onSubmit={saveHoliday}>
    <DatePicker label="Date" showLabel timezone={p.timezone} name="day" required/>
    <Field label="Holiday name"><input name="name" minLength={2} maxLength={100} required/></Field>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <button className="primary" disabled={busy}>{busy?'Saving…':'Save holiday'}</button>
   </form>
  </Modal>}

  {leave!==undefined&&<Modal title={leave?'Edit leave type':'Add leave type'} close={()=>{if(!busy)setLeave(undefined)}}>
   <form onSubmit={leaveSave}>
    <Field label="Leave type name"><input name="name" defaultValue={leave?.name} required minLength={2} maxLength={100}/></Field>
    <Field label="Annual days">
     <input name="defaultDays" type="number" min="0" max="366" step="0.5"
      placeholder="No fixed allowance" defaultValue={leave?.requires_balance?Number(leave.default_days):''}/>
    </Field>
    <p className="hint">Leave blank for no fixed limit. Enter 0 for a zero-day allowance.</p>
    <label className={styles.toggle}>
     <input type="checkbox" name="active" role="switch" defaultChecked={leave?.active??true}/>Active
    </label>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="actions"><button className="primary" disabled={busy}>Save leave type</button></div>
   </form>
  </Modal>}
 </section>;
}
