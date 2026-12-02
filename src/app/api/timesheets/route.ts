import {endpoint,requireActor,readBody} from '@/server/http';
import {getTimesheet,saveTimesheet} from '@/server/timesheets';
export const runtime='nodejs';
export async function GET(request:Request){return endpoint(async()=>{const actor=await requireActor(),url=new URL(request.url);return getTimesheet(actor,url.searchParams.get('week')||'',url.searchParams.get('employee')||actor.id);});}
export async function POST(request:Request){return endpoint(async()=>saveTimesheet(await requireActor(),await readBody(request)));}
