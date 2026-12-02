import {endpoint,requireActor} from '@/server/http';
import {effortSnapshot} from '@/server/effort-snapshot';
export async function GET(request:Request){return endpoint(async()=>{const actor=await requireActor();return effortSnapshot(actor,new URL(request.url).searchParams.get('employee')||actor.id)})}
