// Portal navigation lives at / with query-string filters. Never accept another
// origin, an authentication route, or an API endpoint as a post-login target.
export function safeAuthReturn(value:unknown):string {
 if(typeof value!=='string'||value.length>24000||!value.startsWith('/')||value.startsWith('//')||/[\\\u0000-\u001f\u007f]/.test(value))return '/';
 try{const url=new URL(value,'https://portal.invalid');return url.origin==='https://portal.invalid'&&url.pathname==='/'?url.pathname+url.search+url.hash:'/';}catch{return '/';}
}
