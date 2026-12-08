import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from 'jose';
import { createTokenVerifier, keysMatch } from '../auth.js';

const tenantId = '11111111-1111-1111-1111-111111111111';
const audience = '22222222-2222-2222-2222-222222222222';
const scope = 'Photos.ReadWrite';
const issuer = `https://login.microsoftonline.com/${tenantId}/v2.0`;

const good = await generateKeyPair('RS256');
const evil = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(good.publicKey)), kid: 'k1', alg: 'RS256' };
const verify = createTokenVerifier({ tenantId, audience, scope, keySet: createLocalJWKSet({ keys: [jwk] }) });

function token(claims = {}, { key = good.privateKey, exp = '10m' } = {}) {
  return new SignJWT({ oid: 'user-1', tid: tenantId, scp: scope, name: 'Test User', ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(claims.iss ?? issuer)
    .setAudience(claims.aud ?? audience)
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(key);
}

test('accepts a valid token and returns the user', async () => {
  assert.deepEqual(await verify(await token()), { userId: 'user-1', name: 'Test User' });
});

test('rejects a token signed with another key', async () => {
  await assert.rejects(verify(await token({}, { key: evil.privateKey })));
});

test('rejects wrong issuer, audience and tenant', async () => {
  await assert.rejects(verify(await token({ iss: 'https://login.microsoftonline.com/other/v2.0' })));
  await assert.rejects(verify(await token({ aud: 'someone-else' })));
  await assert.rejects(verify(await token({ tid: 'other-tenant' })), /wrong tenant/);
});

test('rejects an expired token', async () => {
  const past = Math.floor(Date.now() / 1000) - 3600;
  await assert.rejects(verify(await token({}, { exp: past })));
});

test('rejects a token without the API scope', async () => {
  await assert.rejects(verify(await token({ scp: 'User.Read' })), /missing scope/);
  await assert.rejects(verify(await token({ scp: undefined })), /missing scope/);
});

test('rejects garbage', async () => {
  await assert.rejects(verify('not-a-jwt'));
});

test('shared key comparison', () => {
  const key = 'k'.repeat(48);
  assert.equal(keysMatch(key, key), true);
  assert.equal(keysMatch('k'.repeat(47), key), false);
  assert.equal(keysMatch(undefined, key), false);
  assert.equal(keysMatch('short', 'short'), false); // unresolved/too-short secret never matches
});
