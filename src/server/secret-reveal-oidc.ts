import {randomBytes} from 'node:crypto';
import {cookies} from 'next/headers';
import * as oidc from 'openid-client';
import {AppError, requireAdmin, type Actor} from '../domain/rules.ts';
import {appUrl, cookieName, digest, requireActor} from './auth.ts';
import {readVerifiedClientSecret, revealConnectionInput} from './azure-access.ts';
import {pool, transaction} from './db.ts';
import {microsoftOidcConfig} from './entra.ts';
import {connection} from './entra-settings.ts';
import {verifyEntraAccount} from './entra-verification.ts';
import {storeMicrosoftRevealGrant, takeMicrosoftRevealGrant, verifiedRevealObjectId} from './secret-reveal-grants.ts';

export const revealStatePrefix = 'azure-reveal.';
const proofCookie = 'infocus_azure_reveal';
const proofPath = '/api/azure';

async function sessionHash() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token || token.length > 200) throw new AppError('Sign in again to verify this request.', 401);
  return digest(token);
}

function savedConnection(tenant: string, client: string) {
  const settings = connection();
  if (!settings) throw new AppError('Save the Azure connection before verifying with Microsoft.', 404);
  if (settings.tenant !== tenant || settings.client !== client) {
    throw new AppError('The Azure connection changed. Refresh the page and try again.', 409);
  }
  return settings;
}

export async function beginMicrosoftReveal(actor: Actor, input: unknown) {
  requireAdmin(actor);
  const {tenant, client} = revealConnectionInput.parse(input);
  const settings = savedConnection(tenant, client);
  const session = await sessionHash();
  const config = await microsoftOidcConfig(settings);
  const state = revealStatePrefix + oidc.randomState();
  const nonce = oidc.randomNonce();
  const verifier = oidc.randomPKCECodeVerifier();
  const url = oidc.buildAuthorizationUrl(config, {
    scope: 'openid profile', redirect_uri: new URL('/auth/callback', appUrl()).href,
    response_type: 'code', state, nonce, code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    code_challenge_method: 'S256', prompt: 'login', max_age: '0',
    claims: JSON.stringify({id_token: {auth_time: {essential: true}}}),
  });
  const attempt = await pool.query(`
    INSERT INTO azure_secret_reveal_attempts(session_hash,state_hash,tenant_id,client_id,verifier,nonce,expires_at)
    SELECT s.token_hash,$2,$3,$4,$5,$6,now()+interval '5 minutes' FROM sessions s
    JOIN employees viewer ON viewer.id=s.employee_id
    WHERE s.token_hash=$1 AND viewer.id=$7 AND s.expires_at>now()
      AND viewer.employment_status='Active' AND 'Admin'=ANY(viewer.roles)
      AND EXISTS (SELECT 1 FROM employees verifier WHERE verifier.tenant_id=$3 AND verifier.auth_source='entra'
        AND verifier.employment_status='Active' AND 'Admin'=ANY(verifier.roles)
        AND (viewer.auth_source='local' OR verifier.id=viewer.id))
    ON CONFLICT (session_hash) DO UPDATE SET state_hash=excluded.state_hash,tenant_id=excluded.tenant_id,
      client_id=excluded.client_id,verifier=excluded.verifier,nonce=excluded.nonce,
      created_at=now(),expires_at=excluded.expires_at`, [session, digest(state), tenant, client, verifier, nonce, actor.id]);
  if (!attempt.rowCount) throw new AppError('Microsoft verification requires an active Microsoft portal administrator for this connection.', 403);
  return {url: url.href};
}

export async function finishMicrosoftReveal(request: Request) {
  const actor = await requireActor();
  requireAdmin(actor);
  const session = await sessionHash();
  const callback = new URL('/auth/callback', appUrl());
  callback.search = new URL(request.url).search;
  const state = callback.searchParams.get('state');
  if (!state?.startsWith(revealStatePrefix) || state.length > 512) throw new AppError('Invalid verification request.', 403);
  // Claim the one-time challenge before contacting Microsoft. Its PKCE verifier
  // is available only to the same portal session that initiated the challenge.
  const result = await pool.query(`
    DELETE FROM azure_secret_reveal_attempts
    WHERE state_hash=$1 AND session_hash=$2 AND expires_at>now()
    RETURNING tenant_id, client_id, created_at, verifier, nonce`, [digest(state), session]);
  const attempt = result.rows[0];
  if (!attempt) throw new AppError('Microsoft verification expired. Please start again.', 403);
  const settings = savedConnection(attempt.tenant_id, attempt.client_id);
  const config = await microsoftOidcConfig(settings);
  oidc.enableNonRepudiationChecks(config);
  const tokens = await oidc.authorizationCodeGrant(config, callback, {
    expectedState: state, expectedNonce: attempt.nonce, pkceCodeVerifier: attempt.verifier, maxAge: 0,
  });
  const objectId = verifiedRevealObjectId(tokens.claims(), settings.tenant, attempt.created_at);
  if (!await verifyEntraAccount(settings, objectId)) throw new AppError('An enabled Microsoft member account is required.', 403);
  const proof = randomBytes(32).toString('base64url');
  await transaction(db => storeMicrosoftRevealGrant(db, {
    actorId: actor.id, sessionHash: session, tenant: settings.tenant, client: settings.client,
  }, objectId, digest(proof)));
  (await cookies()).set(proofCookie, proof, {
    httpOnly: true, secure: appUrl().protocol === 'https:', sameSite: 'strict', path: proofPath, maxAge: 60,
  });
}

export async function revealWithMicrosoft(actor: Actor, input: unknown) {
  requireAdmin(actor);
  const {tenant, client} = revealConnectionInput.parse(input);
  const session = await sessionHash();
  const jar = await cookies();
  const proof = jar.get(proofCookie)?.value;
  if (!proof || proof.length !== 43) throw new AppError('Verify with Microsoft before revealing the client secret.', 403);
  const result = await transaction(async db => {
    const verifiedBy = await takeMicrosoftRevealGrant(db, {actorId: actor.id, sessionHash: session, tenant, client}, digest(proof));
    return readVerifiedClientSecret(db, actor, {tenant, client}, {method: 'microsoft', verifiedBy});
  });
  jar.delete({name: proofCookie, path: proofPath});
  return result;
}
