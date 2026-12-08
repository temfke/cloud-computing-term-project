// HTTP routes. Dependencies (db, storage, token verifier) are injected so the
// routes can be tested without Azure or AWS.
import express from 'express';
import { randomUUID } from 'node:crypto';
import { requireUser, keysMatch } from './auth.js';

export const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_BYTES = 5 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Returns an error message, or null if the upload request is acceptable.
export function validateUpload(body) {
  const { fileName, contentType, size } = body ?? {};
  if (typeof fileName !== 'string' || fileName.length < 1 || fileName.length > 200) return 'invalid fileName';
  if (!ALLOWED_TYPES.includes(contentType)) return 'unsupported contentType';
  if (!Number.isInteger(size) || size < 1 || size > MAX_BYTES) return 'invalid size';
  return null;
}

function cors(allowedOrigins) {
  return (req, res, next) => {
    const origin = req.get('origin');
    if (origin && allowedOrigins.includes(origin)) {
      res.set({
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Headers': 'authorization, content-type',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Max-Age': '600',
        Vary: 'Origin',
      });
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    return next();
  };
}

export function createApp({ db, storage, verifyToken, notifyKey, allowedOrigins }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors(allowedOrigins));
  app.use(express.json({ limit: '10kb' }));

  const auth = requireUser(verifyToken);

  app.get('/healthz', (req, res) => res.json({ ok: true }));

  // The signed-in user's gallery, with short-lived view links.
  app.get('/api/photos', auth, async (req, res) => {
    const docs = await db.listPhotos(req.user.userId);
    const photos = await Promise.all(docs.map(async (doc) => ({
      id: doc.id,
      fileName: doc.fileName,
      status: doc.status,
      createdAt: doc.createdAt,
      originalUrl: doc.status === 'ready' ? await storage.viewUrl(doc.originalKey) : undefined,
      thumbnailUrl: doc.thumbnailKey ? await storage.viewUrl(doc.thumbnailKey) : undefined,
    })));
    res.json(photos);
  });

  // Registers a photo and returns a presigned upload link for the browser.
  app.post('/api/photos', auth, async (req, res) => {
    const problem = validateUpload(req.body);
    if (problem) return res.status(400).json({ error: problem });

    const id = randomUUID();
    const key = storage.originalKey(req.user.userId, id);
    // Sign first: if that fails, no orphan "processing" record is left behind.
    const uploadUrl = await storage.uploadUrl(key, req.body.contentType);
    await db.createPhoto({
      id,
      userId: req.user.userId,
      fileName: req.body.fileName,
      contentType: req.body.contentType,
      size: req.body.size,
      status: 'processing',
      createdAt: new Date().toISOString(),
      originalKey: key,
    });
    return res.status(201).json({ id, uploadUrl });
  });

  // Called by the AWS Lambda when the thumbnail exists. Not for browsers:
  // requires the shared key that only Key Vault and Secrets Manager hold.
  app.post('/api/internal/photos/:userId/:photoId/ready', async (req, res) => {
    if (!keysMatch(req.get('x-notify-key'), notifyKey)) return res.status(403).json({ error: 'forbidden' });
    const { userId, photoId } = req.params;
    const expected = `thumbnails/${userId}/${photoId}.jpg`;
    if (!UUID.test(userId) || !UUID.test(photoId) || req.body?.thumbnailKey !== expected) {
      return res.status(400).json({ error: 'bad request' });
    }
    const found = await db.markReady(userId, photoId, expected);
    return found ? res.sendStatus(204) : res.status(404).json({ error: 'unknown photo' });
  });

  // Express 5 forwards rejected promises here. Never leak details to clients.
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    console.error(err);
    res.status(500).json({ error: 'internal error' });
  });

  return app;
}
