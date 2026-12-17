import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clientEmailsSchema,MAX_CLIENT_CONTACTS} from '../src/domain/client-contacts.ts';

test('client contacts normalize and deduplicate addresses',()=>{
 assert.deepEqual(clientEmailsSchema.parse([' Manager@Client.com ','manager@client.com','hr@client.com']),['manager@client.com','hr@client.com']);
 assert.deepEqual(clientEmailsSchema.parse([]),[]);
});

test('client contacts reject invalid addresses, header injection and excessive recipients',()=>{
 for(const email of ['','not-an-email','Name <manager@client.com>','manager@client.com\r\nBcc: other@client.com']){
  assert.equal(clientEmailsSchema.safeParse([email]).success,false);
 }
 assert.equal(clientEmailsSchema.safeParse(Array.from({length:MAX_CLIENT_CONTACTS+1},(_,i)=>`person${i}@client.com`)).success,false);
 assert.equal(clientEmailsSchema.safeParse(Array.from({length:MAX_CLIENT_CONTACTS},(_,i)=>`person${i}@client.com`)).success,true);
});
