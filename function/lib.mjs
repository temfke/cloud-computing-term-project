// Pure helpers (no AWS SDK), so they can be unit-tested anywhere.
export const MAX_BYTES = 10 * 1024 * 1024;

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ORIGINAL_KEY = new RegExp(`^originals/(${UUID})/(${UUID})$`, 'i');

// "originals/<userId>/<photoId>" -> { userId, photoId }, anything else -> null.
export function parseKey(key) {
  const match = ORIGINAL_KEY.exec(key);
  return match ? { userId: match[1], photoId: match[2] } : null;
}
