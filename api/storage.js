// Presigned links to the PRIVATE S3 bucket on AWS.
// Keyless cross-cloud access: the App Service managed identity gets an Entra ID
// token, AWS STS exchanges it for short-lived credentials (AssumeRoleWithWebIdentity).
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { fromWebToken } from '@aws-sdk/credential-providers';
import { ManagedIdentityCredential } from '@azure/identity';

const { PHOTOS_BUCKET, AWS_ROLE_ARN, AWS_TOKEN_SCOPE, AWS_IDENTITY_CLIENT_ID } = process.env;
const REFRESH_MARGIN_MS = 10 * 60 * 1000;

// The user-assigned identity made for AWS (its client id is the token's azp).
const azureIdentity = new ManagedIdentityCredential({ clientId: AWS_IDENTITY_CLIENT_ID });
let cached;

async function awsCredentials() {
  if (cached && cached.expiration.getTime() - Date.now() > REFRESH_MARGIN_MS) return cached;
  const { token } = await azureIdentity.getToken(AWS_TOKEN_SCOPE);
  cached = await fromWebToken({
    roleArn: AWS_ROLE_ARN,
    webIdentityToken: token,
    roleSessionName: 'ccproj-api',
    durationSeconds: 3600,
  })();
  return cached;
}

const s3 = new S3Client({ credentials: awsCredentials });

// Non-secret claims of a JWT (never log the token itself: it is a credential).
function describeToken(token) {
  const [header, payload] = token.split('.').slice(0, 2).map((part) => JSON.parse(Buffer.from(part, 'base64url')));
  return {
    alg: header.alg,
    kid: header.kid,
    typ: header.typ,
    nonce: 'nonce' in header,
    ver: payload.ver,
    iss: payload.iss,
    aud: payload.aud,
    azp: payload.azp,
    sub: payload.sub,
    tid: payload.tid,
  };
}

// Is the token signed by a key the tenant publishes (what AWS will check)?
async function checkSignature(token, issuer) {
  const { createRemoteJWKSet, jwtVerify } = await import('jose');
  const tenant = issuer.split('/')[3];
  const jwks = createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${tenant}/discovery/v2.0/keys`));
  try {
    await jwtVerify(token, jwks, { issuer });
    return 'signature verifies against the published tenant keys';
  } catch (err) {
    return `signature check failed: ${err.code ?? err.name}: ${err.message}`;
  }
}

// Run at startup: shows in the logs whether the keyless Azure -> AWS exchange works.
export async function selfTest() {
  try {
    const { token } = await azureIdentity.getToken(AWS_TOKEN_SCOPE);
    const claims = describeToken(token);
    console.log('federation token claims', JSON.stringify(claims));
    console.log('federation', await checkSignature(token, claims.iss));
    const creds = await awsCredentials();
    console.log(`federation OK: AWS credentials until ${creds.expiration.toISOString()}`);
  } catch (err) {
    console.error(`federation FAILED: ${err.name}: ${err.message}`);
  }
}

export const originalKey = (userId, photoId) => `originals/${userId}/${photoId}`;

// Upload link: valid 5 minutes, only for this key and content type.
export function uploadUrl(key, contentType) {
  return getSignedUrl(s3, new PutObjectCommand({ Bucket: PHOTOS_BUCKET, Key: key, ContentType: contentType }), {
    expiresIn: 300,
  });
}

// View link: valid 15 minutes.
export function viewUrl(key) {
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: PHOTOS_BUCKET, Key: key }), { expiresIn: 900 });
}
