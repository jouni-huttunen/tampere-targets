// What the kitchen is made of, for the surfaces (real.js draws them). Pure data, like model.js, so
// node:test can check it. Matched by eye to the photos in rauma/photos; no photo is used.
//
// MATERIALS name a surface: its colour (a --real-* token in tokens.css), its texture (TEXTURES,
// drawn on a canvas in those tokens' colours), roughness, metalness, glow and reflections (env).
// offset: false keeps a surface where it is (the floor, the rug on it) instead of stepping back for the edges.
// LOOKS say which material each part of an item in model.js gets, by the part's kind:
//   box, cyl, prism: solids; panel: a closed four-point outline on a flat plane (a door, a glass
//   pane), drawn as a thin sheet; line: an open polyline, drawn as a rod of radius r (handles, the
//   tap); circle: a ring of tube radius ring. parts: { index: material } overrides one part (null
//   leaves it as an edge only). A kind with no material is not drawn as a surface.
// SHELL adds surfaces the wireframe only outlines: splashback, crown moulding, casings, frames.
import { ROOM, CROWN, ITEMS } from './model.js';

const { width: W, depth: D, height: H } = ROOM;

export const MATERIALS = {
  front: { color: 'front', roughness: 0.6 },
  paint: { color: 'paint', roughness: 0.85 },
  handle: { color: 'handle', roughness: 0.35, metalness: 0.6 },
  worktop: { map: 'worktop', roughness: 0.4, env: 0.6 },
  glass: { color: 'glass', roughness: 0.12, env: 0.6 },
  'glass-deep': { color: 'glass', roughness: 0.05, env: 0.9 },
  display: { color: 'glass', emissive: 'display', emissiveIntensity: 0.8, roughness: 0.1 },
  steel: { color: 'steel', roughness: 0.3, metalness: 1, env: 1 },
  chrome: { color: 'steel', roughness: 0.12, metalness: 1, env: 1.3 },
  'sink-bowl': { color: 'steel-dark', roughness: 0.4, metalness: 1, env: 0.8 },
  black: { color: 'black', roughness: 0.45 },
  plinth: { color: 'plinth', roughness: 0.7 },
  jug: { color: 'glass', roughness: 0.05, metalness: 0.2, opacity: 0.6, env: 1 },
  paper: { color: 'paper', roughness: 0.95 },
  led: { color: 'led', emissive: 'led', emissiveIntensity: 3 },
  tabletop: { color: 'tabletop', roughness: 0.3 },
  birch: { map: 'birch', roughness: 0.55 },
  webbing: { map: 'webbing', roughness: 0.75 },
  rug: { map: 'rug', roughness: 0.95, offset: false },
  blind: { color: 'blind', roughness: 0.9 },
  check: { map: 'check', roughness: 0.9 },
  night: { color: 'night', roughness: 0.03, metalness: 0.4, env: 1.2 },
  frame: { color: 'frame', roughness: 0.5 },
  chandelier: { color: 'chandelier', roughness: 0.35, metalness: 0.1 },
  crystal: { color: 'crystal', roughness: 0.02, metalness: 0.1, opacity: 0.55, env: 1.5 },
  candle: { color: 'candle', roughness: 0.6 },
  flame: { color: 'flame', emissive: 'flame', emissiveIntensity: 2.5 },
  can: { color: 'can', roughness: 0.25, metalness: 0.9, env: 1 },
  'hob-ring': { color: 'hob-ring', roughness: 0.5 },
  wall: { map: 'wallpaper', roughness: 0.9 },
  ceiling: { color: 'ceiling', roughness: 0.95 },
  splash: { color: 'splash', roughness: 0.15, env: 0.8 },
  floor: { map: 'floor', roughness: 0.6, env: 0.3, offset: false },
  cut: { color: 'cut', roughness: 0.95, env: 0.1 },
};

/**
 * Canvas textures. period: how many cm one copy covers [along u, along v] (surfaces get UVs in
 * cm); face: stretched once over each face instead (the rug). tokens: the --real-* colours drawn.
 */
export const TEXTURES = {
  wallpaper: { period: [32, 32], tokens: ['wall', 'wall-stripe'] },
  floor: { period: [160, 160], tokens: ['floor', 'floor-grain'] },
  worktop: { period: [40, 40], tokens: ['worktop', 'worktop-fleck'] },
  rug: { face: true, tokens: ['rug-dark', 'rug-light'] },
  check: { period: [14, 14], tokens: ['check', 'check-line'] },
  webbing: { period: [9, 9], tokens: ['webbing', 'webbing-sheen', 'black'] },
  birch: { period: [30, 60], tokens: ['birch', 'birch-grain'] },
};

/** The lights' colours (tokens) and the room's surfaces. */
export const LIGHT_TOKENS = ['light-lamp', 'light-led', 'light-sky', 'light-ground'];
export const ROOM_LOOK = { wall: 'wall', cut: 'cut', floor: 'floor', ceiling: 'ceiling', plinth: 'plinth' };

const unit = { box: 'front', line: 'handle', r: 0.7 };
const chair = { box: 'birch', parts: { 0: 'webbing', 1: 'webbing' } };

/** The chandelier's parts, by their place in model.js's chandelier(): rod, cups, arms, candles, drops. */
function chandelierLook() {
  const item = ITEMS.find((i) => i.id === 'chandelier');
  const parts = { 0: ['chandelier', 0.9], 1: ['chandelier', 0.6], 2: ['chandelier', 1.4], 3: ['chandelier', 0.6] };
  for (let i = 4; i < item.parts.length; i++) {
    parts[i] = [
      ['chandelier', 0.55], // the curved arm
      ['chandelier', 0.7], // the candle cup
      ['candle', 1.1], // the candle
      ['flame', 0.7], // its flame
      ['crystal', 0.35],
      ['crystal', 0.35],
      ['crystal', 0.35],
    ][(i - 4) % 7];
  }
  return { parts };
}

export const LOOKS = {
  doorway: {},
  switch: { box: 'paint' },
  window: { box: 'frame', panel: 'night', line: 'frame', r: 2 },
  blind: { box: 'blind', parts: { 1: 'frame' } },
  valance: { box: 'check', line: 'steel', r: 0.8 },
  hatch: { panel: 'paint', box: 'frame' },
  clock: { box: 'paint', line: 'handle', r: 0.35 },
  soffit: { box: 'paint' },
  'b-drawers': unit,
  'sink-cab': unit,
  dishwasher: unit,
  oven: { box: 'steel', panel: 'glass', line: 'steel', r: 0.8, parts: { 3: 'display', 4: 'glass-deep' } },
  narrow: unit,
  'corner-b': { box: 'front' },
  worktop: { prism: 'worktop' },
  hob: { box: 'glass', circle: 'hob-ring', ring: 0.25 },
  sink: { panel: 'steel', line: 'chrome', r: 1.1, parts: { 1: null, 2: null, 4: ['chrome', 0.6] } },
  coffee: { box: 'black', cyl: 'jug' },
  paper: { cyl: 'paper', line: 'chrome', r: 0.5 },
  'wc-1': { box: 'front' },
  'wc-2': { box: 'front' },
  'wc-3': { box: 'front' },
  'wc-4': { box: 'front' },
  'wc-5': { box: 'front' },
  hood: { box: 'steel' },
  led: { line: 'led', r: 0.6 },
  filler: { box: 'front' },
  'c-drawers': unit,
  fridge: unit,
  pantry: { box: 'front' },
  'wc-corner': { box: 'front' },
  'wc-6': { box: 'front' },
  microwave: { box: 'black', panel: 'glass', parts: { 2: 'glass-deep', 3: 'display' } },
  'wc-mw': { box: 'front' },
  table: { box: 'birch', parts: { 0: 'tabletop' } },
  'chair-nw': chair,
  'chair-sw': chair,
  'chair-ne': chair,
  'chair-se': chair,
  stool: { box: 'paint' },
  rug: { box: 'rug' },
  chandelier: chandelierLook(),
  can: { cyl: 'can' },
};

/** Extra surfaces: { box, mat, wall? } (wall: hidden with that wall), or { panel: four points, mat }. */
export const SHELL = [
  // The splashback between the worktop and the wall cabinets.
  { box: [W - 0.6, 92, 0, W, 138, 307], mat: 'splash', wall: 'east' },
  { box: [123, 92, D - 0.6, W - 0.6, 138, D], mat: 'splash', wall: 'south' },
  // The crown moulding, round the room and either side of the duct boxing.
  { box: [0, H - CROWN, 0, W, H, CROWN], mat: 'paint', wall: 'north' },
  { box: [0, H - CROWN, D - CROWN, W, H, D], mat: 'paint', wall: 'south' },
  { box: [0, H - CROWN, CROWN, CROWN, H, D - CROWN], mat: 'paint', wall: 'west' },
  { box: [W - CROWN, H - CROWN, CROWN, W, H, 206.5], mat: 'paint', wall: 'east' },
  { box: [W - CROWN, H - CROWN, 267, W, H, D - CROWN], mat: 'paint', wall: 'east' },
  // The doorway's casing on the room side, its lining through the wall, and the floor through it.
  { box: [0, 0, 176, 1.5, 208, 183], mat: 'frame', wall: 'west' },
  { box: [0, 0, 273, 1.5, 208, 280], mat: 'frame', wall: 'west' },
  { box: [0, 202.5, 183, 1.5, 208, 273], mat: 'frame', wall: 'west' },
  { box: [-ROOM.wall, 0, 183, 0, 202.5, 184], mat: 'frame', wall: 'west' },
  { box: [-ROOM.wall, 0, 272, 0, 202.5, 273], mat: 'frame', wall: 'west' },
  { box: [-ROOM.wall, 201.5, 184, 0, 202.5, 272], mat: 'frame', wall: 'west' },
  { box: [-ROOM.wall, 0, 183, 0, 0.2, 273], mat: 'floor', wall: 'west' },
  // The window's reveal, painted, and its frame round the glass.
  { box: [72, 88, -ROOM.wall, 227, 88.3, 0], mat: 'paint', wall: 'north' },
  { box: [72, 204.7, -ROOM.wall, 227, 205, 0], mat: 'paint', wall: 'north' },
  { box: [72, 88.3, -ROOM.wall, 72.3, 204.7, 0], mat: 'paint', wall: 'north' },
  { box: [226.7, 88.3, -ROOM.wall, 227, 204.7, 0], mat: 'paint', wall: 'north' },
  { box: [72, 88, -8, 227, 92, -5], mat: 'frame', wall: 'north' },
  { box: [72, 201, -8, 227, 205, -5], mat: 'frame', wall: 'north' },
  { box: [72, 92, -8, 76, 201, -5], mat: 'frame', wall: 'north' },
  { box: [223, 92, -8, 227, 201, -5], mat: 'frame', wall: 'north' },
  // The sink's bowl, seen from above.
  { panel: [[276, 92.3, 79], [308, 92.3, 79], [308, 92.3, 119], [276, 92.3, 119]], mat: 'sink-bowl' },
];

/**
 * The material and rod or ring radius for one part of an item, or null when the part stays an
 * edge only. kindOf tells a part's kind (box, cyl, prism, circle, panel or line).
 */
export function styleOf(item, part, index) {
  const look = LOOKS[item.id] ?? {};
  const kind = kindOf(part);
  const own = look.parts && index in look.parts ? look.parts[index] : look[kind];
  if (!own) return null;
  const [mat, r] = Array.isArray(own) ? own : [own];
  return { kind, mat, r: r ?? (kind === 'circle' ? look.ring ?? 0.6 : look.r ?? 0.6) };
}

export function kindOf(part) {
  if (part.box) return 'box';
  if (part.cyl) return 'cyl';
  if (part.prism) return 'prism';
  if (part.circle) return 'circle';
  if (part.line && part.closed && part.line.length === 4 && flatAxis(part.line) >= 0) return 'panel';
  return 'line';
}

/** The axis (0 x, 1 y, 2 z) four points share, or -1 when they are not on one such plane. */
export function flatAxis(pts) {
  for (let k = 0; k < 3; k++) if (pts.every((p) => Math.abs(p[k] - pts[0][k]) < 0.05)) return k;
  return -1;
}
