// Validates Microsoft Entra ID access tokens sent by the front end.
// Checks: signature (tenant signing keys), issuer, audience, expiry/not-before,
// tenant, and the delegated scope. Anything else is rejected.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { timingSafeEqual } from 'node:crypto';

export function createTokenVerifier({ tenantId, audience, scope, keySet }) {
  const issuer = `https://login.microsoftonline.com/${tenantId}/v2.0`;
  const keys = keySet
    ?? createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`));

  return async function verify(token) {
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience,
      algorithms: ['RS256'],
      clockTolerance: 60,
      requiredClaims: ['exp', 'oid', 'tid'],
    });
    if (payload.tid !== tenantId) throw new Error('wrong tenant');
    const scopes = typeof payload.scp === 'string' ? payload.scp.split(' ') : [];
    if (!scopes.includes(scope)) throw new Error('missing scope');
    return { userId: payload.oid, name: payload.name ?? '' };
  };
}

// Express middleware: req.user = { userId, name } or 401.
export function requireUser(verify) {
  return async (req, res, next) => {
    const match = /^Bearer (.+)$/.exec(req.get('authorization') ?? '');
    if (!match) return res.status(401).json({ error: 'missing bearer token' });
    try {
      req.user = await verify(match[1]);
      return next();
    } catch {
      return res.status(401).json({ error: 'invalid token' });
    }
  };
}

// Constant-time comparison for the Lambda's shared key.
export function keysMatch(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string' || expected.length < 32) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
