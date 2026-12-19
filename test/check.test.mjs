// Runs the BUILT quick check (dist text) against a fake page and a fake Oikotie.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readState } from '../src/capture/build.mjs';
import { buildCheckScript, readCheckState } from '../src/capture/check.mjs';
import { importCapture } from '../src/import.mjs';
import { fakeOikotie, flatConfig, makeCard, makeDetail, memoryDb, runCaptureScript, testConfig } from './helpers.mjs';

/** A database holding n synthetic listings from one imported full sweep, and the world they came from. */
async function imported(n) {
  const config = testConfig();
  const db = memoryDb(config);
  const cards = Array.from({ length: n }, (_, i) => makeCard(i + 1));
  const world = { cards, details: Object.fromEntries(cards.map((c) => [c.cardId, makeDetail(c.cardId)])), freshIds: new Set() };
  const { file } = await runCaptureScript({ state: readState(db), config: flatConfig(), fetch: fakeOikotie(world).fetch });
  importCapture(db, file, config);
  return { db, world, file };
}

async function check(db, api, extra = {}) {
  const run = await runCaptureScript({ build: buildCheckScript, state: readCheckState(db), config: flatConfig(), fetch: api.fetch, ...extra });
  // The result comes from the fake page's own realm; a copy makes deepEqual compare values.
  return { ...run, result: JSON.parse(JSON.stringify(run.result)) };
}

test('check: nothing to compare with before a full sweep is imported', () => {
  assert.equal(readCheckState(null), null);
  assert.equal(readCheckState(memoryDb()), null);
});

test('check: the state holds the active listings and the last complete run', async () => {
  const { db, file } = await imported(3);
  const state = readCheckState(db);
  assert.equal(state.since, file.startedAt);
  assert.deepEqual(Object.keys(state.known), ['1', '2', '3']);
  assert.deepEqual(state.known[2], ['1 170 € / kk', 'Testikatu 2', 'https://asunnot.oikotie.fi/vuokra-asunnot/tampere/2']);
});

test('check: the built script is plain ASCII', async () => {
  const { db } = await imported(2);
  assert.doesNotMatch(buildCheckScript({ state: readCheckState(db), config: flatConfig() }), /[^\x09\x0a\x0d\x20-\x7e]/);
});

test('check: same results, search pages only, paced, nothing downloaded', async () => {
  const { db, world } = await imported(250);
  // Visits, texts and spacing are not a change of home or rent.
  world.cards[0] = makeCard(1, { data: { visits: 999, description: 'Edited', price: '1\u00a0170 € / kk' } });
  const api = fakeOikotie(world);
  const config = flatConfig();
  const { result, downloads, timers, panelText } = await check(db, api);
  assert.equal(result.verdict, 'same');
  assert.match(panelText, /No changes since \d+\.\d+\. \d\d:\d\d\./);
  assert.equal(downloads.length, 0);
  assert.equal(api.log.urls.length, 3);
  assert.ok(api.log.urls.every((u) => u.startsWith('/api/search?') && !u.includes('published=')));
  assert.equal(api.log.maxInFlight, 1);
  assert.equal(timers.filter((ms) => ms >= config.delayMs && ms <= config.delayMs + config.jitterMs).length, 2);
});

test('check: new, gone and re-priced homes are listed with links to Oikotie only', async () => {
  const { db, world } = await imported(5);
  world.cards = world.cards.filter((c) => c.cardId !== 4);
  world.cards[0] = makeCard(1, { data: { price: '990 € / kk' } });
  world.cards.unshift(makeCard(500, { url: 'javascript:alert(1)' }));
  const { result, panelText, elements } = await check(db, fakeOikotie(world));
  assert.equal(result.verdict, 'changed');
  assert.deepEqual([result.added, result.gone, result.rents].map((rows) => rows.map((r) => r.id)), [['500'], ['4'], ['1']]);
  assert.match(panelText, /1 new, 1 gone, 1 rent changed since/);
  assert.match(panelText, /1 170 € \/ kk -> 990 € \/ kk/);
  assert.deepEqual(
    elements.filter((el) => el.tag === 'a').map((el) => el.href),
    [500, 1, 4].map((id) => `https://asunnot.oikotie.fi/vuokra-asunnot/tampere/${id}`),
  );
});

test('check: results that moved while reading give no "same" and no gone homes', async () => {
  const { db, world } = await imported(150);
  world.cards = [...world.cards.slice(0, 100), ...world.cards.slice(99, 149)]; // 100 twice, 150 missed
  const { result, panelText } = await check(db, fakeOikotie(world));
  assert.equal(result.verdict, 'unknown');
  assert.deepEqual(result.gone, []);
  assert.match(panelText, /149 of 150 read/);
});

test('check: a 403 or 429 stops it at once, without a verdict', async () => {
  const { db, world } = await imported(250);
  for (const status of [403, 429]) {
    const api = fakeOikotie(world, (url, n) => (n === 2 ? status : null));
    const { result, panelText, downloads } = await check(db, api);
    assert.equal(api.log.urls.length, 2);
    assert.deepEqual(result, { verdict: 'unknown', stoppedReason: `http-${status}` });
    assert.match(panelText, /Do not retry now/);
    assert.doesNotMatch(panelText, /No changes/);
    assert.equal(downloads.length, 0);
  }
});

test('check: Stop ends it without a verdict; another site gets no request', async () => {
  const { db, world } = await imported(250);
  const stopped = fakeOikotie(world);
  const run = await check(db, stopped, { onTimer: (ms, sandbox) => sandbox.captureStop() });
  assert.equal(run.result.stoppedReason, 'user');
  assert.equal(stopped.log.urls.length, 1);

  const elsewhere = fakeOikotie(world);
  await check(db, elsewhere, { hostname: 'example.com' });
  assert.equal(elsewhere.log.urls.length, 0);
});
