import '../../../components/portal/login.css';
import {safeAuthReturn} from '../../../domain/auth-return';
export const dynamic='force-dynamic';
export default async function Page({searchParams}:{searchParams:Promise<{reason?:string;returnTo?:string}>}){
 const params=await searchParams,access=params.reason==='access',unavailable=params.reason==='unavailable';
 const query=new URLSearchParams({returnTo:safeAuthReturn(params.returnTo)}).toString();
 return <main className="login-shell"><section className="login-story"><div className="brand">INFOCUS<span>Consulting Services</span></div><h1>Let’s get you signed in.</h1><p>You can choose your work account again without closing this tab.</p></section><section className="login-card panel"><h2>{unavailable?'Microsoft verification is temporarily unavailable':access?'This account cannot access INFOCUS':'Please start a new sign-in attempt'}</h2><p role="alert">{unavailable?'Please try again shortly. If this continues, ask your administrator to check the Azure connection and directory permissions.':access?'Choose your authorised work account. If it still cannot sign in, ask your administrator to sync and activate it with a portal role.':'The previous sign-in was cancelled, expired or already used. Choose your Microsoft account again to continue.'}</p><a className="microsoft-sign-in" href={'/auth/sign-in?'+query}>{unavailable?'Try Microsoft sign-in again':'Choose another Microsoft account'}</a><p><a href={'/login?'+query}>Back to sign in</a></p></section></main>;
}
