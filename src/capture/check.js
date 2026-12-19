// In-page logic of the quick check. NOT a module: check.mjs wraps browser.js
// (panel, tokens, paced client, search), this file and the constants STATE and
// CONFIG into one IIFE that the user pastes into DevTools.
//
// It reads the search pages only and compares them with the last import. It
// downloads nothing and saves nothing. Keep it ASCII-only.

/* global STATE, CONFIG, tcbClient, tcbSearch, tcbStopText */

function tcbSpaces(text) {
  return String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
}

/** New, gone and re-priced homes: known = { id: [price, address, url] }, cards = search cards. */
function tcbCompare(known, cards) {
  var seen = {};
  var result = { added: [], gone: [], rents: [] };
  cards.forEach(function (card) {
    var id = String(card.cardId);
    var data = card.data || {};
    var place = card.location || {};
    var row = { id: id, price: tcbSpaces(data.price), size: tcbSpaces(data.size), address: tcbSpaces(place.address), url: card.url };
    seen[id] = true;
    if (!known[id]) result.added.push(row);
    else if (tcbSpaces(known[id][0]) !== row.price) {
      row.before = tcbSpaces(known[id][0]);
      result.rents.push(row);
    }
  });
  Object.keys(known).forEach(function (id) {
    if (!seen[id]) result.gone.push({ id: id, price: tcbSpaces(known[id][0]), size: '', address: tcbSpaces(known[id][1]), url: known[id][2] });
  });
  return result;
}

function tcbSince(iso) {
  var d = new Date(iso);
  function two(n) { return (n < 10 ? '0' : '') + n; }
  return d.getDate() + '.' + (d.getMonth() + 1) + '. ' + two(d.getHours()) + ':' + two(d.getMinutes());
}

function tcbCountText(result) {
  var parts = [];
  if (result.added.length) parts.push(result.added.length + ' new');
  if (result.gone.length) parts.push(result.gone.length + ' gone');
  if (result.rents.length) parts.push(result.rents.length + (result.rents.length === 1 ? ' rent' : ' rents') + ' changed');
  return parts.join(', ');
}

function tcbList(panel, heading, rows) {
  if (!rows.length) return;
  function add(parent, tag, css, text) {
    var el = document.createElement(tag);
    el.style.cssText = css;
    el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  add(panel.list, 'div', 'margin:10px 0 2px;font-weight:600;', heading + ' (' + rows.length + ')');
  rows.forEach(function (row) {
    var line = add(panel.list, 'div', 'padding:4px 0;border-top:1px solid #e3edf5;', '');
    var link = add(line, 'a', 'color:#0b5cad;text-decoration:underline;', row.address || 'Listing ' + row.id);
    // Only ever link to the site itself.
    link.href = /^https:\/\/asunnot\.oikotie\.fi\//.test(row.url || '') ? row.url : 'https://asunnot.oikotie.fi/vuokra-asunnot/tampere/' + row.id;
    link.target = '_blank';
    link.rel = 'noopener';
    var facts = row.before !== undefined ? (row.before || '?') + ' -> ' + (row.price || '?') : row.price;
    add(line, 'div', 'color:#4b6b88;font-variant-numeric:tabular-nums;', [facts, row.size].filter(Boolean).join(', '));
  });
}

async function tcbCheck(panel, tokens) {
  var client = tcbClient(tokens);
  var since = tcbSince(STATE.since);
  window.captureStop = function () { client.stop('user'); };
  panel.button('Stop', function () { client.stop('user'); });
  panel.text(['Searching...']);

  var search = await tcbSearch(client, null, function (pages, planned) {
    panel.text(['Searching...', 'Pages: ' + pages + ' / ' + planned]);
  });
  panel.button('Close', function () { panel.close(); });

  // An unfinished search can't tell what is gone, so it gives no verdict.
  if (!search.ok) {
    panel.text([tcbStopText(client.stopReason), 'No answer: the search did not finish.']);
    panel.note('Nothing was saved or changed.');
    return { verdict: 'unknown', stoppedReason: client.stopReason };
  }

  var result = tcbCompare(STATE.known, search.cards.map(function (entry) { return entry.card; }));
  // Listings moved between the pages while reading: "gone" would be a guess.
  var complete = search.cards.length === search.found;
  if (!complete) result.gone = [];
  var count = tcbCountText(result);
  var verdict = count ? 'changed' : complete ? 'same' : 'unknown';
  panel.text([
    verdict === 'same' ? 'No changes since ' + since + '.' : verdict === 'changed' ? count + ' since ' + since + '.' : 'No clear answer.',
    search.cards.length + ' homes on Oikotie now, ' + Object.keys(STATE.known).length + ' in your database.',
  ].concat(complete ? [] : ['The results moved while reading (' + search.cards.length + ' of ' + search.found + ' read), so gone homes are not shown. Paste again to retry.']));
  tcbList(panel, 'New', result.added);
  tcbList(panel, 'Rent changed', result.rents);
  tcbList(panel, 'Gone', result.gone);
  panel.note(
    verdict === 'changed'
      ? 'To update: npm run capture. Nothing was saved or changed.'
      : 'Compares homes and rents, not move-in dates or texts. Nothing was saved or changed.'
  );
  return { verdict: verdict, complete: complete, found: search.found, added: result.added, gone: result.gone, rents: result.rents };
}
