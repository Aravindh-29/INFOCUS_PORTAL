import {endpoint,readBody,requireActor} from '@/server/http';
import {requireAdmin,AppError} from '@/domain/rules';
import {mailboxStatus,saveMailbox,queueTest,retryMail} from '@/server/mailbox';
export async function GET(){return endpoint(async()=>{requireAdmin(await requireActor());return mailboxStatus()})}
export async function POST(request:Request){return endpoint(async()=>{
 const actor=await requireActor();requireAdmin(actor);const body=await readBody(request);
 if(body.action==='save')return saveMailbox(actor,body.config);
 if(body.action==='test')return queueTest(actor);
 if(body.action==='retry')return retryMail(actor,body.id);
 throw new AppError('Unknown mailbox action.');
})}
