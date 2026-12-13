import {readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';

const file='.env.entra.json';
export const credentials=z.object({tenant:z.uuid().transform(v=>v.toLowerCase()),client:z.uuid().transform(v=>v.toLowerCase()),secret:z.string().min(1).max(4096),ssoEnabled:z.boolean().default(false)});
export type Credentials=z.infer<typeof credentials>;
export function connection():Credentials|null {
 try {const saved=JSON.parse(readFileSync(file,'utf8'));return saved?.disconnected===true?null:credentials.parse(saved)}
 catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e}
 const {ENTRA_TENANT_ID:tenant,ENTRA_CLIENT_ID:client,ENTRA_CLIENT_SECRET:secret}=process.env;
 return tenant&&client&&secret?credentials.parse({tenant,client,secret}):null;
}
// A tombstone deliberately overrides ENTRA_* environment variables after reset.
export function disconnectConnection(){
 const temporary=file+'.'+randomUUID();
 try{writeFileSync(temporary,JSON.stringify({disconnected:true}),{mode:0o600,flag:'wx'});renameSync(temporary,file)}
 finally{rmSync(temporary,{force:true})}
}
export function storeConnection(value:Credentials){
 const temporary=file+'.'+randomUUID();
 try{
  writeFileSync(temporary,JSON.stringify(credentials.parse(value)),{mode:0o600,flag:'wx'});
  renameSync(temporary,file);
 }finally{rmSync(temporary,{force:true});}
}
