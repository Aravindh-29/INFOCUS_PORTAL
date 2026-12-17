import {redirect} from 'next/navigation';
import {currentActor} from '../server/auth';
import {workspace} from '../server/workspace';
import Portal from '../components/portal/Portal';
import {localToday} from '../domain/policy';
import {AppError} from '../domain/rules';
import {safeAuthReturn} from '../domain/auth-return';
import AuthUnavailable from '../components/portal/AuthUnavailable';
export const dynamic='force-dynamic';
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const params=await searchParams,query=new URLSearchParams();
 for(const [key,value] of Object.entries(params)){if(Array.isArray(value))value.forEach(item=>query.append(key,item));else if(value!==undefined)query.set(key,value);}
 const returnTo=safeAuthReturn('/'+(query.size?'?'+query:''));
 let actor;try{actor=await currentActor();}catch(error){if(error instanceof AppError&&error.status===503)return <AuthUnavailable retry={returnTo}/>;throw error;}
 if(!actor)redirect('/login?'+new URLSearchParams({returnTo}));
 if(actor.password_change_required)redirect('/change-password');
 const data=await workspace(actor);return <Portal initial={JSON.parse(JSON.stringify(data))} initialDate={localToday(data.policy.timezone)}/>;
}
