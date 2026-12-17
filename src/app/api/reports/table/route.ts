import {endpoint,readReportFilters,requireActor} from '@/server/http';
import {tableRecords} from '@/server/table-report';

export const runtime='nodejs';
export async function POST(request:Request){
 return endpoint(async()=>tableRecords(await requireActor(),await readReportFilters(request)));
}
