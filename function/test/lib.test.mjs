import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseKey } from '../lib.mjs';

const user = '11111111-2222-3333-4444-555555555555';
const photo = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

test('parses an original upload key', () => {
  assert.deepEqual(parseKey(`originals/${user}/${photo}`), { userId: user, photoId: photo });
});

test('ignores thumbnails and other keys (no trigger loop, no path tricks)', () => {
  assert.equal(parseKey(`thumbnails/${user}/${photo}.jpg`), null);
  assert.equal(parseKey(`originals/${user}/../${photo}`), null);
  assert.equal(parseKey(`originals/${user}/${photo}/extra`), null);
  assert.equal(parseKey('originals/not-a-uuid/x'), null);
});
