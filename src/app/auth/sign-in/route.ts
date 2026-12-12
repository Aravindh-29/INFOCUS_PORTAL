import {NextResponse} from 'next/server';
import {beginSignIn} from '../../../server/entra';
import {AppError} from '../../../domain/rules';
export async function GET(){try{return NextResponse.redirect(await beginSignIn(),{headers:{'Cache-Control':'no-store'}});}catch(e){return NextResponse.json({error:e instanceof AppError?e.message:'Microsoft sign-in is temporarily unavailable.'},{status:e instanceof AppError?e.status:503,headers:{'Cache-Control':'no-store'}})}}
