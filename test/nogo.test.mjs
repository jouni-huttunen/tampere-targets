// No-go marks (FR-56): the browser store and the rules. SYNTHETIC ids only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NOGO_KEY, liveNogo, loadNogo, saveNogo, without } from '../web/src/lib/nogo.js';
import { purgeStorage } from '../web/src/lib/purge.js';
import { loadShortlist, saveShortlist } from '../web/src/lib/shortlist.js';

const memoryStorage = (data = {}) => ({
  data,
  get length() { return Object.keys(data).length; },
  key: (i) => Object.keys(data)[i] ?? null,
  getItem: (k) => data[k] ?? null,
  setItem: (k, v) => { data[k] = v; },
  removeItem: (k) => { delete data[k]; },
});

test('no-go store: a key of its own beside the stars, bad data ignored, broken storage tolerated, purged', () => {
  const storage = memoryStorage();
  assert.equal(loadNogo(storage).size, 0);
  assert.ok(saveShortlist(new Set([1]), storage));
  assert.ok(saveNogo(new Set([3, 2]), storage));
  assert.equal(storage.data[NOGO_KEY], '[2,3]');
  assert.deepEqual([...loadNogo(storage)], [2, 3]);
  assert.deepEqual([...loadShortlist(storage)], [1], 'the stars are left alone');
  assert.equal(loadNogo(memoryStorage({ [NOGO_KEY]: 'not json' })).size, 0);
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(loadNogo(broken).size, 0);
  assert.equal(saveNogo(new Set([1]), broken), false);
  purgeStorage([storage]);
  assert.deepEqual(storage.data, {});
});

test('no-go: shows only on homes in the app, and a star wins over it', () => {
  const marks = new Set([1, 2, 9]);
  assert.deepEqual([...liveNogo(marks, new Set([1, 2, 3]), new Set([2]))], [1]);
  assert.equal(liveNogo(marks, null, new Set()).size, 0, 'nothing while the data loads');
  const less = without(marks, 2);
  assert.deepEqual([...less], [1, 9]);
  assert.equal(marks.size, 3, 'a new Set');
  assert.equal(without(marks, 5), marks, 'nothing to take out: the same Set');
});
