import {NextResponse} from 'next/server';
import {finishSignIn} from '../../../server/entra';
import {appUrl} from '../../../server/auth';
import {AppError} from '../../../domain/rules';
export async function GET(request:Request){try{await finishSignIn(request);return NextResponse.redirect(new URL('/',appUrl()));}catch(e){return NextResponse.json({error:e instanceof AppError?e.message:'Microsoft sign-in failed. Start a new sign-in attempt.'},{status:e instanceof AppError?e.status:401,headers:{'Cache-Control':'no-store'}})}}
