import {redirect} from 'next/navigation';
import {currentActor,localEnabled,entraConfigured} from '../../server/auth';
import Login from '../../components/portal/Login';
import AuthUnavailable from '../../components/portal/AuthUnavailable';
import {AppError} from '../../domain/rules';
import {safeAuthReturn} from '../../domain/auth-return';
export const dynamic='force-dynamic';
export default async function Page({searchParams}:{searchParams:Promise<{returnTo?:string;reason?:string}>}){
 const params=await searchParams,returnTo=safeAuthReturn(params.returnTo);
 let actor;try{actor=await currentActor();}catch(error){if(error instanceof AppError&&error.status===503)return <AuthUnavailable retry={'/login?'+new URLSearchParams({returnTo})}/>;throw error;}
 if(actor)redirect(returnTo);
 if(!localEnabled())redirect('/auth/sign-in?'+new URLSearchParams({returnTo}));
 const notice=params.reason==='session'?'Your session has ended. Sign in again to return to your page.'
  :params.reason==='password-reset'?'Your local Admin password was reset. Sign in with your new password.':undefined;
 return <Login microsoft={entraConfigured()} returnTo={returnTo} notice={notice}/>;
}
