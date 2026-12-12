import {createHash} from 'node:crypto';
// Independent browser binding for each open Microsoft account chooser.
export function oidcCookieName(state:string){
 return 'infocus_oidc_'+createHash('sha256').update(state).digest('hex').slice(0,32);
}
