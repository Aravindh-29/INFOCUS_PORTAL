import {z} from 'zod';
import {endpoint,readBody} from '@/server/http';
import {localSignIn} from '@/server/auth';
export const runtime='nodejs';
export async function POST(request:Request){return endpoint(async()=>{const b=z.object({email:z.string().trim().min(1).max(150).refine(value=>value.toLowerCase()==='admin'||z.email().safeParse(value).success,'Enter Admin or a valid email address.'),password:z.string().min(1).max(200)}).parse(await readBody(request));await localSignIn(b.email,b.password);return {ok:true};});}
