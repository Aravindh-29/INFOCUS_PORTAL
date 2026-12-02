import {requireActor,readReportFilters,endpoint} from '@/server/http';
import {downloadWorkbook} from '@/server/export';
export const runtime='nodejs';
async function download(request:Request){
 try{
  const actor=await requireActor();
  const filters=request.method==='POST'?await readReportFilters(request):new URL(request.url).searchParams;
  return await downloadWorkbook(actor,filters,request.signal);
 }catch(error){
  return endpoint(async()=>{throw error});
 }
}
export {download as GET,download as POST};
