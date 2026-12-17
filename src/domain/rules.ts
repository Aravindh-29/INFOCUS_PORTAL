export const applicationRoles=['Employee','Approver','HR','Admin'] as const;
export type Role=typeof applicationRoles[number];
export type Actor={id:string;display_name:string;email:string;department:string;job_title:string;location:string;roles:Role[];password_change_required?:boolean};
export class AppError extends Error{status:number;constructor(message:string,status=400){super(message);this.status=status;}}
export const admin=(actor:Actor)=>actor.roles.includes('Admin');
export const hr=(actor:Actor)=>admin(actor)||actor.roles.includes('HR');
export const canApprove=(actor:Actor)=>actor.roles.some(r=>['Approver','HR','Admin'].includes(r));
export function requireAdmin(actor:Actor){if(!admin(actor))throw new AppError('Administrator access is required.',403);}
export function requireReview(actor:Actor){if(!canApprove(actor))throw new AppError('Approval permission is required.',403);}
export function ownOrHR(actor:Actor,id:string){if(actor.id!==id&&!hr(actor))throw new AppError('You cannot access this employee’s records.',403);}
export function validDate(value:string){const d=new Date(value+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==value)throw new AppError('Enter a valid date.');return value;}
export function weekDates(start:string){validDate(start);const first=new Date(start+'T00:00:00Z');if(first.getUTCDay()!==1)throw new AppError('The week must start on Monday.');return Array.from({length:7},(_,i)=>new Date(first.getTime()+i*86400000).toISOString().slice(0,10));}
export function workingDates(start:string,end:string,holidays:string[]=[],workingDays:number[]=[1,2,3,4,5]){validDate(start);validDate(end);if(start>end)throw new AppError('End date must be on or after start date.');if(+new Date(end)-+new Date(start)>366*86400000)throw new AppError('Choose a range of one year or less.');const result:string[]=[];for(let t=+new Date(start+'T00:00:00Z');t<=+new Date(end+'T00:00:00Z');t+=86400000){const date=new Date(t),key=date.toISOString().slice(0,10);if(workingDays.includes(date.getUTCDay())&&!holidays.includes(key))result.push(key);}return result;}
export function mondayOf(date=new Date()){const d=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()));d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d.toISOString().slice(0,10);}
export const recognisedRoles=(roles:unknown):Role[]=>Array.isArray(roles)?[...new Set(roles.filter((r):r is string=>typeof r==='string').map(r=>r.replace(/^Portal\./,'')).filter((r):r is Role=>['Employee','Approver','HR','Admin'].includes(r)))]:[];

