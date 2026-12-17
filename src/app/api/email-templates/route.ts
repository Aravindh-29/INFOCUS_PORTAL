import {endpoint,readBody,requireActor} from '@/server/http';
import {AppError} from '@/domain/rules';
import {emailTemplates,saveEmailTemplate,resetEmailTemplate,previewEmailTemplate} from '@/server/email-templates';
export async function GET(){return endpoint(async()=>emailTemplates(await requireActor()))}
export async function POST(request:Request){return endpoint(async()=>{
 const actor=await requireActor(),body=await readBody(request);
 if(body.action==='save')return saveEmailTemplate(actor,body);
 if(body.action==='reset')return resetEmailTemplate(actor,body);
 if(body.action==='preview')return previewEmailTemplate(actor,body);
 throw new AppError('Unknown template action.');
})}
