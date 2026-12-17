import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyEntraAccount} from '../src/server/entra-verification.ts';
const config={tenant:'11111111-1111-4111-8111-111111111111',client:'22222222-2222-4222-8222-222222222222',secret:'test-secret',ssoEnabled:true};
const id='33333333-3333-4333-8333-333333333333';
function replies(...values:Response[]):typeof fetch{return async()=>{const next=values.shift();if(!next)throw Error('Unexpected fetch');return next;};}
const token=()=>Response.json({access_token:'test-token'});
const account=(overrides={})=>Response.json({id,accountEnabled:true,userType:'Member',...overrides});

test('background verification uses fixed Microsoft hosts and read-only application permissions',async()=>{
 let calls=0;
 const fetcher:typeof fetch=async(input,init)=>{
  calls++;
  assert.equal(init?.redirect,'error');assert.equal(init?.cache,'no-store');assert.ok(init?.signal);
  if(calls===1){assert.equal(input,'https://login.microsoftonline.com/'+config.tenant+'/oauth2/v2.0/token');assert.equal((init?.body as URLSearchParams).get('scope'),'https://graph.microsoft.com/.default');return token();}
  assert.equal(input,'https://graph.microsoft.com/v1.0/users/'+id+'?$select=id,accountEnabled,userType');
  assert.equal((init?.headers as Record<string,string>).Authorization,'Bearer test-token');assert.equal(init?.method,undefined);
  return account();
 };
 assert.equal(await verifyEntraAccount(config,id,fetcher),true);assert.equal(calls,2);
});
test('deleted, disabled and guest directory accounts revoke access',async()=>{
 for(const response of [new Response(null,{status:404}),account({accountEnabled:false}),account({userType:'Guest'})])assert.equal(await verifyEntraAccount(config,id,replies(token(),response)),false);
 assert.equal(await verifyEntraAccount(config,'../users',async()=>{throw Error('Must not fetch invalid IDs');}),false);
});
test('network, permission, malformed and wrong-user responses stay 503 rather than signing out',async()=>{
 for(const fetcher of [
  replies(new Response(null,{status:401})),
  replies(token(),new Response(null,{status:403})),
  replies(token(),new Response(null,{status:429})),
  replies(token(),new Response(null,{status:503})),
  replies(token(),account({id:config.client})),
  replies(token(),Response.json({id,accountEnabled:true})),
  replies(Response.json({access_token:''})),
  (async()=>{throw new TypeError('Network failed with private provider details');}) as typeof fetch
 ])await assert.rejects(verifyEntraAccount(config,id,fetcher),error=>{assert.equal((error as {status:number}).status,503);assert.equal((error as Error).message.includes('private'),false);return true;});
});
