import {endpoint,readBody} from '@/server/http';
import {revokeSession} from '@/server/auth';
export async function POST(request:Request){return endpoint(async()=>{await readBody(request);await revokeSession();return {ok:true};});}
