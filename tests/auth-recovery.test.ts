import test from 'node:test';
import assert from 'node:assert/strict';
import {safeAuthReturn} from '../src/domain/auth-return.ts';
import {checkSessionResponse,isSessionExpired,signInRecoveryUrl,createSessionFetch} from '../src/components/portal/auth-client.ts';

test('sign-in recovery preserves report view and filters without allowing redirects outside the portal',()=>{
 const path='/?section=Workforce&view=Timesheet+Reports&report=employee%3D42%26start%3D2026-12-01#results';
 assert.equal(safeAuthReturn(path),path);
 const url=new URL(signInRecoveryUrl(path),'https://portal.invalid');
 assert.equal(url.pathname,'/login');assert.equal(url.searchParams.get('returnTo'),path);
 for(const unsafe of ['https://evil.invalid','//evil.invalid','/\\evil.invalid','/auth/callback?code=secret','/api/admin','/login','\n//evil.invalid','/?next=\u0000',undefined,['/']])assert.equal(safeAuthReturn(unsafe),'/');
});

test('only 401 invokes sign-in recovery; a permissions failure or directory outage does not',()=>{
 for(const status of [200,400,403,409,429,500,503])assert.doesNotThrow(()=>checkSessionResponse({status}));
 assert.throws(()=>checkSessionResponse({status:401}),error=>isSessionExpired(error));
 assert.equal(isSessionExpired(new TypeError('Failed to fetch')),false);
 assert.equal(isSessionExpired(new Error('Microsoft verification unavailable')),false);
});

test('the portal guard handles protected APIs once and never replays failed writes',async()=>{
 let calls=0;
 const guarded=createSessionFetch(async()=>{calls++;return new Response(null,{status:401});},'https://portal.invalid');
 await assert.rejects(guarded('/api/leaves',{method:'POST',body:'{}'}),error=>isSessionExpired(error));
 assert.equal(calls,1);
 for(const path of ['/api/auth/local','/api/auth/logout','https://elsewhere.invalid/api/leaves','/login'])assert.equal((await guarded(path)).status,401);
 assert.equal(calls,5);
 const failed=new TypeError('Network unavailable');
 await assert.rejects(createSessionFetch(async()=>{throw failed;},'https://portal.invalid')('/api/reports'),error=>error===failed);
});
