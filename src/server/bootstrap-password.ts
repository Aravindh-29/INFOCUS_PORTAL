export const defaultBootstrapPassword='Admin@123';
export function bootstrapPassword(value:string|undefined){
 const password=value||defaultBootstrapPassword;
 if(password.startsWith('REPLACE_')||password.length<8||password.length>200)throw Error('Use an initial Admin password of 8–200 characters.');
 return {password,mustChange:password===defaultBootstrapPassword};
}
