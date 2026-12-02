import {endpoint,requireActor,readBody} from '@/server/http';
import {administration} from '@/server/administration';
export const runtime='nodejs';
export async function POST(request:Request){return endpoint(async()=>administration(await requireActor(),await readBody(request)));}
