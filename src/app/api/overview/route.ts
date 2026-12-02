import {endpoint,requireActor} from '@/server/http';
import {managementOverview} from '@/server/reports';
export async function GET(){return endpoint(async()=>managementOverview(await requireActor()))}
