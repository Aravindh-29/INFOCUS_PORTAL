// A slower response must never replace data from a newer refresh or mutation.
export function createLatestLoader<T>(load:()=>Promise<T>,apply:(value:T)=>void){
 let version=0;
 return {
  invalidate(){version++},
  async refresh(){
   const request=++version;
   try{const value=await load();if(request===version)apply(value)}
   catch(error){if(request===version)throw error}
  },
 };
}
