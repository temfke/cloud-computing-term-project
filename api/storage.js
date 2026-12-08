// Presigned links to the PRIVATE S3 bucket on AWS.
// Keyless cross-cloud access: the App Service managed identity gets an Entra ID
// token, AWS STS exchanges it for short-lived credentials (AssumeRoleWithWebIdentity).
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { fromWebToken } from '@aws-sdk/credential-providers';
import { ManagedIdentityCredential } from '@azure/identity';

const { PHOTOS_BUCKET, AWS_ROLE_ARN, AWS_TOKEN_SCOPE } = process.env;
const REFRESH_MARGIN_MS = 10 * 60 * 1000;

const azureIdentity = new ManagedIdentityCredential();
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
  return { alg: header.alg, ver: payload.ver, iss: payload.iss, aud: payload.aud, sub: payload.sub, tid: payload.tid };
}

// Run at startup: shows in the logs whether the keyless Azure -> AWS exchange works.
export async function selfTest() {
  try {
    const { token } = await azureIdentity.getToken(AWS_TOKEN_SCOPE);
    console.log('federation token claims', JSON.stringify(describeToken(token)));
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
