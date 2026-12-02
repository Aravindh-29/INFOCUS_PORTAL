import {endpoint,requireActor,readBody} from '@/server/http';
import {notifications,openNotification,markTargetOpened} from '@/server/notifications';
import {AppError} from '@/domain/rules';
export const runtime='nodejs';
export async function GET(request:Request){return endpoint(async()=>notifications(await requireActor(),Number(new URL(request.url).searchParams.get('offset')||0)));}
export async function PATCH(request:Request){return endpoint(async()=>{const actor=await requireActor(),body=await readBody(request);if(body.action==='open')return openNotification(actor,body.id);if(body.action==='openedTarget')return markTargetOpened(actor,body);throw new AppError('Unknown notification action.');});}
