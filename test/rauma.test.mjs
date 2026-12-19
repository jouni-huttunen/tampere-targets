// The Rauma kitchen model (web/rauma/model.js): the measured units must fit their walls,
// fill their runs without gaps or overlaps, and every camera view must start in open air. The Real
// view's looks (web/rauma/looks.js) must cover every item with known materials and token colours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ROOM, ITEMS, DECOR, OPENINGS, DIMENSIONS, VIEWS, DINING_SEAT, WALLS, segmentsOf, solidsOf, pickBoxesOf } from '../web/rauma/model.js';
import { MATERIALS, TEXTURES, LOOKS, SHELL, LIGHT_TOKENS, ROOM_LOOK, styleOf, kindOf, flatAxis } from '../web/rauma/looks.js';
import { PRODUCTS, SURE } from '../web/rauma/products.js';

const GROUPS = new Set(['structure', 'cabinet', 'appliance', 'furniture', 'fixture', 'light', 'reference']);
const SOLID = new Set(['cabinet', 'appliance', 'furniture']);
const byId = (id) => ITEMS.find((i) => i.id === id);
const EPS = 0.01;

function overlap(a, b) {
  const d = [0, 1, 2].map((k) => Math.min(a[k + 3], b[k + 3]) - Math.max(a[k], b[k]));
  return d.every((v) => v > EPS) ? d[0] * d[1] * d[2] : 0;
}

test('every item has a unique id, a known group, a name, a size and drawable parts', () => {
  const ids = new Set();
  for (const item of ITEMS) {
    assert.ok(!ids.has(item.id), `duplicate id ${item.id}`);
    ids.add(item.id);
    assert.ok(GROUPS.has(item.group), `${item.id}: group ${item.group}`);
    assert.ok(item.label && item.size, `${item.id}: label and size`);
    assert.ok(item.tag === undefined || (typeof item.tag === 'string' && item.tag.length <= 12), `${item.id}: short tag`);
    assert.ok(item.parts.length > 0, `${item.id}: parts`);
    for (const part of item.parts) {
      const s = segmentsOf(part);
      assert.ok(s.length > 0 && s.length % 6 === 0, `${item.id}: segments`);
      assert.ok(s.every(Number.isFinite), `${item.id}: finite coordinates`);
    }
    for (const b of pickBoxesOf(item)) assert.ok(b[0] < b[3] && b[1] < b[4] && b[2] < b[5], `${item.id}: pick box`);
  }
  for (const d of DECOR) for (const p of d.parts) assert.ok(segmentsOf(p).every(Number.isFinite));
});

test('units, appliances and furniture stand inside the room', () => {
  for (const item of ITEMS.filter((i) => SOLID.has(i.group))) {
    for (const b of solidsOf(item)) {
      assert.ok(b[0] >= -EPS && b[3] <= ROOM.width + EPS, `${item.id} x ${b[0]}..${b[3]}`);
      assert.ok(b[1] >= -EPS && b[4] <= ROOM.height + EPS, `${item.id} y ${b[1]}..${b[4]}`);
      assert.ok(b[2] >= -EPS && b[5] <= ROOM.depth + EPS, `${item.id} z ${b[2]}..${b[5]}`);
    }
  }
  // Fixtures may sit in the wall's thickness (the window reveal), never beyond it.
  const w = ROOM.wall;
  for (const item of ITEMS) {
    for (const b of solidsOf(item)) {
      assert.ok(b[0] >= -w - EPS && b[3] <= ROOM.width + w + EPS && b[2] >= -w - EPS && b[5] <= ROOM.depth + w + EPS, `${item.id} inside the walls`);
    }
  }
});

/** The [from, to] spans of the given units along one axis (0 = x, 2 = z), sorted. */
const spans = (ids, axis) => ids.map((id) => solidsOf(byId(id))[0]).map((b) => [b[axis], b[axis + 3]]).sort((a, b) => a[0] - b[0]);

function assertTiles(ids, axis, from, to) {
  const s = spans(ids, axis);
  assert.equal(s[0][0], from, `${ids[0]}… starts at ${from}`);
  for (let i = 1; i < s.length; i++) assert.equal(s[i][0], s[i - 1][1], `no gap or overlap at ${s[i - 1][1]}`);
  assert.equal(s.at(-1)[1], to, `ends at ${to}`);
}

test('the base and wall units fill their runs end to end', () => {
  // Sink and oven wall, window to corner: 70 + 60 + 60 + 60 + 30 + 62 = 342.
  assertTiles(['b-drawers', 'sink-cab', 'dishwasher', 'oven', 'narrow', 'corner-b'], 2, 0, ROOM.depth);
  // Back wall, doorway corner to the corner unit's side: 60 + 63 + 120 + 20 = 263.
  assertTiles(['pantry', 'fridge', 'c-drawers', 'filler'], 0, 0, 263);
  // The wall cabinets start after a 10 cm gap at the window wall (P10, P16-P18): 60 + 60 + 60 + 60 + 57.
  assertTiles(['wc-1', 'wc-2', 'wc-3', 'wc-4', 'wc-5'], 2, 10, 307);
  assertTiles(['microwave', 'wc-6', 'wc-corner'], 0, 123, ROOM.width);
  // The measured widths the can confirmed.
  const width = (id, axis) => { const [a, b] = spans([id], axis)[0]; return b - a; };
  assert.equal(width('oven', 2), 60);
  assert.equal(width('narrow', 2), 30);
  assert.equal(width('b-drawers', 2), 70);
  assert.equal(width('c-drawers', 0), 120);
});

test('no two solid items overlap (the sink is cut into its cabinet and worktop)', () => {
  const cutouts = new Set(['sink|sink-cab', 'sink|worktop']);
  const solid = ITEMS.filter((i) => SOLID.has(i.group));
  for (let i = 0; i < solid.length; i++) {
    for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i], b = solid[j];
      if (cutouts.has(`${a.id}|${b.id}`) || cutouts.has(`${b.id}|${a.id}`)) continue;
      for (const p of solidsOf(a)) for (const q of solidsOf(b)) assert.equal(overlap(p, q), 0, `${a.id} overlaps ${b.id}`);
    }
  }
});

test('the worktop is 92 cm high and caps every base unit', () => {
  const top = solidsOf(byId('worktop'));
  assert.ok(top.every((b) => b[4] === 92));
  for (const id of ['b-drawers', 'sink-cab', 'dishwasher', 'oven', 'narrow', 'corner-b', 'filler', 'c-drawers']) {
    assert.equal(solidsOf(byId(id))[0][4], top[0][1], `${id} meets the worktop`);
  }
});

test('openings sit inside their walls and camera views start in open air', () => {
  for (const o of OPENINGS) {
    assert.ok(WALLS[o.wall], o.id);
    const len = o.wall === 'north' || o.wall === 'south' ? ROOM.width : ROOM.depth;
    assert.ok(o.u0 >= 0 && o.u1 <= len && o.u0 < o.u1 && o.v0 >= 0 && o.v1 <= ROOM.height, o.id);
  }
  const solids = ITEMS.filter((i) => SOLID.has(i.group)).flatMap((i) => solidsOf(i).map((b) => [i.id, b]));
  for (const [name, v] of Object.entries(VIEWS)) {
    assert.ok(v.label && v.key && v.fov > 10 && v.fov < 100, name);
    assert.notDeepEqual(v.pos, v.target, name);
    for (const [id, b] of solids) {
      const inside = v.pos.every((c, k) => c > b[k] && c < b[k + 3]);
      assert.ok(!inside, `${name} camera is inside ${id}`);
    }
  }
  assert.equal(new Set(Object.values(VIEWS).map((v) => v.key)).size, Object.keys(VIEWS).length, 'unique view keys');
  for (const d of DIMENSIONS) assert.ok([...d.a, ...d.b].every(Number.isFinite) && d.text, d.text);
});

test('the page opens on 3D; the dining view is fixed, seated on the chair nearest the doorway, looking across the table', () => {
  assert.deepEqual(Object.values(VIEWS).map((v) => v.label), ['3D', 'Cooking', 'Top', 'Dining']);
  assert.deepEqual(Object.values(VIEWS).map((v) => v.key), ['1', '2', '3', '4']);
  assert.ok(!VIEWS.overview.fixed, 'the opening view orbits');
  const v = VIEWS.dining;
  assert.equal(v.fixed, true);
  assert.ok(!v.fitBox && !v.tallPos, 'a fixed view never backs off');
  const door = OPENINGS.find((o) => o.id === 'doorway');
  const doorAt = [0, (door.u0 + door.u1) / 2];
  const chairs = ITEMS.filter((i) => i.id.startsWith('chair-')).map((c) => [c.id, solidsOf(c)[0]]);
  const dist = ([, seat]) => Math.hypot((seat[0] + seat[3]) / 2 - doorAt[0], (seat[2] + seat[5]) / 2 - doorAt[1]);
  const [nearest, seat] = chairs.sort((a, b) => dist(a) - dist(b))[0];
  assert.equal(nearest, DINING_SEAT, 'the chair nearest the doorway');
  const [x, y, z] = v.pos;
  assert.ok(x > seat[0] && x < seat[3] && z > seat[2] && z < seat[5], `(${x}, ${z}) is over the seat`);
  assert.ok(y > 105 && y < 130, `seated eye height, not ${y}`);
  const table = byId('table').parts[0].box;
  assert.ok(v.target[0] > table[3], 'it looks across the table');
});

test('the surfaces are every view\'s look, and Wireframe is a toggle after X-ray', () => {
  assert.ok(Object.values(VIEWS).every((v) => !('real' in v)), 'no view of its own for the surfaces');
  const page = readFileSync(new URL('../web/rauma/index.html', import.meta.url), 'utf8');
  const toggles = [...page.matchAll(/data-toggle="(\w+)" aria-pressed="(\w+)"/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(toggles, [['dims', 'true'], ['labels', 'true'], ['xray', 'false'], ['wire', 'false']]);
});

test('every item has a look, made of known materials whose colours are tokens', () => {
  const tokens = readFileSync(new URL('../web/src/styles/tokens.css', import.meta.url), 'utf8');
  const hasToken = (t) => new RegExp(`--real-${t}:\\s*#[0-9a-f]{6};`).test(tokens);
  for (const [key, m] of Object.entries(MATERIALS)) {
    assert.ok(m.color || m.map, `${key}: a colour or a texture`);
    for (const t of [m.color, m.emissive].filter(Boolean)) assert.ok(hasToken(t), `${key}: --real-${t} in tokens.css`);
    if (m.map) assert.ok(TEXTURES[m.map], `${key}: texture ${m.map}`);
    assert.ok((m.roughness ?? 0.5) >= 0 && (m.roughness ?? 0.5) <= 1 && (m.metalness ?? 0) >= 0 && (m.metalness ?? 0) <= 1, key);
    assert.ok(m.opacity === undefined || (m.opacity > 0 && m.opacity < 1), key);
  }
  for (const [name, t] of Object.entries(TEXTURES)) {
    for (const tok of t.tokens) assert.ok(hasToken(tok), `${name}: --real-${tok}`);
    assert.ok(t.face || (t.period.length === 2 && t.period.every((v) => v > 0)), `${name}: period in cm`);
  }
  for (const t of LIGHT_TOKENS) assert.ok(hasToken(t), `--real-${t}`);
  for (const m of Object.values(ROOM_LOOK)) assert.ok(MATERIALS[m], m);

  assert.deepEqual(Object.keys(LOOKS).sort(), ITEMS.map((i) => i.id).sort(), 'a look for every item, and no other');
  for (const item of ITEMS) {
    const look = LOOKS[item.id];
    for (const i of Object.keys(look.parts ?? {})) assert.ok(Number(i) < item.parts.length, `${item.id}: part ${i} exists`);
    let surfaces = 0;
    item.parts.forEach((part, i) => {
      const style = styleOf(item, part, i);
      if (!style) return;
      surfaces++;
      assert.ok(MATERIALS[style.mat], `${item.id} part ${i}: material ${style.mat}`);
      assert.ok(style.r > 0 && style.r < 5, `${item.id} part ${i}: radius`);
      assert.equal(style.kind, kindOf(part));
    });
    if (SOLID.has(item.group)) assert.ok(surfaces > 0, `${item.id}: drawn as a surface`);
  }
});

test('the Real view\'s extra surfaces stand in the room or its walls', () => {
  const w = ROOM.wall;
  for (const s of SHELL) {
    assert.ok(MATERIALS[s.mat], s.mat);
    assert.ok(s.wall === undefined || WALLS[s.wall], s.wall);
    if (s.box) {
      const b = s.box;
      assert.ok(b[0] < b[3] && b[1] < b[4] && b[2] < b[5], `box ${b}`);
      assert.ok(b[0] >= -w && b[3] <= ROOM.width + w && b[1] >= 0 && b[4] <= ROOM.height && b[2] >= -w && b[5] <= ROOM.depth + w, `box ${b} in the walls`);
    } else {
      assert.equal(s.panel.length, 4);
      assert.ok(flatAxis(s.panel) >= 0, 'a flat panel');
    }
  }
  // The splashback fills the gap between the worktop and the wall cabinets.
  const splash = SHELL.filter((s) => s.mat === 'splash');
  assert.ok(splash.length >= 2 && splash.every((s) => s.box[1] === 92 && s.box[4] === 138));
});

test('identified products belong to items and say what they are and how sure', () => {
  const ids = new Set(ITEMS.map((i) => i.id));
  assert.ok(Object.keys(PRODUCTS).length > 0);
  for (const [id, p] of Object.entries(PRODUCTS)) {
    assert.ok(ids.has(id), `${id} is an item`);
    assert.ok(p.name && p.by, `${id} has a name and a maker`);
    assert.ok(SURE.includes(p.sure), `${id}: "${p.sure}" is a known sureness`);
  }
  for (const c of ['chair-nw', 'chair-sw', 'chair-ne', 'chair-se']) assert.equal(PRODUCTS[c], PRODUCTS['chair-sw'], 'all four chairs are the same model');
});
