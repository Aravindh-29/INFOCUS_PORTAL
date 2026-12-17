import {auditHistory} from '@/server/audit-history';
import {endpoint, requireActor} from '@/server/http';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  return endpoint(async () => auditHistory(await requireActor(), new URL(request.url).searchParams));
}
