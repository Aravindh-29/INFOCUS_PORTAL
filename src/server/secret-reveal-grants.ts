import type {PoolClient} from 'pg';
import {AppError} from '../domain/rules.ts';

export type RevealBinding = {
  actorId: string;
  sessionHash: string;
  tenant: string;
  client: string;
};

type RevealClaims = {tid?: unknown; oid?: unknown; auth_time?: unknown};
const objectIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function verifiedRevealObjectId(claims: RevealClaims | undefined, tenant: string, startedAt: Date, now = Date.now()) {
  const authTime = claims?.auth_time;
  const nowSeconds = Math.floor(now / 1000);
  if (typeof claims?.tid !== 'string' || claims.tid.toLowerCase() !== tenant ||
      typeof claims.oid !== 'string' || !objectIdPattern.test(claims.oid) ||
      typeof authTime !== 'number' || !Number.isSafeInteger(authTime) ||
      authTime < Math.floor(startedAt.getTime() / 1000) - 5 ||
      authTime < nowSeconds - 60 || authTime > nowSeconds + 60) {
    throw new AppError('Fresh Microsoft administrator verification is required.', 403);
  }
  return claims.oid.toLowerCase();
}

// Both identities must still have Admin access when the secret is read. A
// Microsoft session can only be confirmed by that same Microsoft identity.
async function activeVerifier(db: PoolClient, binding: RevealBinding, objectId: string): Promise<string> {
  const result = await db.query(`
    SELECT verifier.id FROM sessions s
    JOIN employees viewer ON viewer.id=s.employee_id
    JOIN employees verifier ON verifier.tenant_id=$3 AND verifier.entra_object_id=$4
    WHERE s.token_hash=$1 AND viewer.id=$2 AND s.expires_at>now()
      AND viewer.employment_status='Active' AND 'Admin'=ANY(viewer.roles)
      AND verifier.employment_status='Active' AND 'Admin'=ANY(verifier.roles)
      AND verifier.auth_source='entra' AND (viewer.auth_source='local' OR viewer.id=verifier.id)
    FOR SHARE OF s, viewer, verifier`, [binding.sessionHash, binding.actorId, binding.tenant, objectId]);
  if (!result.rowCount) throw new AppError('An active Microsoft portal administrator must verify this request.', 403);
  return result.rows[0].id;
}

export async function storeMicrosoftRevealGrant(db: PoolClient, binding: RevealBinding, objectId: string, proofHash: string) {
  await activeVerifier(db, binding, objectId);
  await db.query(`
    INSERT INTO azure_secret_reveal_grants(session_hash,tenant_id,client_id,object_id,proof_hash,expires_at)
    VALUES ($1,$2,$3,$4,$5,now()+interval '60 seconds')
    ON CONFLICT (session_hash) DO UPDATE SET tenant_id=excluded.tenant_id,client_id=excluded.client_id,
      object_id=excluded.object_id,proof_hash=excluded.proof_hash,expires_at=excluded.expires_at`,
    [binding.sessionHash, binding.tenant, binding.client, objectId, proofHash]);
}

export async function takeMicrosoftRevealGrant(db: PoolClient, binding: RevealBinding, proofHash: string): Promise<string> {
  const grant = await db.query(`
    DELETE FROM azure_secret_reveal_grants g USING sessions s
    WHERE g.session_hash=$1 AND g.tenant_id=$2 AND g.client_id=$3 AND g.proof_hash=$4
      AND g.expires_at>now() AND s.token_hash=g.session_hash AND s.employee_id=$5
    RETURNING g.object_id`, [binding.sessionHash, binding.tenant, binding.client, proofHash, binding.actorId]);
  if (!grant.rowCount) throw new AppError('Microsoft verification expired. Please verify again.', 403);
  return activeVerifier(db, binding, grant.rows[0].object_id);
}
