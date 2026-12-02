import {endpoint,requireActor,readBody} from '@/server/http';
import {requestLeave,reviewLeave,cancelLeave} from '@/server/leaves';
import {AppError} from '@/domain/rules';
export const runtime='nodejs';
export async function POST(request:Request){return endpoint(async()=>requestLeave(await requireActor(),await readBody(request)));}
export async function PATCH(request:Request){return endpoint(async()=>{const actor=await requireActor(),body=await readBody(request);if(body.action==='review')return reviewLeave(actor,body);if(body.action==='cancel')return cancelLeave(actor,body.id);throw new AppError('Unknown action.');});}
