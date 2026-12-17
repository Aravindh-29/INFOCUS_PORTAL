import {NextResponse} from 'next/server';
import {beginSignIn} from '../../../server/entra';
import {appUrl} from '../../../server/auth';
import {safeAuthReturn} from '../../../domain/auth-return';
export async function GET(request:Request){
 const returnTo=safeAuthReturn(new URL(request.url).searchParams.get('returnTo'));
 try{return NextResponse.redirect(await beginSignIn(returnTo),{headers:{'Cache-Control':'no-store'}});}
 catch{
  const retry=new URL('/auth/retry',appUrl());retry.searchParams.set('reason','unavailable');retry.searchParams.set('returnTo',returnTo);
  return NextResponse.redirect(retry,{headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
 }
}
