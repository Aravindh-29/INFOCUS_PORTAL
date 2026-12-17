import test from 'node:test';
import assert from 'node:assert/strict';
import {boundedSeconds,freshSession} from '../src/server/session-policy.ts';

test('stale directory verification requires a background check, not cookie renewal',()=>{
 const now=Date.now();
 assert.equal(freshSession(new Date(now-901_000),900,now),false);
 assert.equal(freshSession(new Date(now-1_000),900,now),true);
});
test('invalid or future session timestamps fail closed',()=>{
 for(const value of [null,undefined,'bad',new Date(Date.now()+60_000)])assert.equal(freshSession(value,900),false);
});
test('invalid security duration settings use finite safe defaults',()=>{
 for(const value of [undefined,'','NaN','Infinity','0','-1','999999'])assert.equal(boundedSeconds(value,900,60,43200),900);
 assert.equal(boundedSeconds('1200',900,60,43200),1200);
});
