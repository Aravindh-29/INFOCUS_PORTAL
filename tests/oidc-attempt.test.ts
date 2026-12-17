import test from 'node:test';
import assert from 'node:assert/strict';
import {oidcCookieName,SignInFailure} from '../src/server/oidc-attempt.ts';
import {AppError} from '../src/domain/rules.ts';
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
test('account-choice retries preserve only a safe page target and do not expose provider exceptions',()=>{
 const failure=new SignInFailure(new AppError('Account verification unavailable',503),'/?view=Timesheet+Reports');
 assert.equal(failure.status,503);assert.equal(failure.returnTo,'/?view=Timesheet+Reports');
 const unsafe=new SignInFailure(new Error('Provider token private detail'), '//untrusted.invalid');
 assert.equal(unsafe.returnTo,'/');assert.equal(unsafe.message.includes('private'),false);
});
