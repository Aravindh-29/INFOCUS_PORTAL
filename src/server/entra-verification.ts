import {AppError} from '../domain/rules.ts';
import type {Credentials} from './entra-settings.ts';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const unavailable=()=>new AppError('Microsoft account verification is temporarily unavailable. Your session has not been signed out. Please try again shortly.',503);

/** Read-only account check. Only a definite deletion/disabled/non-member result
 * revokes access. Permission, configuration and network failures fail closed
 * with 503, keeping the existing session available for a later retry. */
export async function verifyEntraAccount(config:Credentials,objectId:string,fetcher:typeof fetch=fetch):Promise<boolean>{
 if(!uuid.test(objectId))return false;
 try{
  const signal=AbortSignal.timeout(15000);
  const token=await fetcher('https://login.microsoftonline.com/'+config.tenant+'/oauth2/v2.0/token',{method:'POST',redirect:'error',cache:'no-store',signal,body:new URLSearchParams({grant_type:'client_credentials',client_id:config.client,client_secret:config.secret,scope:'https://graph.microsoft.com/.default'})});
  if(!token.ok)throw unavailable();
  const value:unknown=await token.json();
  if(!value||typeof value!=='object'||!('access_token' in value)||typeof value.access_token!=='string'||!value.access_token)throw unavailable();
  const response=await fetcher('https://graph.microsoft.com/v1.0/users/'+encodeURIComponent(objectId)+'?$select=id,accountEnabled,userType',{headers:{Authorization:'Bearer '+value.access_token},redirect:'error',cache:'no-store',signal});
  if(response.status===404)return false;
  if(!response.ok)throw unavailable();
  const user:unknown=await response.json();
  if(!user||typeof user!=='object'||!('id' in user)||typeof user.id!=='string'||user.id.toLowerCase()!==objectId.toLowerCase()||!('accountEnabled' in user)||typeof user.accountEnabled!=='boolean'||!('userType' in user)||typeof user.userType!=='string')throw unavailable();
  return user.accountEnabled&&user.userType==='Member';
 }catch{throw unavailable();}
}
