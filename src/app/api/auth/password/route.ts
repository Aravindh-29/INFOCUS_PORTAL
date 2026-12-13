import {endpoint,readBody} from '@/server/http';
import {currentActor,cookieName} from '@/server/auth';
import {changeOwnPassword} from '@/server/password-change';
import {AppError} from '@/domain/rules';
import {cookies} from 'next/headers';
export async function POST(request:Request){return endpoint(async()=>{
 const actor=await currentActor();if(!actor)throw new AppError('Please sign in to continue.',401);
 const result=await changeOwnPassword(actor,await readBody(request));
 (await cookies()).delete(cookieName);
 return result;
})}
