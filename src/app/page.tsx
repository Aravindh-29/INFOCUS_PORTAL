import {redirect} from 'next/navigation';
import {currentActor,localEnabled} from '../server/auth';
import {workspace} from '../server/workspace';
import Portal from '../components/portal/Portal';
import {localToday} from '../domain/policy';
export const dynamic='force-dynamic';
export default async function Page(){const actor=await currentActor();if(!actor)redirect(localEnabled()?'/login':'/auth/sign-in');const data=await workspace(actor);return <Portal initial={JSON.parse(JSON.stringify(data))} initialDate={localToday(data.policy.timezone)}/>}
