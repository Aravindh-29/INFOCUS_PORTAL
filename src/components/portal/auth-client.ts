import {safeAuthReturn} from '../../domain/auth-return.ts';

export class SessionExpiredError extends Error {
 constructor(){super('Your session has ended. Please sign in again to continue.');this.name='SessionExpiredError';}
}
export const isSessionExpired=(error:unknown)=>error instanceof SessionExpiredError;
export function signInRecoveryUrl(returnTo:string){return '/login?'+new URLSearchParams({reason:'session',returnTo:safeAuthReturn(returnTo)});}

let redirecting=false;
// Handle only confirmed authentication failures. Network errors, 403 permissions
// failures and 503 directory outages must not send users into a sign-in loop.
// Callers must not automatically replay failed writes after authentication.
export function checkSessionResponse(response:Pick<Response,'status'>):void {
 if(response.status!==401)return;
 if(typeof window!=='undefined'&&!redirecting){
  redirecting=true;
  window.location.assign(signInRecoveryUrl(window.location.pathname+window.location.search+window.location.hash));
 }
 throw new SessionExpiredError();
}

export function createSessionFetch(fetcher:typeof fetch,origin:string):typeof fetch {
 return async(input,init)=>{
  const response=await fetcher(input,init);
  const target=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,origin);
  if(target.origin===origin&&target.pathname.startsWith('/api/')&&!['/api/auth/local','/api/auth/logout'].includes(target.pathname))checkSessionResponse(response);
  return response;
 };
}
