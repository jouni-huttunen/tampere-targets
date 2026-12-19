// In-page capture logic. NOT a module: build.mjs wraps this file, the shared
// functions (planRun, detailsDue, searchUrl, detailUrl, fileStamp) and two
// constants (STATE, CONFIG) into one IIFE that the user pastes into DevTools.
// The quick check (check.mjs, check.js) reuses the panel, tokens, client and search.
//
// Rules this file must keep (docs/02-data-source.md, section 10):
//   - one request at a time, CONFIG.delayMs + jitter apart
//   - stop at once on HTTP 403 or 429; never work around a block
//   - talk only to the page's own origin; write only one local download
// Keep it ASCII-only so the clipboard copy is safe.

/* global STATE, CONFIG, planRun, detailsDue, searchUrl, detailUrl, fileStamp */

var TCB_HOST = 'asunnot.oikotie.fi';
var TCB_FORMAT = 'tampere-city-boy/oikotie-capture@1';
var TCB_BACKOFF_MS = [5000, 15000, 45000];
var TCB_MAX_FAILS_IN_ROW = 5;

function tcbPanel(heading) {
  var box = document.createElement('div');
  box.style.cssText =
    'position:fixed;top:16px;right:16px;z-index:2147483647;width:300px;padding:14px 16px;' +
    'background:#fff;color:#0b2540;border:1px solid #c9dcec;border-radius:10px;' +
    'box-shadow:0 8px 30px rgba(11,37,64,.18);font:13px/1.5 system-ui,Segoe UI,sans-serif;';
  var title = document.createElement('div');
  title.style.cssText = 'font-weight:600;font-size:14px;margin-bottom:6px;';
  title.textContent = heading;
  var body = document.createElement('div');
  body.style.cssText = 'white-space:pre-line;font-variant-numeric:tabular-nums;';
  var list = document.createElement('div');
  list.style.cssText = 'max-height:55vh;overflow-y:auto;overscroll-behavior:contain;';
  var note = document.createElement('div');
  note.style.cssText = 'margin-top:8px;color:#4b6b88;font-size:12px;';
  var button = document.createElement('button');
  button.style.cssText =
    'margin-top:10px;padding:6px 14px;border:1px solid #0b2540;border-radius:6px;' +
    'background:#fff;color:#0b2540;font:inherit;cursor:pointer;';
  button.textContent = 'Stop';
  box.appendChild(title);
  box.appendChild(body);
  box.appendChild(list);
  box.appendChild(note);
  box.appendChild(button);
  (document.body || document.documentElement).appendChild(box);
  var onClick = null;
  button.addEventListener('click', function () {
    if (onClick) onClick();
  });
  return {
    list: list,
    text: function (lines) { body.textContent = lines.join('\n'); },
    note: function (text) { note.textContent = text; },
    button: function (label, handler) { button.textContent = label; onClick = handler; },
    close: function () { box.remove(); },
  };
}

function tcbReadTokens() {
  function meta(name) {
    var el = document.querySelector('meta[name="' + name + '"]');
    return el ? el.getAttribute('content') : null;
  }
  var tokens = { token: meta('api-token'), cuid: meta('cuid'), loaded: meta('loaded') };
  return tokens.token && tokens.cuid && tokens.loaded ? tokens : null;
}

function tcbUuid() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
  var s = '';
  for (var i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

function tcbDownload(file) {
  var name = 'oikotie-' + fileStamp(new Date(file.startedAt)) + '.json';
  var blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.style.cssText = 'display:none;';
  (document.body || document.documentElement).appendChild(a);
  a.click();
  a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  return name;
}

function tcbDuration(ms) {
  var s = Math.max(0, Math.round(ms / 1000));
  var m = Math.floor(s / 60);
  return m > 0 ? m + ' min ' + (s % 60) + ' s' : s + ' s';
}

// A paced client for the page's own API, one request at a time. Shared by the
// capture and the quick check. Once stopReason is set, no further request is made.
function tcbClient(firstTokens) {
  var tokens = firstTokens;
  var wake = null;
  var client = { stopReason: null, requestCount: 0, totalMs: 0, requests: [], errors: [], stop: stop, api: api };

  function stop(reason) {
    if (!client.stopReason) client.stopReason = reason;
    if (wake) wake();
  }

  function sleep(ms) {
    if (client.stopReason) return Promise.resolve();
    return new Promise(function (resolve) {
      var timer = setTimeout(done, ms);
      function done() {
        clearTimeout(timer);
        wake = null;
        resolve();
      }
      wake = done;
    });
  }

  // One paced request with retries. Resolves to one of:
  //   { status: 200, json }  { status: 404 }  { stopped: true }  { failed: true, status }
  async function api(url) {
    var authRetried = false;
    for (var attempt = 0; ; attempt++) {
      if (client.stopReason) return { stopped: true };
      if (client.requestCount > 0) {
        await sleep(CONFIG.delayMs + Math.floor(Math.random() * (CONFIG.jitterMs + 1)));
        if (client.stopReason) return { stopped: true };
      }
      client.requestCount++;
      var t0 = Date.now();
      var status = 0;
      var json = null;
      var message = null;
      try {
        var res = await fetch(url, {
          credentials: 'same-origin',
          headers: { 'OTA-token': tokens.token, 'OTA-cuid': tokens.cuid, 'OTA-loaded': tokens.loaded },
        });
        status = res.status;
        if (status === 200) {
          try {
            json = await res.json();
          } catch (e) {
            message = 'invalid JSON';
          }
        }
      } catch (e) {
        message = String((e && e.message) || e);
      }
      var ms = Date.now() - t0;
      client.totalMs += ms;
      client.requests.push({ at: new Date(t0).toISOString(), url: url, status: status, ms: ms });

      if (status === 200 && json) return { status: 200, json: json };
      if (status === 403 || status === 429) {
        client.stop('http-' + status);
        return { stopped: true };
      }
      if (status === 401) {
        var fresh = tcbReadTokens();
        if (!authRetried && fresh) {
          authRetried = true;
          tokens = fresh;
          continue;
        }
        client.stop('auth');
        return { stopped: true };
      }
      if (status === 404) return { status: 404 };
      var retryable = status === 0 || status === 200 || status >= 500;
      if (retryable && attempt < TCB_BACKOFF_MS.length) {
        await sleep(TCB_BACKOFF_MS[attempt]);
        continue;
      }
      client.errors.push({ at: new Date().toISOString(), url: url, status: status, message: message || 'HTTP ' + status });
      return { failed: true, status: status };
    }
  }

  return client;
}

// Every search page. ok is false when the search was cut short.
async function tcbSearch(client, ageFilter, onPage) {
  var cards = new Map();
  var ok = true;
  var found = null;
  var pages = 0;
  for (var offset = 0; ; offset += CONFIG.pageSize) {
    var page = await client.api(searchUrl(CONFIG, offset, ageFilter));
    if (page.stopped) {
      ok = false;
      break;
    }
    if (page.status !== 200 || !page.json || !Array.isArray(page.json.cards)) {
      ok = false;
      client.stop('error');
      break;
    }
    var at = new Date().toISOString();
    found = Number(page.json.found);
    for (var i = 0; i < page.json.cards.length; i++) {
      var card = page.json.cards[i];
      if (card && card.cardId != null && !cards.has(card.cardId)) cards.set(card.cardId, { fetchedAt: at, card: card });
    }
    pages++;
    onPage(pages, Math.max(pages, Math.ceil(found / CONFIG.pageSize)));
    if (page.json.cards.length === 0 || offset + CONFIG.pageSize >= found) break;
  }
  return { cards: Array.from(cards.values()), found: found, ok: ok };
}

function tcbStopText(reason) {
  if (reason === 'user') return 'Stopped by you.';
  if (reason === 'auth') return 'Stopped: Oikotie no longer accepts the page tokens. Reload the page and paste again.';
  if (reason === 'error') return 'Stopped after repeated errors.';
  return 'Stopped: Oikotie refused the requests (' + reason + '). Do not retry now.';
}

async function tcbRun(panel, tokens) {
  var client = tcbClient(tokens);
  var startedAt = new Date();
  var plan = planRun(STATE, CONFIG, startedAt.getTime());
  var file = {
    format: TCB_FORMAT,
    captureId: tcbUuid(),
    startedAt: startedAt.toISOString(),
    finishedAt: null,
    mode: plan.mode,
    ageFilter: plan.ageFilter,
    planReason: plan.reason,
    sweepComplete: false,
    found: null,
    detailsDue: 0,
    detailsPlanned: 0,
    stoppedReason: null,
    config: { areas: CONFIG.areas, sizeMin: CONFIG.sizeMin, sizeMax: CONFIG.sizeMax, priceMax: CONFIG.priceMax },
    searchCards: [],
    details: {},
    requests: client.requests,
    errors: client.errors,
  };

  var progress = { pages: 0, pagesPlanned: null, details: 0 };

  window.captureStop = function () { client.stop('user'); };
  panel.button('Stop', function () { client.stop('user'); });

  function render(phase) {
    var perRequest = CONFIG.delayMs + CONFIG.jitterMs / 2 + (client.requestCount ? client.totalMs / client.requestCount : 300);
    var left = 0;
    if (progress.pagesPlanned !== null) left += Math.max(0, progress.pagesPlanned - progress.pages);
    left += Math.max(0, file.detailsPlanned - progress.details);
    var lines = [
      phase,
      'Mode: ' + (plan.mode === 'full' ? 'full sweep' : 'incremental, newer than ' + plan.ageFilter + ' d') + ' (' + plan.reason + ')',
      'Search pages: ' + progress.pages + (progress.pagesPlanned !== null ? ' / ' + progress.pagesPlanned : ''),
      'Details: ' + progress.details + ' / ' + file.detailsPlanned +
        (file.detailsDue > file.detailsPlanned ? ' (of ' + file.detailsDue + ' due)' : ''),
      'Elapsed: ' + tcbDuration(Date.now() - startedAt.getTime()) + (left ? ' - about ' + tcbDuration(left * perRequest) + ' left' : ''),
      'Errors: ' + file.errors.length,
    ];
    panel.text(lines);
  }

  // 1. Search
  render('Searching...');
  var search = await tcbSearch(client, plan.ageFilter, function (pages, planned) {
    progress.pages = pages;
    progress.pagesPlanned = planned;
    render('Searching...');
  });
  file.found = search.found;
  file.searchCards = search.cards;
  file.sweepComplete = search.ok && search.found !== null && search.cards.length === search.found;

  // 2. Details
  if (!client.stopReason) {
    var due = detailsDue(
      file.searchCards.map(function (entry) { return entry.card; }),
      STATE,
      CONFIG,
      startedAt.getTime(),
      { onlySeen: plan.mode === 'full' && file.sweepComplete }
    );
    var todo = due.slice(0, CONFIG.maxDetails);
    file.detailsDue = due.length;
    file.detailsPlanned = todo.length;
    var failsInRow = 0;
    render('Fetching details...');
    for (var j = 0; j < todo.length; j++) {
      var detail = await client.api(detailUrl(todo[j]));
      if (detail.stopped) break;
      if (detail.status === 200) {
        file.details[todo[j]] = { fetchedAt: new Date().toISOString(), status: 200, json: detail.json };
        failsInRow = 0;
      } else if (detail.status === 404) {
        file.details[todo[j]] = { fetchedAt: new Date().toISOString(), status: 404, json: null };
        failsInRow = 0;
      } else if (++failsInRow >= TCB_MAX_FAILS_IN_ROW) {
        client.stop('error');
        break;
      }
      progress.details = j + 1;
      render('Fetching details...');
    }
  }

  // 3. Save
  file.stoppedReason = client.stopReason;
  file.finishedAt = new Date().toISOString();
  window.captureDownload = function () { return tcbDownload(file); };
  var name = tcbDownload(file);
  render(client.stopReason ? tcbStopText(client.stopReason) : 'Done.');
  panel.note('Saved ' + name + ' to Downloads. Next: npm run import   (If no file appeared, run captureDownload() here.)');
  panel.button('Close', function () { panel.close(); });
  return file;
}

// run(panel, tokens) is tcbRun or the quick check's tcbCheck.
function tcbStart(run, words) {
  if (location.hostname !== TCB_HOST) {
    var wrong = tcbPanel(words.title);
    wrong.text(['This script only runs on ' + TCB_HOST + '.', 'Open that site, then paste it there.']);
    wrong.button('Close', function () { wrong.close(); });
    return;
  }
  if (window.__tcbCapture && window.__tcbCapture.running) {
    console.warn('[capture] A capture or check is already running in this tab.');
    return;
  }
  var panel = tcbPanel(words.title);
  var tokens = tcbReadTokens();
  if (!tokens) {
    panel.text(['Could not find the page tokens (meta tags).', 'Reload the page and paste again.']);
    panel.button('Close', function () { panel.close(); });
    return;
  }
  panel.note(words.note);
  var state = { running: true, promise: null };
  window.__tcbCapture = state;
  state.promise = run(panel, tokens).then(
    function (result) {
      state.running = false;
      return result;
    },
    function (err) {
      state.running = false;
      console.error('[capture] failed', err);
      panel.text(['The script failed: ' + String((err && err.message) || err), 'Nothing was saved. Please report this.']);
      panel.button('Close', function () { panel.close(); });
      return null;
    }
  );
}
