import {NextResponse} from 'next/server';
import {finishSignIn} from '../../../server/entra';
import {appUrl} from '../../../server/auth';
import {AppError} from '../../../domain/rules';
export async function GET(request:Request){
 try{
  await finishSignIn(request);
  return NextResponse.redirect(new URL('/',appUrl()),{headers:{'Cache-Control':'no-store'}});
 }catch(e){
  // Never replay consumed codes or include provider details in the recovery URL.
  const url=new URL('/auth/retry',appUrl());
  url.searchParams.set('reason',e instanceof AppError&&e.status===403?'access':'retry');
  return NextResponse.redirect(url,{headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
 }
}
