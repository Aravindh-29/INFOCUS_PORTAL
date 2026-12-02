import {endpoint,requireActor} from '@/server/http';
import {projectMemberHours} from '@/server/reports';

export async function GET(request:Request){
 const params=new URL(request.url).searchParams;
 return endpoint(async()=>projectMemberHours(await requireActor(),params.get('project'),params.get('employee')));
}
