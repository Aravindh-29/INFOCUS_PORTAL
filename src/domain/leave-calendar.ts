type CalendarLeave={starts_on:string;ends_on:string;status:string};

/** Keep this month when it has leave; otherwise reveal the nearest future request. */
export function initialLeaveDate(leaves:CalendarLeave[],today:string){
 const active=leaves.filter(l=>['Approved','Pending'].includes(l.status));
 const month=today.slice(0,7);
 if(active.some(l=>l.starts_on.slice(0,7)<=month&&l.ends_on.slice(0,7)>=month))return today;
 return active.filter(l=>l.starts_on.slice(0,10)>today).map(l=>l.starts_on.slice(0,10)).sort()[0]||today;
}
