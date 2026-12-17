import {z} from 'zod';
import {pool,transaction,audit} from './db.ts';
import {AppError,requireAdmin,type Actor} from '../domain/rules.ts';
import {emailTemplateDefinitions,templateDefinition,validateEmailTemplate,renderEmail,sampleEmailContext} from '../domain/email-templates.ts';
const input=z.object({key:z.string().max(60),subject:z.string().max(180),body:z.string().max(12000),version:z.number().int().min(0)});
export async function emailTemplates(actor:Actor){
 requireAdmin(actor);
 const saved=await pool.query('SELECT template_key,subject,body,version,updated_at FROM email_templates');
 return {templates:emailTemplateDefinitions.map(d=>{const row=saved.rows.find(r=>r.template_key===d.key);return {...d,defaultSubject:d.subject,defaultBody:d.body,subject:row?.subject??d.subject,body:row?.body??d.body,version:row?.version??0,updated_at:row?.updated_at??null}})};
}
export async function saveEmailTemplate(actor:Actor,value:unknown){
 requireAdmin(actor);const b=input.parse(value);
 try{validateEmailTemplate(b.key,b)}catch(e){throw new AppError(e instanceof Error?e.message:'Invalid email template.')}
 return transaction(async c=>{
  await c.query('SELECT pg_advisory_xact_lock(hashtext(current_schema()||$1))',[':email-template:'+b.key]);
  const row=(await c.query('SELECT version FROM email_templates WHERE template_key=$1 FOR UPDATE',[b.key])).rows[0];
  if((row?.version??0)!==b.version)throw new AppError('This template changed in another window. Reload it before saving.',409);
  await c.query(`INSERT INTO email_templates(template_key,subject,body,version,updated_by) VALUES($1,$2,$3,1,$4)
   ON CONFLICT(template_key) DO UPDATE SET subject=EXCLUDED.subject,body=EXCLUDED.body,version=email_templates.version+1,updated_by=EXCLUDED.updated_by,updated_at=now()`,[b.key,b.subject.trim(),b.body.trim(),actor.id]);
  await audit(c,actor.id,'EmailTemplateUpdated','configuration',b.key,{version:(row?.version??0)+1});
  return {ok:true};
 });
}
export async function resetEmailTemplate(actor:Actor,value:unknown){
 requireAdmin(actor);const b=z.object({key:z.string(),version:z.number().int().min(0)}).parse(value);
 let definition;try{definition=templateDefinition(b.key)}catch{throw new AppError('Unknown email template.')}
 return saveEmailTemplate(actor,{...b,subject:definition.subject,body:definition.body});
}
export function previewEmailTemplate(actor:Actor,value:unknown){
 requireAdmin(actor);const b=input.omit({version:true}).extend({scenario:z.string().max(30).optional()}).parse(value);
 try{return renderEmail(b.key,sampleEmailContext(b.key,b.scenario),process.env.APP_URL||'http://localhost:3200',b)}catch(e){throw new AppError(e instanceof Error?e.message:'Invalid template.')}
}
