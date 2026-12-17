import {z} from 'zod';
import type {PoolClient} from 'pg';
import {transaction} from './db.ts';
import {AppError,hr,validDate,type Actor} from '../domain/rules.ts';
import {localToday} from '../domain/policy.ts';
import {effortReportFilters} from '../domain/effort-report-filters.ts';

export type TrendUnit='day'|'month'|'year';

function selectedIds(params:URLSearchParams,key:string){
 const ids=params.getAll(key).flatMap(value=>value.split(',')).filter(Boolean).map(id=>z.uuid().parse(id).toLowerCase());
 return ids.length?[...new Set(ids)]:null;
}
function checkedDate(date:string){
 if(date.startsWith('0000'))throw new AppError('Enter a valid calendar year.');
 return validDate(date);
}
async function reportSettings(client:PoolClient,params:URLSearchParams){
 const missingDates=!params.get('from')||!params.get('to');
 const today=missingDates?localToday((await client.query('SELECT timezone FROM work_policies WHERE id=1')).rows[0].timezone):'';
 const from=checkedDate(params.get('from')||today.slice(0,7)+'-01'),to=checkedDate(params.get('to')||today);
 if(from>to)throw new AppError('The end date must be on or after the start date.');
 const source=params.get('source')||null;
 if(source&&source!=='november-2026')throw new AppError('Invalid data source.');
 const company=params.get('company')||null;
 if(company)z.uuid().parse(company);
 const employees=selectedIds(params,'employee'),projects=selectedIds(params,'project');
 const days=1+(Date.parse(to)-Date.parse(from))/86400000;
 const trendUnit:TrendUnit=days<=62?'day':days<=1096?'month':'year';
 const effortFilters=effortReportFilters(params);
 return {from,to,source,trendUnit,effortFilters,values:[from,to,employees,projects,company,source]};
}
export type Settings=Awaited<ReturnType<typeof reportSettings>>;

export function withSnapshot<T>(actor:Actor,params:URLSearchParams,fn:(client:PoolClient,settings:Settings)=>Promise<T>){
 if(!hr(actor))throw new AppError('HR or Administrator access is required.',403);
 return transaction(async client=>{
  await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
  return fn(client,await reportSettings(client,params));
 });
}
export function positiveInt(params:URLSearchParams,key:string,fallback:number,maximum:number){
 const value=params.get(key);
 if(value===null)return fallback;
 const number=Number(value);
 if(!Number.isSafeInteger(number)||number<1||number>maximum)throw new AppError('Invalid '+key+'.');
 return number;
}

export function trendDates({from,to,trendUnit}:Settings){
 const dates:string[]=[];
 const cursor=new Date(from+'T00:00:00Z'),end=new Date(to+'T00:00:00Z');
 if(trendUnit!=='day')cursor.setUTCDate(1);
 if(trendUnit==='year')cursor.setUTCMonth(0);
 while(cursor<=end){
  dates.push(cursor.toISOString().slice(0,10));
  if(trendUnit==='day')cursor.setUTCDate(cursor.getUTCDate()+1);
  else if(trendUnit==='month')cursor.setUTCMonth(cursor.getUTCMonth()+1);
  else cursor.setUTCFullYear(cursor.getUTCFullYear()+1);
 }
 return dates;
}

export async function* reportBatches<T>(client:PoolClient,sql:string,values:unknown[]){
 await client.query('DECLARE workforce_report NO SCROLL CURSOR FOR '+sql,values);
 try{
  while(true){
   const {rows}=await client.query<T & Record<string,unknown>>('FETCH FORWARD 1000 FROM workforce_report');
   if(rows.length)yield rows;
   if(rows.length<1000)break;
  }
 }finally{await client.query('CLOSE workforce_report')}
}
