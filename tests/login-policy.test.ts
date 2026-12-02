import test from 'node:test';
import assert from 'node:assert/strict';
import {localLoginAllowed,localAccountAllowed,loginEmail,setupAdminEmail} from '../src/server/login-policy.ts';

test('first deployment allows setup login on HTTPS but not public HTTP',()=>{
 assert.equal(localLoginAllowed('bootstrap',new URL('https://infocuscs.com'),false),true);
 assert.equal(localLoginAllowed('bootstrap',new URL('http://infocuscs.com'),false),false);
 assert.equal(localLoginAllowed('local',new URL('https://infocuscs.com'),false),false);
 assert.equal(localLoginAllowed('entra',new URL('https://infocuscs.com'),false),false);
});
test('SSO disables every local mode, including localhost',()=>{
 for(const mode of ['bootstrap','local','entra',undefined])for(const url of ['https://infocuscs.com','http://localhost:3200'])
  assert.equal(localLoginAllowed(mode,new URL(url),true),false);
});
test('bootstrap login is restricted to the setup Admin',()=>{
 assert.equal(loginEmail(' Admin '),setupAdminEmail);
 assert.equal(localAccountAllowed('bootstrap',setupAdminEmail,['Admin']),true);
 assert.equal(localAccountAllowed('bootstrap',setupAdminEmail,['Employee']),false);
 assert.equal(localAccountAllowed('bootstrap','someone@example.com',['Admin']),false);
});
