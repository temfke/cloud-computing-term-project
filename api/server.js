// Entry point on Azure App Service. Settings come from app settings; NOTIFY_KEY is
// a Key Vault reference that the platform resolves (never a plain value).
import { createApp } from './app.js';
import { createTokenVerifier } from './auth.js';
import * as db from './db.js';
import * as storage from './storage.js';

const env = process.env;
for (const name of ['TENANT_ID', 'API_CLIENT_ID', 'API_SCOPE', 'COSMOS_ENDPOINT', 'PHOTOS_BUCKET', 'AWS_ROLE_ARN']) {
  if (!env[name]) throw new Error(`Missing app setting ${name}`);
}
if (!env.NOTIFY_KEY || env.NOTIFY_KEY.startsWith('@Microsoft.KeyVault')) {
  console.error('NOTIFY_KEY is not resolved from Key Vault; the Lambda notification will be refused.');
}

const app = createApp({
  db,
  storage,
  verifyToken: createTokenVerifier({ tenantId: env.TENANT_ID, audience: env.API_CLIENT_ID, scope: env.API_SCOPE }),
  notifyKey: env.NOTIFY_KEY,
  allowedOrigins: (env.ALLOWED_ORIGINS ?? '').split(',').filter(Boolean),
});

const port = Number(env.PORT) || 8080;
app.listen(port, () => {
  console.log(`API listening on ${port}`);
  storage.selfTest();
});
