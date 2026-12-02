import {AppError} from '../domain/rules.ts';

export const maxRequestBytes=100_000;

// Enforce the byte limit while reading, including chunked requests without Content-Length.
export async function readLimitedText(request:Request):Promise<string>{
 const length=request.headers.get('content-length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>maxRequestBytes)){
  await request.body?.cancel();
  throw new AppError('Request is too large.',413);
 }
 if(!request.body)return '';
 const reader=request.body.getReader(),decoder=new TextDecoder();
 let bytes=0,text='';
 try{
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   bytes+=value.byteLength;
   if(bytes>maxRequestBytes){await reader.cancel();throw new AppError('Request is too large.',413);}
   text+=decoder.decode(value,{stream:true});
  }
  return text+decoder.decode();
 }finally{reader.releaseLock();}
}
