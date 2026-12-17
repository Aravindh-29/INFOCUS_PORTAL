import test from 'node:test';
import assert from 'node:assert/strict';
import {localLoginAllowed,localIdentifierAllowed,localAccountAllowed,loginEmail,setupAdminEmail} from '../src/server/login-policy.ts';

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

test('only the setup identifier is admitted to bootstrap password checks',()=>{
 assert.equal(localIdentifierAllowed('bootstrap',loginEmail('Admin')),true);
 assert.equal(localIdentifierAllowed('bootstrap','example@example.invalid'),false);
 assert.equal(localIdentifierAllowed('local','example@example.invalid'),true);
});


test('HTTP testing opt-in does not bypass SSO or enable other modes',()=>{
 const url=new URL('http://192.0.2.1:3200');
 assert.equal(localLoginAllowed('bootstrap',url,false,true),true);
 assert.equal(localLoginAllowed('bootstrap',url,false),false);
 assert.equal(localLoginAllowed('bootstrap',url,true,true),false);
 assert.equal(localLoginAllowed('entra',url,false,true),false);
 assert.equal(localLoginAllowed('local',url,false,true),false);
});
test('configured setup username maps to the stable Admin account',()=>{
 const old=process.env.BOOTSTRAP_ADMIN_USERNAME;
 try{process.env.BOOTSTRAP_ADMIN_USERNAME='SetupOwner';assert.equal(loginEmail(' setupowner '),setupAdminEmail);}
 finally{if(old===undefined)delete process.env.BOOTSTRAP_ADMIN_USERNAME;else process.env.BOOTSTRAP_ADMIN_USERNAME=old;}
});
