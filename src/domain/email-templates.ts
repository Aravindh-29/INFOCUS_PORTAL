export type EmailTemplateKey = typeof emailTemplateDefinitions[number]['key'];
export type EmailContext = Record<string, unknown>;
export type EmailTemplate = {subject:string;body:string};
const commonTokens=['recipient_name','employee_name','subject','message','action_text','action_url'] as const;
const requestTokens=[...commonTokens,'request_id','leave_type','start_date','end_date','days','duration','status','decision_by','decision_at','details'] as const;
const clientTokens=['recipient_name','employee_name','message','action_text','start_date','end_date','days','duration','status','details'] as const;
const clientNotice='Sent by the INFOCUS employee portal.';
const isClientTemplate=(key:string)=>key==='wfh_client_update';
const requestBody='Hello {{recipient_name}},\n\n{{message}}\n\n{{details}}\n\n{{action_text}}\n\nThank you,\nINFOCUS Consulting Services';
// Keep older saved client templates readable when they contain the former greeting or boilerplate.
function additionalManagerBody(body:string){
 return body
  .replace(/^Hello[ \t]+(?:Client|\{\{[ \t]*recipient_name[ \t]*\}\}),/i,'Hello,')
  .replace(/(?:^|(?<=[.!?]))[ \t]*(?:No action (?:is )?required from you|No approval or reply is required)(?:[.!](?=\s|$)|(?=[ \t]*$))/gim,'')
  .trim();
}
const updateBody='Hello {{recipient_name}},\n\n{{message}}\n\n{{action_text}}\n\nThank you,\nINFOCUS Consulting Services';
export const emailTemplateDefinitions=[
 {key:'leave_received',name:'Leave request received',description:'Confirmation sent to the employee after submitting a pending leave request.',subject:'Leave request {{start_date}} to {{end_date}}',body:requestBody.replace('{{message}}','Your leave request has been submitted and is waiting for approval.'),tokens:requestTokens},
 {key:'leave_action',name:'Leave approval requested',description:'Sent to the assigned Manager and HR reviewers. The first decision closes the review.',subject:'Leave request {{status}} - {{employee_name}} - {{start_date}} to {{end_date}}',body:requestBody,tokens:requestTokens},
 {key:'leave_update',name:'Leave decision and hierarchy update',description:'Approval, rejection, cancellation and reviewer changes sent to the employee and reporting hierarchy.',subject:'Leave request {{status}} - {{employee_name}} - {{start_date}} to {{end_date}}',body:requestBody,tokens:requestTokens},
 {key:'wfh_received',name:'Work from home request received',description:'Confirmation sent to the employee after submitting a pending work from home request.',subject:'Work from home request {{start_date}} to {{end_date}}',body:requestBody.replace('{{message}}','Your work from home request has been created and is waiting for approval.'),tokens:requestTokens},
 {key:'wfh_action',name:'Work from home approval requested',description:'Sent to the assigned Manager and HR Manager. The first decision is final.',subject:'Work from home request {{status}} - {{employee_name}} - {{start_date}} to {{end_date}}',body:requestBody,tokens:requestTokens},
 {key:'wfh_update',name:'Work from home decision',description:'Decision, cancellation or reviewer changes sent to the employee and assigned reviewers.',subject:'Work from home request {{status}} - {{employee_name}} - {{start_date}} to {{end_date}}',body:requestBody,tokens:requestTokens},
 {key:'wfh_client_update',name:'Additional manager — work from home update',description:'Information only. Sent to the additional managers when a work from home request is submitted, decided or cancelled.',subject:'Work from home request {{status}} - {{employee_name}} - {{start_date}} to {{end_date}}',body:additionalManagerBody(requestBody),tokens:clientTokens},
 {key:'project_assignment',name:'Project assignment',description:'Project assignment added or dates changed.',subject:'{{subject}}',body:updateBody,tokens:commonTokens},
 {key:'project_removed',name:'Project assignment removed',description:'An employee is removed from a project.',subject:'{{subject}}',body:updateBody,tokens:commonTokens},
 {key:'project_updated',name:'Project details changed',description:'An assigned project is renamed, activated, deactivated or deleted.',subject:'{{subject}}',body:updateBody,tokens:commonTokens},
 {key:'hierarchy_updated',name:'Reporting hierarchy changed',description:'An employee’s reporting relationships change.',subject:'{{subject}}',body:updateBody,tokens:commonTokens},
 {key:'leave_allowance',name:'Leave allowance or policy changed',description:'An individual entitlement or company leave policy changes.',subject:'{{subject}}',body:updateBody,tokens:commonTokens},
 {key:'account_updated',name:'Account and access changed',description:'An account is activated or its access roles change.',subject:'{{subject}}',body:updateBody,tokens:commonTokens},
 {key:'timesheet_reminder',name:'Incomplete timesheet reminder',description:'A daily reminder when incomplete working days exceed the configured threshold.',subject:'Please complete your timesheet',body:updateBody,tokens:[...commonTokens,'incomplete_days','oldest_date']},
 {key:'notification',name:'Other portal notifications',description:'Other existing in-app notifications mirrored to email.',subject:'{{subject}}',body:updateBody,tokens:commonTokens},
 {key:'mailbox_test',name:'Mailbox connection test',description:'A test explicitly requested by a signed-in administrator.',subject:'Mailbox connection test',body:updateBody,tokens:commonTokens},
] as const;

export function templateDefinition(key:string){
 const definition=emailTemplateDefinitions.find(t=>t.key===key);
 if(!definition)throw new Error('Unknown email template.');
 return definition;
}
export function validateEmailTemplate(key:string,template:EmailTemplate){
 const definition=templateDefinition(key);
 if(!template.subject.trim()||template.subject.length>180||/[\r\n]/.test(template.subject))throw new Error('Enter a subject of 1–180 characters on one line.');
 if(template.body.trim().length<20||template.body.length>12000)throw new Error('Enter a message between 20 and 12,000 characters.');
 const allowed=new Set<string>(definition.tokens);
 for(const content of [template.subject,template.body]){
  for(const token of content.matchAll(/\{\{\s*([^{}]*?)\s*\}\}/g))if(!allowed.has(token[1]))throw new Error('Unsupported placeholder: '+token[1]);
  if(/[{}]/.test(content.replace(/\{\{\s*[a-z_]+\s*\}\}/g,'')))throw new Error('Use placeholders in the form {{employee_name}}.');
 }
 if((definition.tokens as readonly string[]).includes('details')&&!template.body.includes('{{details}}'))throw new Error('Keep {{details}} in request emails so dates, duration and status are always included.');
}
const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function displayQuantity(value:unknown){if(value===null||value===undefined||value==='')return '—';const n=Number(value);return Number.isFinite(n)?String(Number(n.toFixed(2))):'—';}
function displayDate(value:unknown){
 const text=String(value??'');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(text))return text||'—';
 const date=new Date(text+'T00:00:00Z');
 return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(date):'—';
}
function displayDecisionTime(value:unknown){
 const text=String(value??'');
 if(!/^\d{4}-\d{2}-\d{2}T/.test(text))return text||'Not yet decided';
 const date=new Date(text);
 return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'UTC'}).format(date)+' UTC':'Not yet decided';
}
function defaultMessage(key:string,values:Record<string,string>){
 const request=key.startsWith('leave_')?'leave':'work from home';
 if(isClientTemplate(key)){
  const requestForEmployee=values.employee_name+'’s request to work from home';
  if(values.status==='Pending')return 'We wanted to let you know that '+values.employee_name+' has requested to work from home. The request is currently under review.';
  if(values.status==='Approved')return 'We’re writing to confirm that '+requestForEmployee+' has been approved for the dates below.';
  if(values.status==='Rejected')return 'We wanted to let you know that '+requestForEmployee+' was not approved for the dates below.';
  if(values.status==='Cancelled')return 'We’re writing to let you know that '+requestForEmployee+' for the dates below has been cancelled.';
  return 'We’re sharing an update about '+requestForEmployee+' for the dates below.';
 }
 if(key.endsWith('_received'))return 'Your '+request+' request has been '+(key==='leave_received'?'submitted':'created')+' and is waiting for approval.';
 if(key.endsWith('_action'))return values.employee_name+' has submitted a '+request+' request for your review.';
 if(key==='leave_update'||key==='wfh_update')return values.employee_name+"'s "+request+' request '+(values.status==='Pending'?'is waiting for approval.':'has been '+values.status.toLowerCase()+'.');
 if(key==='timesheet_reminder'&&values.incomplete_days!=='—')return 'Your timesheet has '+values.incomplete_days+' incomplete working '+(Number(values.incomplete_days)===1?'day':'days')+' in the last 30 days.'+(values.oldest_date==='—'?'':' The oldest incomplete day is '+values.oldest_date+'.');
 return ({project_assignment:'Your project assignment has been added or updated. Please review the assignment details in your Personal Staffing Page.',project_removed:'Your project assignment has been removed. Please review your current assignments in your Personal Staffing Page.',project_updated:'The details of a project assigned to you have changed. Please review the current project details in your Personal Staffing Page.',hierarchy_updated:'Your reporting hierarchy has been updated. Please review your assigned Manager and HR contacts in your Personal Staffing Page.',leave_allowance:'Your leave allowance or the company leave policy has been updated. Please review the current details in Leave management.',account_updated:'Your INFOCUS account or access permissions have been updated. Please sign in to review your current access.',timesheet_reminder:'Your timesheet has incomplete working days. Please review and complete the outstanding entries.',notification:'A new notification is available for you in INFOCUS. Please sign in to view the details.',mailbox_test:'This test email was requested from the INFOCUS administration page. Receiving this message confirms that the test email reached your mailbox.'} as Record<string,string>)[key]??'A new notification is available for you in INFOCUS.';
}
function defaultAction(key:string,status:string){
 if(isClientTemplate(key))return status==='Pending'?'We’ll share an update with you once the review is complete.':'We hope this update helps with your planning.';
 if(key.endsWith('_received'))return 'You will receive an email when a decision is recorded. You can view the current status in INFOCUS.';
 if(key==='leave_action')return 'Please sign in to review this request. Either the Manager or HR Manager can approve, reject or cancel it while it is pending. The first decision is final.';
 if(key==='wfh_action')return 'Please sign in to approve or reject this request. The first approval or rejection from an assigned reviewer is final. A cancelled request no longer requires review.';
 if(key==='leave_update'||key==='wfh_update')return status==='Pending'?'Please sign in to view the current reviewers and request status.':'No further approval action is required. Please sign in to view the current request status.';
 return ({project_assignment:'Please sign in and open your Personal Staffing Page to review the assignment.',project_removed:'Please sign in and open your Personal Staffing Page to view your current assignments.',project_updated:'Please sign in and open your Personal Staffing Page to review the project.',hierarchy_updated:'Please sign in and open your Personal Staffing Page to view your reporting hierarchy.',leave_allowance:'Please sign in and open Leave management to review your allowance and leave policy.',account_updated:'Please sign in to INFOCUS. Contact your administrator if you need help with your access.',timesheet_reminder:'Please sign in and open myTime > Fill timesheet to complete your hours.',mailbox_test:'No action is required. You can review the mailbox connection in Administration > Azure integration.'} as Record<string,string>)[key]??'Please sign in to INFOCUS to view this notification.';
}
export function renderEmail(key:string,context:EmailContext,baseUrl:string,override?:EmailTemplate){
 const definition=templateDefinition(key),template=override??definition;
 const external=isClientTemplate(key);
 validateEmailTemplate(key,template);
 const link=new URL(baseUrl);
 if(!['https:','http:'].includes(link.protocol)||link.username||link.password)throw new Error('Invalid portal email URL.');
 const path=typeof context.action_path==='string'?context.action_path:'/';
 const destination=path.startsWith('/')&&!path.startsWith('//')&&!path.includes('\\')?new URL(path,link.origin):new URL('/',link.origin);
 if(destination.origin!==link.origin)throw new Error('Email links must stay on the portal.');
 const values:Record<string,string>={};
 for(const [name,value] of Object.entries(context))if(typeof value==='string'||typeof value==='number')values[name]=String(value);
 values.recipient_name=external?'colleague':values.recipient_name||'colleague';
 values.employee_name=values.employee_name||values.recipient_name;
 values.subject=values.subject||({project_assignment:'Project assignment updated',project_removed:'Project assignment removed',project_updated:'Project details updated',hierarchy_updated:'Reporting hierarchy updated',leave_allowance:'Leave allowance or policy updated',account_updated:'INFOCUS account updated',notification:'New INFOCUS notification'} as Record<string,string>)[key]||definition.name;
 values.action_url=destination.href;
 values.status=values.status==='Declined'?'Rejected':values.status||'Pending';
 values.action_text=external?defaultAction(key,values.status):values.action_text||defaultAction(key,values.status);
 values.days=displayQuantity(context.days??context.requested_days);
 values.duration=values.days+(Number(values.days)===1?' day':' days');
 values.start_date=displayDate(context.start_date);
 values.end_date=displayDate(context.end_date);
 values.decision_by=values.decision_by||'Not yet decided';
 values.decision_at=displayDecisionTime(context.decision_at);
 values.incomplete_days=displayQuantity(context.incomplete_days);
 values.oldest_date=displayDate(context.oldest_date);
 // External copies use a fixed safe event summary, even if an internal context is passed accidentally.
 values.message=(external?defaultMessage(key,values):values.message||defaultMessage(key,values)).replace(/\b(\d+\.\d+)(?=\s*(?:days?|hours?|%)(?:\s|$|[·.,]))/g,value=>displayQuantity(value));
 values.details=[['Employee',values.employee_name],...(!external&&key.startsWith('leave_')?[['Leave type',values.leave_type||'Leave']]:[]),['Start date',values.start_date],['End date',values.end_date],['Duration',values.duration],['Status',values.status],...(!external&&context.decision_by?[['Decision by',values.decision_by]]:[]),...(!external&&context.decision_at?[['Decision time',values.decision_at]]:[])].map(([label,value])=>label+': '+value).join('\n');
 const fill=(text:string)=>text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g,(_,name:string)=>values[name]??'—');
 const subject=fill(template.subject).replace(/[\r\n]+/g,' ').slice(0,250);
 const body=fill(external && override ? additionalManagerBody(template.body) : template.body);
 const content=body.split(/\n\s*\n/).map(paragraph=>'<p style="margin:0 0 18px;line-height:1.65">'+escape(paragraph).replace(/\n/g,'<br>')+'</p>').join('');
 const footer=external?clientNotice:'This is an automated portal notification. Sign in to view the latest status. Do not reply to this email.';
 const button=external?'':'<a href="'+escape(destination.href)+'" style="display:inline-block;padding:13px 20px;background:#6231bd;color:white;text-decoration:none;border-radius:6px">Open in INFOCUS</a>';
 const html='<!doctype html><html><body style="margin:0;padding:24px;background:#f5f3fa;color:#262033;font-family:Arial,sans-serif"><table role="presentation" style="width:100%;max-width:640px;margin:auto;border-collapse:collapse;background:white"><tr><td style="padding:24px 28px;border-bottom:3px solid #6d37ce;color:#5322a6;font-weight:bold;font-size:22px">INFOCUS <span style="font-size:13px;font-weight:normal">Consulting Services</span></td></tr><tr><td style="padding:28px"><h1 style="font-size:21px;margin:0 0 24px">'+escape(subject)+'</h1>'+content+button+'<p style="margin-top:22px;font-size:12px;color:#716a80">'+escape(footer)+'</p></td></tr></table></body></html>';
 return {subject,text:body+'\n\n'+(external?clientNotice:'Open in INFOCUS: '+destination.href),html};
}
const previewScenarios:Record<string,readonly (readonly [string,string])[]>={
 wfh_client_update:[['submitted','Submitted'],['approved','Approved'],['rejected','Rejected'],['cancelled','Cancelled']],
 leave_action:[['submitted','Submitted'],['reassigned','Reviewers changed']],
 leave_update:[['approved','Approved'],['rejected','Rejected'],['cancelled','Cancelled'],['automatic','Automatically approved'],['reassigned','Reviewers changed']],
 wfh_action:[['submitted','Submitted'],['reassigned','Reviewers changed']],
 wfh_update:[['approved','Approved'],['rejected','Rejected'],['cancelled','Cancelled'],['reassigned','Reviewers changed']],
 project_assignment:[['assigned','Assignment added'],['dates_changed','Assignment dates changed']],
 project_updated:[['renamed','Project renamed'],['activated','Project activated'],['deactivated','Project deactivated'],['deleted','Project deleted']],
 leave_allowance:[['entitlement','Individual allowance changed'],['policy','Company policy changed']],
 account_updated:[['activated','Account activated'],['roles_changed','Access roles changed']],
};
export function emailPreviewScenarios(key:string){
 templateDefinition(key);
 return (previewScenarios[key]??[['default','Example']]).map(([value,label])=>({value,label}));
}
export function sampleEmailContext(key:string,scenario?:string):EmailContext{
 const scenarios=emailPreviewScenarios(key),selected=scenario??scenarios[0].value;
 if(!scenarios.some(s=>s.value===selected))throw new Error('Choose a valid preview example for this email.');
 const context:EmailContext={recipient_name:'Sai',employee_name:'Sai'};
 if(key.startsWith('leave_')||key.startsWith('wfh_')){
  const request=key.startsWith('leave_')?'leave':'work from home',action=key.endsWith('_action');
  Object.assign(context,{recipient_name:action?'Priya Menon':'Sai',leave_type:'Annual leave',start_date:'2026-12-16',end_date:'2026-12-17',days:2,status:'Pending',request_id:'PREVIEW',action_path:action?(key.startsWith('leave_')?'/?section=Approvals&view=Leave+approvals':'/?section=Approvals&view=WFH+approvals'):(key.startsWith('leave_')?'/?section=Leave+management&view=My+requests':'/?section=myTime&view=Work+from+home')});
  if(['approved','rejected','cancelled','automatic'].includes(selected)){
   const status=selected==='rejected'?'Rejected':selected==='cancelled'?'Cancelled':'Approved';
   Object.assign(context,{status,decision_by:selected==='automatic'?'Automatic approval policy':selected==='cancelled'?'Sai':selected==='rejected'?'Ananya Rao':'Priya Menon',decision_at:'2026-12-15T09:30:00.000Z',message:'Your '+request+' request has been '+status.toLowerCase()+(selected==='automatic'?' under the automatic approval policy.':'.')});
  }else if(selected==='reassigned')Object.assign(context,{message:action?'The reviewers for Sai\'s '+request+' request have changed. This request is now waiting for your review.':'The reviewers for your '+request+' request have changed. Your request is still waiting for approval.'});
  return context;
 }
 const staffing='/?section=PSP&view=Personal+Staffing+Page';
 const examples:Record<string,EmailContext>={
  project_assignment:{subject:selected==='dates_changed'?'Project assignment dates updated':'New project assignment',message:(selected==='dates_changed'?'The dates for your Orion Workspace project assignment have been updated.':'You have been assigned to the Orion Workspace project.')+'\n\nProject: Orion Workspace (ORION)\nStart date: 16 Dec 2026\nEnd date: 31 Mar 2027',action_path:staffing},
  project_removed:{subject:'Project assignment removed',message:'Your assignment to the Orion Workspace project has been removed. Please review your current assignments.\n\nProject: Orion Workspace (ORION)',action_path:staffing},
  project_updated:{subject:'Project '+selected,message:({renamed:'The Orion project has been renamed to Orion Workspace. Your project assignment remains active.',activated:'The Orion Workspace project is now active. Please review your assignment before recording project hours.',deactivated:'The Orion Workspace project is now inactive. Please review your current assignments before recording project hours.',deleted:'The Orion Workspace project has been deleted. Its assignments have been removed from your Personal Staffing Page.'} as Record<string,string>)[selected],action_path:staffing},
  hierarchy_updated:{subject:'Reporting hierarchy updated',message:'Your reporting hierarchy has been updated.\n\nManager: Priya Menon\nHR partner: Ananya Rao\n\nYour assigned Manager and HR partner can review your leave requests. The first decision is final.',action_path:staffing},
  leave_allowance:{subject:selected==='policy'?'Company leave policy updated':'Leave allowance updated',message:selected==='policy'?'The company annual leave policy has been updated.\n\nLeave type: Annual leave\nAnnual allowance: 20 days\nStatus: Active':'Your annual leave allowance has been updated.\n\nLeave type: Annual leave\nAnnual allowance: 18.5 days',action_path:'/?section=Leave+management&view=Overview'},
  account_updated:{subject:selected==='activated'?'Your INFOCUS account is active':'Your INFOCUS access has been updated',message:selected==='activated'?'Your INFOCUS account is now active. You can sign in to view your profile, record your timesheet and submit requests.':'Your INFOCUS access roles have been updated.\n\nCurrent roles: Employee, Manager',action_path:'/'},
  timesheet_reminder:{incomplete_days:4,oldest_date:'2026-12-08',action_path:'/?section=myTime&view=Fill+timesheet'},
  notification:{subject:'Your profile has been updated',message:'Your employee profile has been updated in INFOCUS. Please review your details and contact your administrator if a correction is needed.',action_text:'Please sign in and open your Personal Staffing Page to review your profile.',action_path:staffing},
  mailbox_test:{action_path:'/?section=Administration&view=Azure+integration'},
 };
 return {...context,...examples[key]};
}
