import {endpoint,requireActor} from '@/server/http';
import {employeeDetails} from '@/server/workspace';

export const runtime='nodejs';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
 return endpoint(async()=>{
  const actor=await requireActor(),{id}=await params,query=new URL(request.url).searchParams;
  return employeeDetails(actor,id,{year:query.has('year')?Number(query.get('year')):undefined,page:query.has('page')?Number(query.get('page')):undefined});
 });
}
