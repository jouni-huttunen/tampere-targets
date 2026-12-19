// npm run check [-- --no-clipboard]
// Builds dist/check.js: a quick look at whether Oikotie's search results still
// match the last import (search pages only, nothing saved), for pasting into the
// browser's DevTools console.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DB_PATH, DIST_DIR, captureConfig, loadConfig } from '../config.mjs';
import { openDb } from '../db.mjs';
import { buildScript, copyToClipboard, printPasteSteps, resolveAreaIds } from './build.mjs';

/** The active listings and when they were last captured; null until a full sweep has been imported. */
export function readCheckState(db, { now = new Date() } = {}) {
  const run = db?.prepare("SELECT MAX(started_at) AS t FROM runs WHERE sweep_complete = 1 AND mode = 'full'").get();
  if (!run?.t) return null;
  // The newest complete run of any kind: an incremental import updates the list too.
  const since = db.prepare('SELECT MAX(started_at) AS t FROM runs WHERE sweep_complete = 1').get().t;
  const known = {};
  const rows = db
    .prepare("SELECT card_id, address, url, json_extract(search_json, '$.data.price') AS price FROM listings WHERE removed_at IS NULL")
    .all();
  for (const r of rows) known[r.card_id] = [r.price, r.address, r.url];
  return { generatedAt: now.toISOString(), since, known };
}

export function buildCheckScript({ state, config }) {
  return buildScript({
    title: 'quick check',
    state,
    config,
    files: ['browser.js', 'check.js'],
    start: "tcbStart(tcbCheck, { title: 'Tampere quick check', note: 'Takes a few seconds. Nothing is saved.' });",
  });
}

function main() {
  const args = process.argv.slice(2);
  const unknown = args.find((a) => a !== '--no-clipboard');
  if (unknown) {
    console.error(`Unknown option "${unknown}". Options: --no-clipboard`);
    process.exitCode = 1;
    return;
  }
  const config = loadConfig();
  const db = existsSync(DB_PATH) ? openDb(DB_PATH, { config }) : null;
  let state;
  let flat;
  try {
    resolveAreaIds(config, db);
    flat = captureConfig(config);
    state = readCheckState(db);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
    return;
  } finally {
    if (db) db.close();
  }
  if (!state) {
    console.error('There is no complete import to compare with yet. Run: npm run capture');
    process.exitCode = 1;
    return;
  }

  const script = buildCheckScript({ state, config: flat });
  mkdirSync(DIST_DIR, { recursive: true });
  const file = path.join(DIST_DIR, 'check.js');
  writeFileSync(file, script, 'utf8');
  const copied = !args.includes('--no-clipboard') && copyToClipboard(file, script);

  const count = Object.keys(state.known).length;
  const since = new Date(state.since).toLocaleString('fi-FI', { timeZone: 'Europe/Helsinki', dateStyle: 'short', timeStyle: 'short' });
  console.log(`Built ${file} (${Math.round(script.length / 1024)} kB).`);
  console.log(`Compares Oikotie with your last import: ${count} listings, ${since}.`);
  console.log(`About ${Math.max(1, Math.ceil(count / flat.pageSize))} search requests, a few seconds. Nothing is saved.`);
  console.log('');
  printPasteSteps(copied, 'dist/check.js');
  console.log('  4. The panel says "No changes" or lists what is new, gone or re-priced.');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
