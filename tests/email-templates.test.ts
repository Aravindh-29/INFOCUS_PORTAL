import test from 'node:test';
import assert from 'node:assert/strict';
import {emailTemplateDefinitions,emailPreviewScenarios,renderEmail,validateEmailTemplate,sampleEmailContext,displayQuantity} from '../src/domain/email-templates.ts';

test('every notification template renders a complete meaningful preview',()=>{
 for(const definition of emailTemplateDefinitions){
  for(const scenario of emailPreviewScenarios(definition.key)){
   const rendered=renderEmail(definition.key,sampleEmailContext(definition.key,scenario.value),'https://portal.example.com');
   assert.ok(rendered.subject.length>5);assert.ok(rendered.text.length>100);
   assert.match(rendered.html,/INFOCUS/);
   if(definition.key.includes('_client_'))assert.doesNotMatch(rendered.html,/Open in INFOCUS|href=/);
   else assert.match(rendered.html,/Open in INFOCUS/);
   assert.match(rendered.text,definition.key==='wfh_client_update'?/^Hello,\n\n/:/^Hello (Sai|Priya Menon),\n\n/);
   assert.doesNotMatch(rendered.text,/\{\{|undefined|NaN|Sample recipient|Sample employee|The portal has recorded this update|—/);
   assert.doesNotMatch(rendered.subject,/\{\{|Other portal notifications/);
  }
 }
});
test('employee leave confirmation uses the requested subject and personal opening',()=>{
 const rendered=renderEmail('leave_received',sampleEmailContext('leave_received'),'https://portal.example.com');
 assert.equal(rendered.subject,'Leave request 16 Dec 2026 to 17 Dec 2026');
 assert.ok(rendered.text.startsWith('Hello Sai,\n\nYour leave request has been submitted and is waiting for approval.'));
 assert.match(rendered.text,/Leave type: Annual leave\nStart date: 16 Dec 2026\nEnd date: 17 Dec 2026\nDuration: 2 days\nStatus: Pending/);
});
test('review and decision subjects identify the request status, employee and dates',()=>{
 for(const kind of ['leave','wfh']){
  const action=renderEmail(kind+'_action',sampleEmailContext(kind+'_action'),'https://portal.example.com');
  assert.match(action.subject,/Pending - Sai - 16 Dec 2026 to 17 Dec 2026$/);
  assert.match(action.text,/for your review/);assert.match(action.text,/first (decision|approval or rejection).*final/);
  for(const scenario of ['approved','rejected','cancelled']){
   const rendered=renderEmail(kind+'_update',sampleEmailContext(kind+'_update',scenario),'https://portal.example.com');
   assert.match(rendered.subject,new RegExp(scenario[0].toUpperCase()+scenario.slice(1)+' - Sai - 16 Dec 2026 to 17 Dec 2026$'));
   assert.match(rendered.text,new RegExp('Your (leave|work from home) request has been '+scenario+'\\.'));
   assert.match(rendered.text,/No further approval action is required/);
   assert.match(rendered.text,/Decision time: 15 Dec 2026, 09:30 UTC/);
  }
 }
 const wfh=renderEmail('wfh_received',sampleEmailContext('wfh_received'),'https://portal.example.com');
 assert.equal(wfh.subject,'Work from home request 16 Dec 2026 to 17 Dec 2026');
});
test('days have no trailing decimal zeros and correct singular/plural labels',()=>{
 for(const [days,label] of [['1.00000000000000000000','1 day'],['0.50000000000000000000','0.5 days'],['1.5000','1.5 days'],[2,'2 days']] as const){
  const rendered=renderEmail('leave_received',{...sampleEmailContext('leave_received'),days},'https://portal.example.com');
  assert.match(rendered.text,new RegExp('Duration: '+label.replace('.','\\.')));
  assert.doesNotMatch(rendered.text,/\.0000/);
 }
 assert.equal(displayQuantity('8.5000'),'8.5');
 assert.equal(displayQuantity(null),'—');
});
test('all non-request defaults have a relevant professional message without request wording',()=>{
 const expected:Record<string,RegExp>={project_assignment:/project assignment has been added or updated/,project_removed:/project assignment has been removed/,project_updated:/project assigned to you have changed/,hierarchy_updated:/reporting hierarchy has been updated/,leave_allowance:/leave allowance or the company leave policy has been updated/,account_updated:/account or access permissions have been updated/,timesheet_reminder:/timesheet has incomplete working days/,notification:/new notification is available/,mailbox_test:/test email reached your mailbox/};
 for(const [key,pattern] of Object.entries(expected)){
  const rendered=renderEmail(key,{recipient_name:'Sai'},'https://portal.example.com');
  assert.match(rendered.text,pattern);
  assert.doesNotMatch(rendered.text,/work from home request|Duration:|Status: Pending|is pending/);
 }
});
test('timesheet reminders use structured counts and a readable oldest date',()=>{
 const render=(count:number)=>renderEmail('timesheet_reminder',{recipient_name:'Sai',incomplete_days:count,oldest_date:'2026-12-08'},'https://portal.example.com').text;
 assert.match(render(4),/4 incomplete working days in the last 30 days\. The oldest incomplete day is 8 Dec 2026\./);
 assert.match(render(1),/1 incomplete working day in the last 30 days/);
});
test('administrator overrides retain their text and supported placeholder values',()=>{
 const result=renderEmail('leave_received',{...sampleEmailContext('leave_received'),message:'Custom event information.'},'https://portal.example.com',{
  subject:'Custom notice for {{employee_name}}',body:'Dear {{recipient_name}},\n\nA custom opening. {{message}}\n\n{{details}}\n\nCustom closing.',
 });
 assert.equal(result.subject,'Custom notice for Sai');
 assert.ok(result.text.startsWith('Dear Sai,\n\nA custom opening. Custom event information.'));
 assert.match(result.text,/Custom closing\./);
 assert.doesNotMatch(result.text,/has been created/);
});
test('preview examples cover changes and cannot be mixed across notification types',()=>{
 assert.match(String(sampleEmailContext('project_assignment','dates_changed').message),/dates.*updated/);
 assert.match(String(sampleEmailContext('project_updated','deleted').message),/has been deleted/);
 assert.match(String(sampleEmailContext('account_updated','roles_changed').message),/Current roles: Employee, Manager/);
 assert.match(String(sampleEmailContext('leave_update','automatic').message),/automatic approval policy/);
 assert.match(String(sampleEmailContext('leave_action','reassigned').message),/now waiting for your review/);
 assert.throws(()=>sampleEmailContext('leave_received','approved'),/valid preview example/);
});
test('email escapes all administrator text and employee values rather than executing HTML',()=>{
 const definition=emailTemplateDefinitions[0];
 const result=renderEmail(definition.key,{...sampleEmailContext(definition.key),employee_name:'<img src=x onerror=alert(1)>',message:'<script>alert(1)</script>'},'https://portal.example.com',{
  subject:'{{employee_name}}',body:'Hello {{recipient_name}},\n<script>alert(2)</script>\n{{message}}\n{{details}}',
 });
 assert.doesNotMatch(result.html,/<script>|<img /);
 assert.match(result.html,/&lt;script&gt;/);
 assert.match(result.html,/&lt;img/);
});
test('template validation refuses unknown placeholders, omitted request details and multiline subjects',()=>{
 const defaultBody=emailTemplateDefinitions[0].body;
 assert.throws(()=>validateEmailTemplate('leave_received',{subject:'{{secret}}',body:defaultBody}),/Unsupported/);
 assert.throws(()=>validateEmailTemplate('leave_received',{subject:'Hello',body:'This message hides all request details.'}),/Keep/);
 assert.throws(()=>validateEmailTemplate('leave_received',{subject:'Hello\nBcc: victim@example.com',body:defaultBody}),/one line/);
 assert.throws(()=>validateEmailTemplate('bad_key',{subject:'Hello',body:defaultBody}),/Unknown/);
});
test('email links remain on the configured portal and preserve intended navigation',()=>{
 const safe=renderEmail('wfh_action',{...sampleEmailContext('wfh_action'),action_path:'/?section=Approvals&view=WFH+approvals'},'https://portal.example.com');
 assert.match(safe.html,/href="https:\/\/portal\.example\.com\/\?section=Approvals&amp;view=WFH\+approvals"/);
 for(const path of ['//evil.example','https://evil.example','/\\evil.example']){
  const result=renderEmail('wfh_action',{...sampleEmailContext('wfh_action'),action_path:path},'https://portal.example.com');
  assert.doesNotMatch(result.html,/evil\.example/);
 }
 assert.throws(()=>renderEmail('notification',{},'javascript:alert(1)'),/Invalid/);
});
test('request details do not include private reason or decision comments',()=>{
 const rendered=renderEmail('leave_update',{...sampleEmailContext('leave_update'),status:'Declined',reason:'secret medical reason',decision_comment:'private review note',decision_by:'Manager'},'https://portal.example.com');
 assert.match(rendered.text,/Status: Rejected/);assert.match(rendered.text,/Decision by: Manager/);
 assert.doesNotMatch(rendered.text,/secret medical|private review/);
});

test('client lifecycle emails are informative, concise and never expose internal request details',()=>{
 const key='wfh_client_update';
 for(const scenario of ['submitted','approved','rejected','cancelled'] as const){
  const context={...sampleEmailContext(key,scenario),leave_type:'Confidential medical leave',reason:'Private medical reason',decision_comment:'Private review note',decision_by:'Private reviewer',decision_at:'2026-12-15T09:30:00Z',message:'Private internal event text',action_text:'Please sign in and approve this request.',action_path:'/?section=Approvals',days:'2.000000000000'};
  const result=renderEmail(key,context,'https://portal.example.com');
  assert.match(result.text,/^Hello,\n\n/);
  assert.match(result.html,/>Hello,<\/p>/);
  assert.match(result.text,/Employee: Sai\nStart date: 16 Dec 2026\nEnd date: 17 Dec 2026\nDuration: 2 days/);
  assert.match(result.text,/Sent by the INFOCUS employee portal\./);
  for(const format of [result.text,result.html])assert.doesNotMatch(format,/no action is required|no approval or reply/i);
  assert.doesNotMatch(result.text,/Private|Confidential|Leave type|Decision by|Decision time|sign in|Open in INFOCUS|https:\/\/portal|\.000/);
  assert.doesNotMatch(result.html,/href=|Approve<|Reject</);
  if(scenario==='submitted'){
   assert.match(result.text,/Sai has requested to work from home\. The request is currently under review\./);
   assert.match(result.text,/We’ll share an update with you once the review is complete\./);
  }else{
   const outcome={approved:'has been approved for the dates below',rejected:'was not approved for the dates below',cancelled:'for the dates below has been cancelled'}[scenario];
   assert.ok(outcome && result.text.includes(outcome));
   assert.doesNotMatch(result.text,/under review|once the review is complete/);
  }
 }
});

test('client template overrides keep mandatory information and cannot use internal-only tokens',()=>{
 const key='wfh_client_update';
 const body='Hello {{recipient_name}},\n\nCustom notice. {{message}}\n\n{{details}}\n\nThank you.';
 for(const token of ['action_url','decision_by','decision_at','leave_type','reason','decision_comment']){
  assert.throws(()=>validateEmailTemplate(key,{subject:'Client update',body:body+' {{'+token+'}}'}),/Unsupported placeholder/);
 }
 assert.throws(()=>validateEmailTemplate(key,{subject:'Client update',body:'This message hides the request details.'}),/Keep/);
 const result=renderEmail(key,{...sampleEmailContext(key),recipient_name:'Client'},'https://portal.example.com',{subject:'Update for {{employee_name}}',body});
 assert.equal(result.subject,'Update for Sai');
 assert.match(result.text,/^Hello,\n\nCustom notice\./);
 assert.match(result.text,/Sent by the INFOCUS employee portal\./);
 assert.doesNotMatch(result.html,/href=/);
});

test('saved client email wording drops the old instructions and retains custom content',()=>{
 const body='Hello Client,\n\nScheduling update. No action is required from you. We appreciate your time.\n\n{{details}}\n\nNo approval or reply is required.\n\nKind regards,\nStaffing team';
 const result=renderEmail('wfh_client_update',{employee_name:'Sai',status:'Approved'},'https://portal.example.com',{subject:'Scheduling update',body});
 for(const format of [result.text,result.html]){
  assert.match(format,/Scheduling update\. We appreciate your time\./);
  assert.match(format,/Kind regards,/);
  assert.doesNotMatch(format,/Hello Client|No action is required|No approval or reply/i);
 }
});
