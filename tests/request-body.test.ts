import test from 'node:test';
import assert from 'node:assert/strict';
import {readLimitedText,maxRequestBytes} from '../src/server/request-body.ts';

test('accepts request bodies up to the byte limit',async()=>{
 const body='a'.repeat(maxRequestBytes);
 assert.equal(await readLimitedText(new Request('http://localhost',{method:'POST',body})),body);
});
test('rejects oversized declared bodies before reading',async()=>{
 await assert.rejects(readLimitedText(new Request('http://localhost',{method:'POST',headers:{'content-length':String(maxRequestBytes+1)},body:'small'})),{status:413});
});
test('bounds chunked bodies and cancels the stream',async()=>{
 let cancelled=false,pulls=0;
 const stream=new ReadableStream<Uint8Array>({pull(controller){pulls++;controller.enqueue(new Uint8Array(60_000));},cancel(){cancelled=true;}});
 const request=new Request('http://localhost',{method:'POST',body:stream,duplex:'half'} as RequestInit);
 await assert.rejects(readLimitedText(request),{status:413});
 assert.equal(cancelled,true);assert.ok(pulls<=3);
});
test('counts UTF-8 bytes, not characters',async()=>{
 await assert.rejects(readLimitedText(new Request('http://localhost',{method:'POST',body:'é'.repeat(60_000)})),{status:413});
});
test('decodes UTF-8 across chunk boundaries',async()=>{
 const encoded=new TextEncoder().encode('Hello 🌍');
 const stream=new ReadableStream<Uint8Array>({start(controller){controller.enqueue(encoded.slice(0,8));controller.enqueue(encoded.slice(8));controller.close();}});
 assert.equal(await readLimitedText(new Request('http://localhost',{method:'POST',body:stream,duplex:'half'} as RequestInit)),'Hello 🌍');
});
