import {endpoint,requireActor,readBody} from '@/server/http';
import {requestWfh,decideWfh,cancelWfh,wfhList} from '@/server/wfh';
import {AppError} from '@/domain/rules';
export const runtime='nodejs';
export async function GET(request:Request){return endpoint(async()=>wfhList(await requireActor(),new URL(request.url).searchParams));}
export async function POST(request:Request){return endpoint(async()=>requestWfh(await requireActor(),await readBody(request)));}
export async function PATCH(request:Request){return endpoint(async()=>{const actor=await requireActor(),body=await readBody(request);if(body.action==='review')return decideWfh(actor,body);if(body.action==='cancel')return cancelWfh(actor,body.id);throw new AppError('Unknown WFH action.');});}
