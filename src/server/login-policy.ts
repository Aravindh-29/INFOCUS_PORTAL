import {setupAdminEmail} from '../domain/setup-admin.ts';
export {setupAdminEmail};
export function loginEmail(value:string){const name=value.trim().toLowerCase();return name===(process.env.BOOTSTRAP_ADMIN_USERNAME||'admin').trim().toLowerCase()?setupAdminEmail:name;}
export function localLoginAllowed(mode:string|undefined,url:URL,ssoEnabled:boolean,allowHttp=false){
 if(ssoEnabled)return false;
 const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
 return (mode==='local'&&loopback)||(mode==='bootstrap'&&(loopback||url.protocol==='https:'||(allowHttp&&url.protocol==='http:')));
}
export function localIdentifierAllowed(mode:string|undefined,email:string){
 return mode!=='bootstrap'||email.toLowerCase()===setupAdminEmail;
}
export function localAccountAllowed(mode:string|undefined,email:string,roles:string[]){
 return localIdentifierAllowed(mode,email)&&(mode!=='bootstrap'||roles.includes('Admin'));
}
