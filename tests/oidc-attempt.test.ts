import test from 'node:test';
import assert from 'node:assert/strict';
import {oidcCookieName} from '../src/server/oidc-attempt.ts';
test('overlapping Microsoft sign-ins have independent browser cookies',()=>{
 const first=oidcCookieName('first-state'),second=oidcCookieName('second-state');
 assert.notEqual(first,second);
 const jar=new Map([[first,'first-browser'],[second,'second-browser']]);
 jar.delete(first);
 assert.equal(jar.get(second),'second-browser');
 assert.equal(oidcCookieName('second-state'),second);
});
test('cookie names do not expose state or allow cookie-name injection',()=>{
 assert.match(oidcCookieName('state; Path=/; =?'),/^infocus_oidc_[a-f0-9]{32}$/);
});
