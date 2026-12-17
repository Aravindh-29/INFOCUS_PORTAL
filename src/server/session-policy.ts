export function boundedSeconds(value:string|undefined,fallback:number,min:number,max:number){
 const parsed=Number(value);
 return value&&Number.isFinite(parsed)&&parsed>=min&&parsed<=max?Math.floor(parsed):fallback;
}
// Used to decide whether directory verification is due. Session expiry itself
// is enforced by sessions.expires_at and the browser cookie, never this timer.
export function freshSession(createdAt:Date|string|null|undefined,maxAgeSeconds:number,now=Date.now()){
 if(!createdAt)return false;
 const age=now-new Date(createdAt).getTime();
 return Number.isFinite(age)&&age>=0&&age<=maxAgeSeconds*1000;
}
