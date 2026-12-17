export function bootstrapPassword(value:string|undefined){
 if(!value || value.trim().length<12 || value.length>200 || value.startsWith('REPLACE_')){
  throw Error('Set BOOTSTRAP_ADMIN_PASSWORD to a unique password of 12–200 characters before creating the setup Admin.');
 }
 return value;
}
