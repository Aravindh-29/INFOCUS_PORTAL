import {endpoint,requireActor,readBody} from '@/server/http';
import {configuration,auditLog} from '@/server/configuration';
import {runAutoApprovals} from '@/server/automation';
import {requireAdmin} from '@/domain/rules';
export const runtime='nodejs';
export async function GET(){return endpoint(async()=>auditLog(await requireActor()))}
export async function POST(request:Request){return endpoint(async()=>{const actor=await requireActor(),body=await readBody(request);requireAdmin(actor);if(body.action==='runAutomation')return runAutoApprovals();return configuration(actor,body)})}
