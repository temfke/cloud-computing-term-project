import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, validateUpload } from '../app.js';

const USER = '11111111-2222-3333-4444-555555555555';
const NOTIFY_KEY = 'n'.repeat(48);
const ORIGIN = 'https://gallery.example';

// In-memory fakes for Cosmos DB and S3.
const docs = [];
const db = {
  listPhotos: async (userId) => docs.filter((d) => d.userId === userId),
  createPhoto: async (doc) => { docs.push(doc); return doc; },
  markReady: async (userId, id, thumbnailKey) => {
    const doc = docs.find((d) => d.userId === userId && d.id === id);
    if (!doc) return false;
    Object.assign(doc, { status: 'ready', thumbnailKey });
    return true;
  },
};
const storage = {
  originalKey: (u, p) => `originals/${u}/${p}`,
  uploadUrl: async (key) => `https://s3.example/${key}?upload`,
  viewUrl: async (key) => `https://s3.example/${key}?view`,
};
const verifyToken = async (t) => {
  if (t !== 'good-token') throw new Error('bad');
  return { userId: USER, name: 'Test' };
};

let server;
let base;
before(async () => {
  const app = createApp({ db, storage, verifyToken, notifyKey: NOTIFY_KEY, allowedOrigins: [ORIGIN] });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const authed = { authorization: 'Bearer good-token', 'content-type': 'application/json' };

test('upload validation', () => {
  assert.equal(validateUpload({ fileName: 'a.jpg', contentType: 'image/jpeg', size: 1000 }), null);
  assert.match(validateUpload({ fileName: 'a.gif', contentType: 'image/gif', size: 1000 }), /contentType/);
  assert.match(validateUpload({ fileName: 'a.jpg', contentType: 'image/jpeg', size: 6 * 1024 * 1024 }), /size/);
  assert.match(validateUpload({ fileName: '', contentType: 'image/jpeg', size: 1 }), /fileName/);
});

test('API rejects requests without a valid token', async () => {
  assert.equal((await fetch(`${base}/api/photos`)).status, 401);
  assert.equal((await fetch(`${base}/api/photos`, { headers: { authorization: 'Bearer forged' } })).status, 401);
});

test('upload -> processing -> Lambda notification -> ready', async () => {
  const created = await fetch(`${base}/api/photos`, {
    method: 'POST',
    headers: authed,
    body: JSON.stringify({ fileName: 'cat.jpg', contentType: 'image/jpeg', size: 1234 }),
  });
  assert.equal(created.status, 201);
  const { id, uploadUrl } = await created.json();
  assert.match(uploadUrl, new RegExp(`originals/${USER}/${id}`));

  let list = await (await fetch(`${base}/api/photos`, { headers: authed })).json();
  assert.equal(list[0].status, 'processing');
  assert.equal(list[0].thumbnailUrl, undefined);

  const notifyUrl = `${base}/api/internal/photos/${USER}/${id}/ready`;
  const body = JSON.stringify({ thumbnailKey: `thumbnails/${USER}/${id}.jpg` });
  const wrongKey = await fetch(notifyUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'x-notify-key': 'x'.repeat(48) }, body });
  assert.equal(wrongKey.status, 403);

  const ok = await fetch(notifyUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'x-notify-key': NOTIFY_KEY }, body });
  assert.equal(ok.status, 204);

  list = await (await fetch(`${base}/api/photos`, { headers: authed })).json();
  assert.equal(list[0].status, 'ready');
  assert.match(list[0].thumbnailUrl, /thumbnails/);
});

test('notification with a mismatched thumbnail key is refused', async () => {
  const res = await fetch(`${base}/api/internal/photos/${USER}/${USER}/ready`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-notify-key': NOTIFY_KEY },
    body: JSON.stringify({ thumbnailKey: '../../etc/passwd' }),
  });
  assert.equal(res.status, 400);
});

test('if signing the upload link fails, no record is created', async () => {
  const before = docs.length;
  const original = storage.uploadUrl;
  storage.uploadUrl = async () => { throw new Error('sts down'); };
  try {
    const res = await fetch(`${base}/api/photos`, {
      method: 'POST',
      headers: authed,
      body: JSON.stringify({ fileName: 'x.png', contentType: 'image/png', size: 10 }),
    });
    assert.equal(res.status, 500);
    assert.equal(docs.length, before);
  } finally {
    storage.uploadUrl = original;
  }
});

test('CORS: allowed origin gets headers, others do not', async () => {
  const ok = await fetch(`${base}/api/photos`, { method: 'OPTIONS', headers: { origin: ORIGIN } });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN);
  const other = await fetch(`${base}/api/photos`, { method: 'OPTIONS', headers: { origin: 'https://evil.example' } });
  assert.equal(other.headers.get('access-control-allow-origin'), null);
});
