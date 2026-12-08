// Calls to our API on Azure App Service. Every call carries the Entra ID access token.
import { getToken } from './auth.js';

function apiUrl(path) {
  return window.APP_CONFIG.apiBaseUrl.replace(/\/$/, '') + path;
}

async function callApi(path, { method = 'GET', body } = {}) {
  const headers = { Authorization: `Bearer ${await getToken()}` };
  if (body) headers['Content-Type'] = 'application/json';

  const res = await fetch(apiUrl(path), {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path}: HTTP ${res.status}`);
  return res.status === 204 ? null : res.json();
}

// -> [{ id, fileName, status: 'processing' | 'ready', createdAt, thumbnailUrl?, originalUrl? }]
// The URLs are short-lived presigned links to the private S3 bucket.
export function listPhotos() {
  return callApi('/api/photos');
}

// Registers the photo in the database. -> { id, uploadUrl } (presigned S3 PUT, short-lived)
export function createUpload(file) {
  return callApi('/api/photos', {
    method: 'POST',
    body: { fileName: file.name, contentType: file.type, size: file.size },
  });
}

// The browser sends the file straight to the private S3 bucket; the API never
// handles file bytes. The S3 upload event then triggers the thumbnail Lambda.
export async function uploadToStorage(uploadUrl, file) {
  const res = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  });
  if (!res.ok) throw new Error(`S3 upload: HTTP ${res.status}`);
}
