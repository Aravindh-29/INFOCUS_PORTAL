export const setupAdminEmail='admin@infocus.local';
export function loginEmail(value:string){const name=value.trim().toLowerCase();return name==='admin'?setupAdminEmail:name;}
export function localLoginAllowed(mode:string|undefined,url:URL,ssoEnabled:boolean){
 if(ssoEnabled)return false;
 const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
 return (mode==='local'&&loopback)||(mode==='bootstrap'&&(loopback||url.protocol==='https:'));
}
export function localAccountAllowed(mode:string|undefined,email:string,roles:string[]){
 return mode!=='bootstrap'||(email.toLowerCase()===setupAdminEmail&&roles.includes('Admin'));
}
