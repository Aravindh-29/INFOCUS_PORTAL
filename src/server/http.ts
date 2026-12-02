import {NextResponse} from 'next/server';
import {ZodError} from 'zod';
import {AppError} from '../domain/rules.ts';
import {appUrl,requireActor} from './auth.ts';
import {readLimitedText} from './request-body.ts';
function requireSameOrigin(request:Request){
 const origin=request.headers.get('origin');
 if(!origin||origin!==appUrl().origin)throw new AppError('Request origin is not allowed.',403);
}
export async function readReportFilters(request:Request){
 requireSameOrigin(request);
 const mediaType=request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase();
 if(mediaType!=='application/x-www-form-urlencoded')throw new AppError('Send URL-encoded report filters.',415);
 const form=new URLSearchParams(await readLimitedText(request));
 const filters=form.get('filters');
 if(typeof filters!=='string')throw new AppError('Report filters are missing.');
 return new URLSearchParams(filters);
}
export async function readBody(request:Request){
 requireSameOrigin(request);
 if(request.headers.get('content-type')?.split(';',1)[0]?.trim().toLowerCase()!=='application/json')throw new AppError('Send JSON data.',415);
 const text=await readLimitedText(request);
 try{return JSON.parse(text);}catch{throw new AppError('Request body is not valid JSON.');}
}
export async function endpoint(fn:()=>Promise<unknown>){try{return NextResponse.json(await fn(),{headers:{'Cache-Control':'no-store'}});}catch(error){if(error instanceof AppError)return NextResponse.json({error:error.message},{status:error.status});if(error instanceof ZodError)return NextResponse.json({error:error.issues[0]?.message||'Check the submitted values.'},{status:400});if(error&&typeof error==='object'&&'code' in error&&error.code==='23505')return NextResponse.json({error:'This record already exists. Check the name, code or assignment.'},{status:409});console.error('Portal request failed:',error instanceof Error?error.message:'Unknown error');return NextResponse.json({error:'The request could not be completed. Please try again.'},{status:500});}}
export {requireActor};
