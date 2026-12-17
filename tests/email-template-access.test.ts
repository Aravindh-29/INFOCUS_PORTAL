import test from 'node:test';
import assert from 'node:assert/strict';
import type {Actor} from '../src/domain/rules.ts';
import {emailTemplates,saveEmailTemplate,resetEmailTemplate,previewEmailTemplate} from '../src/server/email-templates.ts';
import {templateDefinition} from '../src/domain/email-templates.ts';
const employee:Actor={id:'00000000-0000-0000-0000-000000000001',display_name:'Test',email:'test@example.com',department:'',job_title:'',location:'',roles:['Employee']};
test('employees cannot read, save, reset or preview administrator email templates',async()=>{
 await assert.rejects(emailTemplates(employee),/Administrator access/);
 await assert.rejects(saveEmailTemplate(employee,{}),/Administrator access/);
 await assert.rejects(resetEmailTemplate(employee,{}),/Administrator access/);
 assert.throws(()=>previewEmailTemplate(employee,{}),/Administrator access/);
});
test('HR access alone cannot manage email templates',async()=>{
 await assert.rejects(emailTemplates({...employee,roles:['HR']}),/Administrator access/);
});
test('administrator previews use the requested decision example without sending mail',()=>{
 const definition=templateDefinition('leave_update');const admin:Actor={...employee,roles:['Admin']};
 const preview=previewEmailTemplate(admin,{key:definition.key,subject:definition.subject,body:definition.body,scenario:'rejected'});
 assert.match(preview.subject,/Rejected - Sai/);
 assert.match(preview.text,/Your leave request has been rejected\./);
 assert.throws(()=>previewEmailTemplate(admin,{key:definition.key,subject:definition.subject,body:definition.body,scenario:'roles_changed'}),/valid preview example/);
});
