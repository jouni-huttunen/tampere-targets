// The UI's pure filter, sort and URL logic (web/src/lib). Synthetic rows only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  activeFilterCount,
  applyFilters,
  dataBounds,
  defaultFilters,
  fromQuery,
  isTopFloor,
  normalizeRange,
  sortListings,
  toQuery,
} from '../web/src/lib/filters.js';
import { availabilityText, fmtDate, fmtFloor, fmtKm, yearBin } from '../web/src/lib/format.js';

const meta = { windowCutoff: '2027-02-01' };
const row = (id, extra) => ({
  card_id: id,
  build_year: 2015,
  rent_eur: 1000,
  size_m2: 50,
  rooms: 2,
  available_date: '2026-12-01',
  move_in: '2026-12',
  zip: '33100',
  removed: false,
  dist: { centre: 1, station: 1 },
  ...extra,
});
const rows = [
  row(1, { build_year: 1960, rent_eur: 700 }),
  row(2, { build_year: 2024, size_m2: 80, dist: { centre: 0.4, station: 2 } }),
  row(3, { build_year: null, available_date: null, move_in: 'unknown' }),
  row(4, { available_date: '2027-03-01', move_in: 'later' }),
  row(5, { removed: true }),
  row(6, { zip: '33200', rooms: 4 }),
  row(7, { size_m2: 32 }),
];
const ids = (list) => list.map((l) => l.card_id);

test('defaults: area starts at 45–80 m²; pulling the slider to its bottom bound brings the small flats in', () => {
  const d = defaultFilters(meta);
  assert.deepEqual(d.size, [45, 80]);
  assert.deepEqual(ids(applyFilters([row(1, { size_m2: 45 }), row(2, { size_m2: 44.5 }), row(3, { size_m2: 80 }), row(4, { size_m2: 80.5 })], d)).sort(), [1, 3]);
  assert.ok(!ids(applyFilters(rows, d)).includes(7));
  const open = normalizeRange([20, null], [20, 80]);
  assert.ok(ids(applyFilters(rows, { ...d, size: open })).includes(7));
  assert.equal(new URLSearchParams(toQuery({ ...d, size: open }, d)).get('size'), '..');
  assert.deepEqual(fromQuery('?size=..', d).size, [null, null]);
  assert.equal(toQuery(d, d), '');
});

test('defaults: rent is 650–1200 €; pulling the slider to its bounds brings the other homes in', () => {
  const d = defaultFilters(meta);
  assert.deepEqual(d.rent, [650, 1200]);
  const homes = [row(1, { rent_eur: 1200 }), row(2, { rent_eur: 1201 }), row(3, { rent_eur: 650 }), row(4, { rent_eur: 649 })];
  assert.deepEqual(ids(applyFilters(homes, d)).sort(), [1, 3]);
  const open = normalizeRange([250, 1400], [250, 1400]);
  assert.deepEqual(ids(applyFilters(homes, { ...d, rent: open })).sort(), [1, 2, 3, 4]);
  assert.equal(toQuery({ ...d, rent: open }, d), 'rent=..');
  assert.deepEqual(fromQuery('?rent=..', d).rent, [null, null]);
  assert.equal(activeFilterCount({ ...d, rent: open }, d), 1);
});

test('defaults: Later is off, unknown move-in and unknown years stay in, removed hidden', () => {
  const d = defaultFilters(meta);
  assert.deepEqual(d.moveOff, ['later']);
  assert.deepEqual(ids(applyFilters(rows, d)), [1, 2, 3, 6]);
});

test('build year: an untouched range keeps unknown years; any limit drops them and honours both ends', () => {
  const d = defaultFilters(meta);
  assert.deepEqual(ids(applyFilters(rows, { ...d, year: [2010, 2026] })), [2, 6]);
  assert.deepEqual(ids(applyFilters(rows, { ...d, year: [null, 2000] })), [1]);
  assert.deepEqual(ids(applyFilters(rows, { ...d, year: [2016, null] })), [2]);
});

test('every range filter honours both min and max', () => {
  const d = defaultFilters(meta);
  assert.deepEqual(ids(applyFilters(rows, { ...d, rent: [800, 1000] })), [2, 3, 6]);
  assert.deepEqual(ids(applyFilters(rows, { ...d, size: [60, 90] })), [2]);
  assert.deepEqual(ids(applyFilters(rows, { ...d, rooms: [3, 5] })), [6]);
});

test('move-in chips: any combination of months, Later and Unknown can be switched off', () => {
  const d = defaultFilters(meta);
  assert.deepEqual(ids(applyFilters(rows, { ...d, moveOff: ['unknown'] })), [1, 2, 4, 6]);
  assert.deepEqual(ids(applyFilters(rows, { ...d, moveOff: ['2026-12', 'later'] })), [3]);
  assert.deepEqual(ids(applyFilters(rows, { ...d, moveOff: [] })), [1, 2, 3, 4, 6]);
});

test('postal codes; withdrawn never shows; an old new=1 is ignored', () => {
  const d = defaultFilters(meta);
  assert.deepEqual(ids(applyFilters(rows, { ...d, zips: ['33200'] })), [6]);
  assert.ok(!('onlyNew' in d));
  assert.deepEqual(fromQuery('new=1', d), d);
  assert.equal(activeFilterCount(fromQuery('new=1', d), d), 0);
  // Withdrawn listings never show, whatever the filters (no switch any more).
  assert.deepEqual(ids(applyFilters(rows, { ...d, moveOff: [] })), [1, 2, 3, 4, 6]);
  assert.deepEqual(ids(applyFilters(rows, fromQuery('removed=show', d))), [1, 2, 3, 6]);
  assert.equal(activeFilterCount(fromQuery('removed=show', d), d), 0);
});

test('top floor only: floor equals the floor count; unknown counts drop out', () => {
  const d = defaultFilters(meta);
  const homes = [
    row(1, { floor: 5, floor_count: 5 }),
    row(2, { floor: 2, floor_count: 5 }),
    row(3, { floor: 3, floor_count: null }),
    row(4, { floor: null, floor_count: 4 }),
    row(5, { floor: 2, floor_count: 2 }),
    row(6, { floor: 4, floor_count: 4, removed: true }),
  ];
  assert.equal(isTopFloor(homes[0]), true);
  assert.equal(isTopFloor(homes[2]), false);
  assert.deepEqual(ids(applyFilters(homes, { ...d, topFloor: true })), [1, 5]);
  assert.deepEqual(ids(applyFilters(homes, d)), [1, 2, 3, 4, 5]);
  const f = { ...d, topFloor: true };
  assert.equal(toQuery(f, d), 'top=1');
  assert.deepEqual(fromQuery('top=1', d), f);
  assert.equal(fromQuery('top=yes', d).topFloor, false);
  assert.equal(activeFilterCount(f, d), 1);
});

test('floor text: "3 / 5", or the floor alone when the count is unknown', () => {
  assert.equal(fmtFloor({ floor: 3, floor_count: 5 }), '3 / 5');
  assert.equal(fmtFloor({ floor: 3, floor_count: null }), '3');
  assert.equal(fmtFloor({ floor: 0, floor_count: 4 }), '0 / 4');
  assert.equal(fmtFloor({ floor: null, floor_count: 4 }), null);
});

test('sorting: newest build year first with unknown years last; distances nearest first', () => {
  assert.deepEqual(ids(sortListings(rows, 'year')), [2, 4, 5, 6, 7, 1, 3]);
  assert.deepEqual(ids(sortListings(rows, 'centre')).slice(0, 1), [2]);
  assert.deepEqual(ids(sortListings(rows, 'rent')).slice(0, 1), [1]);
});

test('URL round trip writes only what differs from the defaults', () => {
  const d = defaultFilters(meta);
  assert.equal(toQuery(d, d), '');
  const f = { ...d, year: [2010, null], moveOff: ['2026-11', 'unknown'], zips: ['33100', '33200'], topFloor: true, sort: 'size' };
  const q = toQuery(f, d);
  assert.equal(q, 'year=2010..&moveoff=2026-11%2Cunknown&zip=33100%2C33200&top=1&sort=size');
  assert.deepEqual(fromQuery(q, d), f);
  assert.equal(activeFilterCount(f, d), 4);
  const allOn = { ...d, moveOff: [] };
  assert.equal(toQuery(allOn, d), 'moveoff=');
  assert.deepEqual(fromQuery('moveoff=', d).moveOff, []);
});

test('bad URL values are ignored instead of breaking the page', () => {
  const d = defaultFilters(meta);
  const f = fromQuery('year=abc..2020&moveoff=2026-13x,later,soon&zip=99999,33100&sort=nope', d, ['33100']);
  assert.deepEqual(f.year, d.year);
  assert.deepEqual(f.moveOff, ['later']);
  assert.deepEqual(f.zips, ['33100']);
  assert.equal(f.sort, 'year');
});

test('normalizeRange snaps ends at the data bounds to "no limit" and orders the ends', () => {
  assert.deepEqual(normalizeRange([1905, 2026], [1905, 2026]), [null, null]);
  assert.deepEqual(normalizeRange([2020, 2010], [1905, 2026]), [2010, 2020]);
  assert.deepEqual(dataBounds(rows).year, [1960, 2024]);
});

test('formatting helpers', () => {
  assert.equal(fmtDate('2026-12-01'), '1.12.2026');
  assert.equal(fmtKm(1.234, true), '≈ 1.2 km');
  assert.equal(availabilityText({ available_date: null, availability_text: 'heti' }), 'heti');
  assert.equal(availabilityText({ available_date: null, availability_text: null }), 'no date');
  assert.equal(yearBin(null), 0);
  assert.equal(yearBin(1905), 1);
  assert.equal(yearBin(2026), 5);
});

test('profile move-in: date first, else the tidied text cut at a word, else nothing', async () => {
  const { MOVE_IN_MAX, moveInBrief } = await import('../web/src/lib/format.js');
  const brief = (available_date, availability_text) => moveInBrief({ available_date, availability_text });
  assert.deepEqual(brief('2026-12-01', 'Vapaa 01.12.2026'), { text: '1.12.2026', full: '1.12.2026' });
  assert.deepEqual(brief(null, '  heti   vapaa. '), { text: 'heti vapaa', full: 'heti vapaa' });
  assert.deepEqual(brief(null, null), { text: '', full: '' });
  assert.deepEqual(brief(null, '   '), { text: '', full: '' });
  assert.deepEqual(moveInBrief(null), { text: '', full: '' });
  // Synthetic long text: cut at a word boundary, under the limit, ending in "…"; full kept.
  const long = 'Vapautuu sopimuksen mukaan, aikaisintaan joulukuun puolivälissä tai tammikuun alussa';
  const cut = brief(null, long);
  assert.equal(cut.full, long);
  assert.ok(cut.text.length <= MOVE_IN_MAX, cut.text);
  assert.ok(cut.text.endsWith('…'));
  assert.ok(long.startsWith(cut.text.slice(0, -1)));
  assert.ok(!/[\s,]…$/.test(cut.text), 'no space or comma before the ellipsis');
  // One unbroken word: cut mid-word rather than leave almost nothing.
  const word = 'x'.repeat(60);
  assert.equal(brief(null, word).text, `${'x'.repeat(MOVE_IN_MAX - 1)}…`);
});
