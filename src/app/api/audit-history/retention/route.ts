import {getAuditRetention, saveAuditRetention} from '@/server/audit-retention';
import {endpoint, readBody, requireActor} from '@/server/http';

export const runtime = 'nodejs';

export async function GET() {
  return endpoint(async () => getAuditRetention(await requireActor()));
}

export async function POST(request: Request) {
  return endpoint(async () => saveAuditRetention(await requireActor(), await readBody(request)));
}
