import {endpoint,requireActor,readBody} from '@/server/http';
import {administration} from '@/server/administration';
import {cookies} from 'next/headers';
import {cookieName} from '@/server/auth';
export const runtime='nodejs';
export async function POST(request:Request){return endpoint(async()=>{
 const actor=await requireActor();
 const body=await readBody(request);
 const result=await administration(actor,body);
 if(body.action==='resetSetupAdminPassword'&&'signInRequired' in result&&result.signInRequired){
  (await cookies()).delete(cookieName);
 }
 return result;
});}
