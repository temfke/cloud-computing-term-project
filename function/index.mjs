// Triggered by S3 "ObjectCreated" on originals/<userId>/<photoId>.
// Writes thumbnails/<userId>/<photoId>.jpg, then calls the Azure API's internal
// endpoint with the shared key from AWS Secrets Manager.
// The AWS SDK v3 is part of the Lambda Node.js runtime, so it is not bundled.
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import sharp from 'sharp';
import { parseKey, MAX_BYTES } from './lib.mjs';

const s3 = new S3Client({});
const secrets = new SecretsManagerClient({});
let notifyKey; // cached for the life of the Lambda container

async function getNotifyKey() {
  if (!notifyKey) {
    const res = await secrets.send(new GetSecretValueCommand({ SecretId: process.env.NOTIFY_SECRET_ARN }));
    notifyKey = res.SecretString;
  }
  return notifyKey;
}

async function makeThumbnail(bucket, key) {
  const obj = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (obj.ContentLength > MAX_BYTES) throw new Error(`${key} is too large (${obj.ContentLength} bytes)`);
  const input = Buffer.from(await obj.Body.transformToByteArray());
  return sharp(input)
    .rotate() // respect the camera's EXIF orientation
    .resize(320, 320, { fit: 'cover' })
    .jpeg({ quality: 80 })
    .toBuffer();
}

async function notifyApi(userId, photoId, thumbnailKey) {
  const url = `${process.env.API_URL}/api/internal/photos/${userId}/${photoId}/ready`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-notify-key': await getNotifyKey() },
    body: JSON.stringify({ thumbnailKey }),
    signal: AbortSignal.timeout(45_000), // the free App Service may need a cold start
  });
  if (!res.ok) throw new Error(`API notify failed: HTTP ${res.status}`);
}

export async function handler(event) {
  for (const record of event.Records ?? []) {
    const bucket = record.s3.bucket.name;
    const key = decodeURIComponent(record.s3.object.key.replace(/\+/g, ' '));
    const parsed = parseKey(key);
    if (!parsed) {
      console.warn('Ignoring unexpected key', key);
      continue;
    }

    const thumbnail = await makeThumbnail(bucket, key);
    const thumbnailKey = `thumbnails/${parsed.userId}/${parsed.photoId}.jpg`;
    await s3.send(new PutObjectCommand({
      Bucket: bucket,
      Key: thumbnailKey,
      Body: thumbnail,
      ContentType: 'image/jpeg',
    }));
    await notifyApi(parsed.userId, parsed.photoId, thumbnailKey);
    console.log(JSON.stringify({ msg: 'thumbnail ready', key, thumbnailKey, bytes: thumbnail.length }));
  }
}
