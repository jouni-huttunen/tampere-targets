// Homes applied to (FR-55): the browser store and the UI logic. SYNTHETIC listings only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  APPLIED_KEY, appliedText, helsinkiToday, isListed, isWithdrawn, loadApplied, marksKey, parseApplied, saveApplied, toggledApplied, withMarks,
} from '../web/src/lib/applied.js';
import { activeFilterCount, applyFilters, defaultFilters, fromQuery, toQuery } from '../web/src/lib/filters.js';
import { housingCounts } from '../web/src/lib/housing.js';
import { moveInChips } from '../web/src/lib/movein.js';
import { purgeStorage } from '../web/src/lib/purge.js';

const TODAY = '2026-12-19';
const row = (id, extra) => ({
  card_id: id, build_year: 2015, rent_eur: 1000, size_m2: 50, rooms: 2, move_in: '2026-12', zip: '33100', housing_types: [], removed: false, ...extra,
});
const ids = (list) => list.map((l) => l.card_id);
const memoryStorage = (data = {}) => ({
  data,
  get length() { return Object.keys(data).length; },
  key: (i) => Object.keys(data)[i] ?? null,
  getItem: (k) => data[k] ?? null,
  setItem: (k, v) => { data[k] = v; },
  removeItem: (k) => { delete data[k]; },
});

test('applied store: round trip with the saved row, bad data ignored, broken storage tolerated, purged', () => {
  const storage = memoryStorage();
  assert.equal(loadApplied(storage).size, 0);
  const marks = toggledApplied(new Map(), row(7), TODAY);
  assert.ok(saveApplied(marks, storage));
  assert.deepEqual([...loadApplied(storage)], [[7, { day: TODAY, home: row(7) }]]);
  for (const bad of ['not json', 'null', '[]', '5', '{"7":null}', '{"7":{"day":"soon"}}', '{"x":{"day":"2026-12-19"}}']) assert.equal(parseApplied(bad).size, 0, bad);
  assert.equal(parseApplied(`{"7":{"day":"${TODAY}","home":{"card_id":8}}}`).get(7).home, null, 'a row of another home is not used');
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(loadApplied(broken).size, 0);
  assert.equal(saveApplied(marks, broken), false);
  assert.equal(loadApplied(null).size, 0);
  purgeStorage([storage]);
  assert.ok(!(APPLIED_KEY in storage.data));
});

test('applied: marking takes the Helsinki day and the plain row; again takes the mark off', () => {
  assert.equal(helsinkiToday(new Date('2026-12-18T22:30:00Z')), TODAY);
  const none = new Map();
  const marks = toggledApplied(none, row(1, { applied_at: 'x', gone: true }), TODAY);
  assert.equal(none.size, 0, 'a new Map each time');
  assert.deepEqual(marks.get(1), { day: TODAY, home: row(1) });
  assert.equal(toggledApplied(marks, row(1), TODAY).size, 0);
});

test('applied: a mark shows only on a starred home; a home gone from the data comes back from its saved row', () => {
  const data = [row(1), row(2), row(3, { removed: true }), row(4, { removed: true })];
  const marks = [row(2), row(4), row(9)].reduce((m, l) => toggledApplied(m, l, TODAY), new Map());
  assert.equal(withMarks(data, marks, new Set([1])), data, 'nothing to show: the same list');
  assert.equal(marksKey(marks, new Set([1])), '');
  const all = withMarks(data, marks, new Set([1, 2, 3, 4, 9]));
  assert.equal(all[0], data[0], 'rows without a mark are not copied');
  assert.deepEqual(all.filter((l) => l.applied_at === TODAY).map((l) => l.card_id), [2, 4, 9]);
  assert.deepEqual(ids(all.filter(isListed)), [1, 2, 4, 9], '3 is starred and withdrawn, but not applied to');
  assert.deepEqual(ids(all.filter(isWithdrawn)), [4, 9]);
  assert.deepEqual(ids(all.filter((l) => l.gone)), [9]);
  assert.equal(data.length, 4, 'the loaded rows are left as they are');
});

const rows = [row(1), row(2, { applied_at: TODAY }), row(3, { removed: true }), row(4, { removed: true, applied_at: TODAY }), row(5, { applied_at: TODAY, zip: '33200' })];

test('applied: a withdrawn home stays only when applied to, and every count includes it', () => {
  assert.deepEqual(ids(applyFilters(rows, defaultFilters())), [1, 2, 4, 5]);
  assert.equal(housingCounts(rows).financing.free, 4);
  assert.equal(moveInChips(rows, '2027-02-01').find((c) => c.key === '2026-12').count, 4);
  assert.equal(appliedText(rows[1]), 'Applied 19.12.2026');
  assert.equal(appliedText(rows[1], true), 'Applied 19.12.');
  assert.equal(appliedText(rows[0]), '');
});

test('applied: "Applied only" joins the other filters, counts as one and lives in the URL', () => {
  const d = defaultFilters();
  const only = { ...d, onlyApplied: true };
  assert.deepEqual(ids(applyFilters(rows, only)), [2, 4, 5]);
  assert.deepEqual(ids(applyFilters(rows, { ...only, zips: ['33200'] })), [5]);
  assert.deepEqual(ids(applyFilters(rows, { ...only, onlySaved: true }, new Set([1, 2]))), [2]);
  assert.equal(activeFilterCount(only, d), 1);
  assert.equal(toQuery(only, d), 'applied=1');
  assert.equal(fromQuery('?applied=1', d).onlyApplied, true);
  assert.equal(fromQuery('', d).onlyApplied, false);
});
