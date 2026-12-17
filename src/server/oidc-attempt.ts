import {createHash} from 'node:crypto';
import {AppError} from '../domain/rules.ts';
import {safeAuthReturn} from '../domain/auth-return.ts';
export class SignInFailure extends AppError {
 returnTo:string;
 constructor(error:unknown,returnTo:string){super(error instanceof AppError?error.message:'This sign-in attempt could not be completed.',error instanceof AppError?error.status:401);this.returnTo=safeAuthReturn(returnTo);}
}
// Independent browser binding for each open Microsoft account chooser.
export function oidcCookieName(state:string){
 return 'infocus_oidc_'+createHash('sha256').update(state).digest('hex').slice(0,32);
}
