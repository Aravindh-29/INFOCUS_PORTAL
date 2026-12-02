import {endpoint,requireActor,readBody} from '@/server/http';
import {workspace} from '@/server/workspace';
import {updateProfile} from '@/server/administration';
export const runtime='nodejs';
export async function GET(){return endpoint(async()=>workspace(await requireActor()));}
export async function PATCH(request:Request){return endpoint(async()=>updateProfile(await requireActor(),await readBody(request)));}
