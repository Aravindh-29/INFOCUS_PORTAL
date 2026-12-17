import test from 'node:test';
import assert from 'node:assert/strict';
import {sendGraphMail,MailError} from '../src/server/mail-transport.ts';
const config={tenant:'00000000-0000-0000-0000-000000000001',client:'00000000-0000-0000-0000-000000000002',secret:'test-secret',ssoEnabled:false};
test('Graph sends plain text to exactly one recipient and requires 202',async()=>{
 const calls:Array<{url:string;init?:RequestInit}>=[];
 const mock=(async(url:URL|RequestInfo,init?:RequestInit)=>{calls.push({url:String(url),init});return calls.length===1?Response.json({access_token:'test-token'}):new Response(null,{status:202})}) as typeof fetch;
 await sendGraphMail(config,'sender@example.com','employee@example.com','Leave approved','Details',mock);
 assert.match(calls[1].url,/sender%40example.com\/sendMail$/);
 const payload=JSON.parse(calls[1].init!.body as string);
 assert.deepEqual(payload.message.toRecipients,[{emailAddress:{address:'employee@example.com'}}]);
 assert.equal(payload.message.body.contentType,'Text');assert.equal(payload.saveToSentItems,true);
});
for(const [status,retryable,uncertain] of [[403,false,false],[429,true,false],[503,false,true]] as const)test('Graph '+status+' classifies retry safely',async()=>{
 let n=0;const mock=(async()=>++n===1?Response.json({access_token:'token'}):new Response(null,{status})) as typeof fetch;
 await assert.rejects(sendGraphMail(config,'a@example.com','b@example.com','Test','Body',mock),(e:unknown)=>e instanceof MailError&&e.retryable===retryable&&e.uncertain===uncertain);
});
test('a timeout after send starts requires manual review, not automatic resend',async()=>{
 let n=0;const mock=(async()=>{if(++n===1)return Response.json({access_token:'token'});throw Error('timeout')}) as typeof fetch;
 await assert.rejects(sendGraphMail(config,'a@example.com','b@example.com','Test','Body',mock),(e:unknown)=>e instanceof MailError&&e.uncertain&&!e.retryable);
});
test('an unreadable token response retries safely before attempting delivery',async()=>{
 let calls=0;
 const mock=(async()=>{calls++;return new Response('{')}) as typeof fetch;
 await assert.rejects(sendGraphMail(config,'a@example.com','b@example.com','Test','Body',mock),
  (error:unknown)=>error instanceof MailError&&error.retryable&&!error.uncertain);
 assert.equal(calls,1);
});
test('Graph sends rendered HTML without changing the template content',async()=>{
 let calls=0;let payload:any;
 const mock=(async(_url:URL|RequestInfo,init?:RequestInit)=>{if(++calls===1)return Response.json({access_token:'token'});payload=JSON.parse(String(init?.body));return new Response(null,{status:202})}) as typeof fetch;
 await sendGraphMail(config,'sender@example.com','employee@example.com','Leave approved','<p>Duration: 1 day</p>',mock,'HTML');
 assert.equal(payload.message.body.contentType,'HTML');assert.equal(payload.message.body.content,'<p>Duration: 1 day</p>');
});
