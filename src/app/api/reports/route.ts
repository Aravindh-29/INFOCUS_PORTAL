import {endpoint,requireActor,readReportFilters} from '@/server/http';
import {reports} from '@/server/reports';
import {leaveReports} from '@/server/leave-reports';
async function load(request:Request){return endpoint(async()=>{
 const actor=await requireActor(),params=request.method==='POST'?await readReportFilters(request):new URL(request.url).searchParams;
 return params.get('kind')==='leave'?leaveReports(actor,params):reports(actor,params,{paginated:true});
})}
export {load as GET,load as POST};
