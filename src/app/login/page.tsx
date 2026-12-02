import {redirect} from 'next/navigation';
import {currentActor,localEnabled,entraConfigured} from '../../server/auth';
import Login from '../../components/portal/Login';
export const dynamic='force-dynamic';
export default async function Page(){if(await currentActor())redirect('/');if(!localEnabled())redirect('/auth/sign-in');return <Login microsoft={entraConfigured()}/>}
