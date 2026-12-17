import {oidcCookieName,SignInFailure} from './oidc-attempt.ts';
import {safeAuthReturn} from '../domain/auth-return.ts';
import {verifyEntraAccount} from './entra-verification.ts';
import {connection} from './entra-settings.ts';
import * as oidc from 'openid-client';
import {cookies} from 'next/headers';
import {randomBytes} from 'node:crypto';
import {pool,transaction,audit} from './db.ts';
import {appUrl,digest,issueSession,revokeSession} from './auth.ts';
import {AppError,recognisedRoles} from '../domain/rules.ts';
export function microsoftOidcConfig(settings = connection()) {
  if (!settings) throw new AppError('Microsoft Entra is not configured.', 503);
  return oidc.discovery(new URL('https://login.microsoftonline.com/' + settings.tenant + '/v2.0'), settings.client, settings.secret);
}
export async function beginSignIn(returnTo='/'){const c=await microsoftOidcConfig(),state=oidc.randomState(),nonce=oidc.randomNonce(),verifier=oidc.randomPKCECodeVerifier(),browser=randomBytes(32).toString('base64url');await pool.query('DELETE FROM login_transactions WHERE expires_at<now()');await pool.query("INSERT INTO login_transactions(state_hash,browser_hash,verifier,nonce,expires_at,return_to) VALUES($1,$2,$3,$4,now()+interval '10 minutes',$5)",[digest(state),digest(browser),verifier,nonce,safeAuthReturn(returnTo)]);(await cookies()).set(oidcCookieName(state),browser,{httpOnly:true,secure:appUrl().protocol==='https:',sameSite:'lax',path:'/auth',maxAge:600});return oidc.buildAuthorizationUrl(c,{scope:'openid profile email',redirect_uri:new URL('/auth/callback',appUrl()).href,response_type:'code',state,nonce,code_challenge:await oidc.calculatePKCECodeChallenge(verifier),code_challenge_method:'S256',prompt:'select_account'});}
export async function finishSignIn(request:Request){const url=new URL('/auth/callback',appUrl());url.search=new URL(request.url).search;const state=url.searchParams.get('state'),browser=state&&state.length<=512?(await cookies()).get(oidcCookieName(state))?.value:undefined;if(!state||state.length>512||!browser||browser.length>256)throw new AppError('This sign-in attempt expired. Start again.',401);const row=(await pool.query('DELETE FROM login_transactions WHERE state_hash=$1 AND browser_hash=$2 AND expires_at>now() RETURNING verifier,nonce,return_to',[digest(state),digest(browser)])).rows[0];(await cookies()).delete({name:oidcCookieName(state),path:'/auth'});if(!row)throw new AppError('This sign-in attempt expired. Start again.',401);
try{
const c=await microsoftOidcConfig();
const tokens=await oidc.authorizationCodeGrant(c,url,{expectedState:state,expectedNonce:row.nonce,pkceCodeVerifier:row.verifier,idTokenExpected:true});const claims=tokens.claims();
if(!claims||claims.tid!==connection()?.tenant.toLowerCase()||typeof claims.oid!=='string'||!/^[a-f0-9-]{36}$/i.test(claims.oid))throw new AppError('Your organisation is not authorised for this portal.',403);
const settings=connection();if(!settings)throw new AppError('Microsoft Entra is not configured.',503);
if(!await verifyEntraAccount(settings,claims.oid))throw new AppError('This Microsoft account is no longer an enabled member of your organisation.',403);
await revokeSession();
const employee=await transaction(async client=>{
 const user=(await client.query("SELECT id,roles,employment_status FROM employees WHERE auth_source='entra' AND tenant_id=$1 AND entra_object_id=$2 FOR UPDATE",[claims.tid,claims.oid])).rows[0];
 if(!user||user.employment_status!=='Active')return null;
 const roles=recognisedRoles(user.roles);
 if(!roles.length){await client.query('DELETE FROM sessions WHERE employee_id=$1',[user.id]);return null;}
 await client.query('UPDATE employees SET access_verified_at=now() WHERE id=$1',[user.id]);
 await audit(client,user.id,'SignedIn','employee',user.id,{method:'entra',roles});return user;
});
if(!employee)throw new AppError('Your account needs to be synced and activated by an INFOCUS administrator with a portal role.',403);
await issueSession(employee.id);
return safeAuthReturn(row.return_to);
}catch(error){throw new SignInFailure(error,row.return_to);}
}
