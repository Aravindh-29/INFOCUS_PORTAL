import test from 'node:test';
import assert from 'node:assert/strict';
import {createLatestLoader} from '../src/domain/latest-loader.ts';
function deferred<T>(){let resolve!:(value:T)=>void;let reject!:(error:Error)=>void;const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}}
test('slow old user list cannot overwrite the newly refreshed list',async()=>{
 const old=deferred<string[]>(),fresh=deferred<string[]>(),applied:string[][]=[];
 let call=0;const loader=createLatestLoader(()=>++call===1?old.promise:fresh.promise,value=>applied.push(value));
 const first=loader.refresh(),second=loader.refresh();
 fresh.resolve(['existing','new employee']);await second;
 old.resolve(['existing']);await first;
 assert.deepEqual(applied,[['existing','new employee']]);
});
test('mutation or new server data invalidates requests already in flight',async()=>{
 const pending=deferred<string[]>(),applied:string[][]=[];
 const loader=createLatestLoader(()=>pending.promise,value=>applied.push(value));
 const request=loader.refresh();loader.invalidate();pending.resolve(['old']);await request;
 assert.deepEqual(applied,[]);
});
test('current errors are reported and obsolete errors do not replace fresh results',async()=>{
 const old=deferred<string>(),fresh=deferred<string>();let call=0;let value='';
 const loader=createLatestLoader(()=>++call===1?old.promise:fresh.promise,result=>{value=result});
 const first=loader.refresh(),second=loader.refresh();fresh.resolve('fresh');await second;old.reject(new Error('obsolete'));await first;assert.equal(value,'fresh');
 const failed=createLatestLoader(async()=>{throw new Error('offline')},()=>{});
 await assert.rejects(failed.refresh(),/offline/);
});
