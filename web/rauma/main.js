// The Rauma kitchen as a 3D wireframe. three.js draws the measured model (model.js, in cm); the
// colours come from tokens.css at runtime, so it follows the app's RECON / NV theme. Not linked
// from the app: served at /rauma/.
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/rajdhani/600.css';
import '@fontsource/rajdhani/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '../src/styles/tokens.css';
import './rauma.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { ROOM, SECTION_CUT, ITEMS, DECOR, OPENINGS, DIMENSIONS, VIEWS, onWall, segmentsOf, solidsOf, pickBoxesOf, boundsOf } from './model.js';
import { PRODUCTS } from './products.js';

const { width: W, depth: D, height: H, wall: T } = ROOM;
const GROUP_NAMES = { structure: 'Structure', cabinet: 'Cabinet', appliance: 'Appliance', furniture: 'Furniture', fixture: 'Fixture', light: 'Light', reference: 'Reference' };
const SOLID = new Set(['cabinet', 'appliance', 'furniture']);
const SETTINGS_KEY = 'tcb.rauma.v1';
const THEME_KEY = 'tcb.theme.v1';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const $ = (sel) => document.querySelector(sel);

// ---------------------------------------------------------------------------------------------
// Settings (remembered per browser; the tcb. prefix lets the app's scorched earth clear them)

const settings = (() => {
  const base = { dims: true, labels: true, xray: false, wire: false };
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    for (const k of Object.keys(base)) if (typeof saved[k] === 'boolean') base[k] = saved[k];
  } catch {
    /* blocked or garbage: the defaults */
  }
  return base;
})();
function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* not remembered */
  }
}

// ---------------------------------------------------------------------------------------------
// Colours: tokens.css → THREE.Color (a 2D canvas turns any CSS colour into #rrggbb)

const probe = document.createElement('canvas').getContext('2d');
const PALETTE_KEYS = ['bg', 'floor', 'fill', 'wall', 'grid', 'structure', 'cabinet', 'appliance', 'furniture', 'fixture', 'light', 'reference', 'select', 'dim', 'scan'];
const palette = Object.fromEntries(PALETTE_KEYS.map((k) => [k, new THREE.Color()]));
function readPalette() {
  const css = getComputedStyle(document.documentElement);
  for (const k of PALETTE_KEYS) {
    probe.fillStyle = '#000000';
    const raw = css.getPropertyValue(`--model-${k}`).trim();
    if (raw) probe.fillStyle = raw;
    palette[k].setStyle(probe.fillStyle);
  }
}
function cssMs(name) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return 0;
  return v.endsWith('ms') ? n : n * 1000;
}
readPalette();

// ---------------------------------------------------------------------------------------------
// Renderer, camera, controls

const stage = $('#stage');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch {
  $('#boot').querySelector('span').textContent = 'This browser cannot draw 3D (WebGL is off)';
  throw new Error('WebGL unavailable');
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.localClippingEnabled = true;
// For the surfaces; the wireframe's own materials opt out (toneMapped: false), so its
// theme colours stay exact.
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.domElement.className = 'stage__canvas';
stage.append(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.domElement.className = 'stage__labels';
stage.append(labelRenderer.domElement);

const scene = new THREE.Scene();
scene.background = palette.bg;
scene.fog = new THREE.Fog(palette.bg.clone(), 600, 2000);

const camera = new THREE.PerspectiveCamera(40, 1, 2, 9000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = !reduceMotion.matches;
controls.dampingFactor = 0.09;
controls.minDistance = 15;
controls.maxDistance = 4200;
controls.maxPolarAngle = Math.PI * 0.53;
controls.zoomToCursor = true;

// Everything above this plane is cut away: the intro's rising scan, and the section cut when
// looking down (cut is its height, Infinity when off).
const scanPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);
let cut = Infinity;
/** Looking steeply down the model is cut at SECTION_CUT; tilting back up lifts the cut away. */
function sectionCut() {
  const k = THREE.MathUtils.smoothstep(controls.getPolarAngle(), THREE.MathUtils.degToRad(16), THREE.MathUtils.degToRad(34));
  return k >= 1 ? Infinity : SECTION_CUT + k * (H + 30 - SECTION_CUT);
}
const CLIP = [scanPlane];
// The surfaces' reveal: they show below this height and the wireframe's dark fills above
// it, so the surfaces rise through the model with the scan ring (and sink away when leaving).
const realBelow = new THREE.Plane(new THREE.Vector3(0, -1, 0), -10);
const realAbove = new THREE.Plane(new THREE.Vector3(0, 1, 0), 10);
const CLIP_FILL = [scanPlane, realAbove];
const CLIP_REAL = [scanPlane, realBelow];

// ---------------------------------------------------------------------------------------------
// Materials

const lineMaterials = [];
const meshMaterials = [];
function lineMat(key, opts = {}) {
  const { clip = true, fog = true, ...rest } = opts;
  const m = new LineMaterial({ color: palette[key].clone(), linewidth: 1.5, ...rest });
  m.fog = fog;
  m.toneMapped = false;
  m.clippingPlanes = clip ? CLIP : [];
  m.userData.key = key;
  m.userData.base = { opacity: m.opacity, transparent: m.transparent };
  lineMaterials.push(m);
  return m;
}
function meshMat(key, opts = {}) {
  const { clip = true, ...rest } = opts;
  const m = new THREE.MeshBasicMaterial({ color: palette[key].clone(), ...rest });
  m.toneMapped = false;
  m.clippingPlanes = clip === true ? CLIP : clip || [];
  m.userData.key = key;
  meshMaterials.push(m);
  return m;
}

/** Line materials the surfaces fade: the main lines to faint edges, the rest away. */
const fades = [];
function styleSet(key, faint = false) {
  const s = {
    main: lineMat(key, faint ? { linewidth: 1, transparent: true, opacity: 0.42 } : {}),
    halo: lineMat(key, { linewidth: 5, transparent: true, opacity: faint ? 0.04 : 0.09, depthWrite: false }),
    hover: lineMat(key, { linewidth: 8, transparent: true, opacity: 0.3, depthWrite: false }),
    ghost: lineMat(key, { linewidth: 1, transparent: true, opacity: 0.07, depthTest: false, depthWrite: false, fog: false }),
    dash: lineMat(key, { linewidth: 1, transparent: true, opacity: faint ? 0.38 : 0.75, dashed: true, dashSize: 6, gapSize: 5 }),
  };
  fades.push({ m: s.main, edge: true }, { m: s.halo }, { m: s.ghost }, { m: s.dash });
  return s;
}
const STYLES = {};
for (const g of Object.keys(GROUP_NAMES)) STYLES[g] = styleSet(g);
const FAINT = styleSet('structure', true);
const SELECTED = {
  main: lineMat('select', { linewidth: 2.4 }),
  halo: lineMat('select', { linewidth: 12, transparent: true, opacity: 0.26, depthWrite: false }),
  ghost: lineMat('select', { linewidth: 1.4, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false, fog: false }),
  dash: lineMat('select', { linewidth: 1.4, transparent: true, opacity: 0.9, dashed: true, dashSize: 6, gapSize: 5 }),
};
const occluderMat = meshMat('fill', { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, clip: CLIP_FILL });
const floorMat = meshMat('floor', { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2, clip: CLIP_FILL });
const wallMat = meshMat('wall', { transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, clip: CLIP_FILL });

// ---------------------------------------------------------------------------------------------
// Geometry

function lineGeometry(parts) {
  const flat = [];
  for (const p of parts) for (const v of segmentsOf(p)) flat.push(v);
  const g = new LineSegmentsGeometry();
  g.setPositions(flat);
  return g;
}
function lines(geometry, material, renderOrder = 0) {
  const o = new LineSegments2(geometry, material);
  o.renderOrder = renderOrder;
  if (material.dashed) o.computeLineDistances();
  return o;
}
const unitBox = new THREE.BoxGeometry(1, 1, 1);
/** Solid boxes, for the labels' line of sight: { id, box }. */
const blockers = [];
function occluder([x0, y0, z0, x1, y1, z1], id = null) {
  blockers.push({ id, box: new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)) });
  const m = new THREE.Mesh(unitBox, occluderMat);
  m.scale.set(x1 - x0, y1 - y0, z1 - z0);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return m;
}

const world = new THREE.Group();
const occluders = new THREE.Group();
const ghosts = new THREE.Group();
scene.add(world, occluders, ghosts);

/** id → { item, style, main, halo, dash, ghost } for every pickable item. */
const views = new Map();
for (const item of ITEMS) {
  const style = STYLES[item.group];
  const solidParts = item.parts.filter((p) => !p.dashed);
  const dashParts = item.parts.filter((p) => p.dashed);
  const v = { item, style, main: null, halo: null, dash: null, ghost: null };
  if (solidParts.length) {
    const g = lineGeometry(solidParts);
    v.main = lines(g, style.main, 1);
    v.halo = lines(g, style.halo, 2);
    v.ghost = lines(g, style.ghost, 4);
    world.add(v.main, v.halo);
    ghosts.add(v.ghost);
  }
  if (dashParts.length) {
    v.dash = lines(lineGeometry(dashParts), style.dash, 1);
    world.add(v.dash);
  }
  if (SOLID.has(item.group)) for (const b of solidsOf(item)) occluders.add(occluder(b, item.id));
  views.set(item.id, v);
}
for (const d of DECOR) {
  const style = d.faint ? FAINT : STYLES[d.group];
  const solidParts = d.parts.filter((p) => !p.dashed);
  const dashParts = d.parts.filter((p) => p.dashed);
  if (solidParts.length) {
    const g = lineGeometry(solidParts);
    world.add(lines(g, style.main, 1));
    if (!d.faint) {
      world.add(lines(g, style.halo, 2));
      ghosts.add(lines(g, style.ghost, 4));
    }
  }
  if (dashParts.length) world.add(lines(lineGeometry(dashParts), style.dash, 1));
  if (d.solid) for (const p of d.parts) if (p.box) occluders.add(occluder(p.box));
}

// Floor
const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
floor.rotation.x = -Math.PI / 2;
floor.position.set(W / 2, 0, D / 2);
scene.add(floor);

// Floor grids: 10 cm inside the room (50 cm and 1 m lines stronger), 50 cm outside, fading out.
const gridLines = [];
function addGridLine(x0, z0, x1, z1, k) {
  gridLines.push({ p: [x0, 0.05, z0, x1, 0.05, z1], k });
}
for (let x = 10; x < W; x += 10) addGridLine(x, 0, x, D, x % 100 === 0 ? 0.62 : x % 50 === 0 ? 0.36 : 0.16);
for (let z = 10; z < D; z += 10) addGridLine(0, z, W, z, z % 100 === 0 ? 0.62 : z % 50 === 0 ? 0.36 : 0.16);
const OUT = 350;
const outside = (x, z) => x < -T || x > W + T || z < -T || z > D + T;
const fadeAt = (x, z) => {
  const dx = Math.max(-T - x, 0, x - (W + T));
  const dz = Math.max(-T - z, 0, z - (D + T));
  const t = Math.min(1, Math.hypot(dx, dz) / OUT);
  return 0.34 * (1 - t) * (1 - t);
};
for (let a = -OUT; a <= Math.max(W, D) + OUT; a += 50) {
  for (let b = -OUT; b < Math.max(W, D) + OUT; b += 25) {
    for (const [x0, z0, x1, z1] of [[a, b, a, b + 25], [b, a, b + 25, a]]) {
      if (x0 > W + OUT || z0 > D + OUT || x1 > W + OUT || z1 > D + OUT) continue;
      if (!outside((x0 + x1) / 2, (z0 + z1) / 2)) continue;
      const major = a % 100 === 0 ? 1.4 : 1;
      addGridLine(x0, z0, x1, z1, Math.min(1, fadeAt((x0 + x1) / 2, (z0 + z1) / 2) * major));
    }
  }
}
const gridGeometry = new THREE.BufferGeometry();
gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gridLines.flatMap((l) => l.p), 3));
gridGeometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(gridLines.length * 6), 3));
const gridMat = new THREE.LineBasicMaterial({ vertexColors: true, fog: false, toneMapped: false });
gridMat.clippingPlanes = CLIP;
const grid = new THREE.LineSegments(gridGeometry, gridMat);
scene.add(grid);
function colourGrid() {
  const c = new THREE.Color();
  const attr = gridGeometry.getAttribute('color');
  gridLines.forEach((l, i) => {
    c.copy(palette.bg).lerp(palette.grid, l.k);
    attr.setXYZ(i * 2, c.r, c.g, c.b);
    attr.setXYZ(i * 2 + 1, c.r, c.g, c.b);
  });
  attr.needsUpdate = true;
}
colourGrid();

// Wall fills: the walls you look at from inside get a faint skin; the ones between you and the
// room stay open.
const wallFills = [];
for (const wall of ['north', 'east', 'south', 'west']) {
  const len = wall === 'north' || wall === 'south' ? W : D;
  const openings = OPENINGS.filter((o) => o.wall === wall);
  const outline = [new THREE.Vector2(0, 0)];
  for (const o of openings.filter((p) => p.v0 === 0).sort((p, q) => p.u0 - q.u0)) {
    outline.push(new THREE.Vector2(o.u0, 0), new THREE.Vector2(o.u0, o.v1), new THREE.Vector2(o.u1, o.v1), new THREE.Vector2(o.u1, 0));
  }
  outline.push(new THREE.Vector2(len, 0), new THREE.Vector2(len, H), new THREE.Vector2(0, H));
  const shape = new THREE.Shape(outline);
  for (const o of openings.filter((p) => p.v0 > 0)) {
    shape.holes.push(new THREE.Path([new THREE.Vector2(o.u0, o.v0), new THREE.Vector2(o.u1, o.v0), new THREE.Vector2(o.u1, o.v1), new THREE.Vector2(o.u0, o.v1)]));
  }
  const g = new THREE.ShapeGeometry(shape);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = onWall(wall, pos.getX(i), pos.getY(i), 0);
    pos.setXYZ(i, x, y, z);
  }
  const mesh = new THREE.Mesh(g, wallMat);
  mesh.renderOrder = -1;
  mesh.userData.wall = wall;
  wallFills.push(mesh);
  scene.add(mesh);
}
/** Walls the camera looks through from outside: their skin is off and what hangs on them fades. */
const openWalls = new Set();
function updateWalls() {
  const p = camera.position;
  let changed = false;
  for (const m of wallFills) {
    const w = m.userData.wall;
    const inside = w === 'north' ? p.z > 0 : w === 'south' ? p.z < D : w === 'west' ? p.x > 0 : p.x < W;
    m.visible = inside && !settings.xray && realLevel < 1;
    if (inside === openWalls.has(w)) {
      changed = true;
      if (inside) openWalls.delete(w);
      else openWalls.add(w);
    }
  }
  if (changed) for (const item of ITEMS) if (item.wall) paint(item.id);
}

// Dimensions. The room's own (outside its walls) show only from outside or above the room.
const dims = new THREE.Group();
const outerDims = new THREE.Group();
dims.add(outerDims);
scene.add(dims);
const inRoom = (p) => p.x > 0 && p.x < W && p.z > 0 && p.z < D;
function updateOuterDims() {
  const p = camera.position;
  outerDims.visible = p.y > H + 20 || p.x < -60 || p.x > W + 60 || p.z < -60 || p.z > D + 60;
}
const dimMat = lineMat('dim', { linewidth: 1.1, transparent: true, opacity: 0.75, depthWrite: false, fog: false });
/** Every label in the scene, for the line-of-sight test: { obj, el, id }. */
const sceneLabels = [];
{
  const inner = [], outer = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (const d of DIMENSIONS) {
    const a = new THREE.Vector3(...d.a), b = new THREE.Vector3(...d.b);
    const isOuter = !inRoom(a) && !inRoom(b);
    const parts = isOuter ? outer : inner;
    const group = isOuter ? outerDims : dims;
    const dir = b.clone().sub(a).normalize();
    const side = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3().crossVectors(dir, up).normalize();
    const tick = dir.clone().add(side).normalize().multiplyScalar(5);
    parts.push({ line: [d.a, d.b] });
    for (const p of [a, b]) parts.push({ line: [p.clone().sub(tick).toArray(), p.clone().add(tick).toArray()] });
    for (const e of d.ext ?? []) parts.push({ line: e });
    const el = document.createElement('span');
    el.className = 'dim';
    el.textContent = d.text;
    const label = new CSS2DObject(el);
    label.position.copy(a).add(b).multiplyScalar(0.5);
    group.add(label);
    sceneLabels.push({ obj: label, el, id: null, ends: [a, b] });
  }
  dims.add(lines(lineGeometry(inner), dimMat, 5));
  outerDims.add(lines(lineGeometry(outer), dimMat, 5));
}

// Item labels
const tags = new THREE.Group();
scene.add(tags);
const tagEls = new Map();
const tagObjs = new Map();
for (const item of ITEMS.filter((i) => i.tag)) {
  const anchor = document.createElement('div');
  anchor.className = 'tag-anchor';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tag';
  button.textContent = item.tag;
  button.addEventListener('click', () => select(selected === item.id ? null : item.id));
  anchor.append(button);
  tagEls.set(item.id, button);
  const obj = new CSS2DObject(anchor);
  if (item.tagAt) obj.position.set(...item.tagAt);
  else {
    const b = boundsOf(item);
    obj.position.set((b[0] + b[3]) / 2, b[4] + 4, (b[2] + b[5]) / 2);
  }
  tags.add(obj);
  tagObjs.set(item.id, obj);
  sceneLabels.push({ obj, el: anchor, id: item.id });
}

/** Labels with a cabinet or a table between them and the camera step back. */
const sight = new THREE.Ray();
const at = new THREE.Vector3();
const onBox = new THREE.Vector3();
const cutBox = new THREE.Box3();
const along = new THREE.Vector3();
const looking = new THREE.Vector3();
/** A dimension seen nearly end-on (the room's height from above) says nothing. */
function endOn([a, b]) {
  along.copy(b).sub(a).normalize();
  looking.copy(controls.target).sub(camera.position).normalize();
  return Math.abs(along.dot(looking)) > 0.88;
}
/**
 * Where a ray first meets a solid box, or null. Under the section cut a box is drawn only up to
 * the cut and open on top, so a ray that would enter through the cut face looks into it.
 */
function hitSolid(ray, box, out) {
  if (!Number.isFinite(cut) || box.max.y <= cut) return ray.intersectBox(box, out);
  if (box.min.y >= cut) return null;
  cutBox.copy(box);
  cutBox.max.y = cut;
  const p = ray.intersectBox(cutBox, out);
  return p && p.y >= cut - 0.01 ? null : p;
}
function updateLabelSight() {
  for (const l of sceneLabels) {
    if (!l.obj.visible || !l.obj.parent.visible) continue;
    l.obj.getWorldPosition(at);
    l.el.classList.toggle('is-cut', at.y > cut || Boolean(l.ends && endOn(l.ends)));
    const far = at.distanceTo(camera.position) - 2;
    sight.set(camera.position, at.sub(camera.position).normalize());
    let behind = false;
    if (!settings.xray) {
      for (const b of blockers) {
        if (b.id === l.id || b.box.containsPoint(camera.position)) continue;
        if (hitSolid(sight, b.box, onBox) && onBox.distanceTo(camera.position) < far) {
          behind = true;
          break;
        }
      }
    }
    l.el.classList.toggle('is-behind', behind);
    l.behind = behind;
  }
  declutter();
}

/** Labels that would overlap a more important one hide: the picked item's first, then clear
 *  ones before faded ones, then TAG_ORDER, then the dimensions. */
const TAG_ORDER = ['table', 'oven', 'sink', 'fridge', 'c-drawers', 'dishwasher', 'microwave', 'chandelier', 'window', 'doorway'];
const screenAt = new THREE.Vector3();
function declutter() {
  const w = stage.clientWidth, h = stage.clientHeight;
  const rank = (l) => (l.id && l.id === selected ? -1000 : 0) + (l.behind ? 100 : 0) + (l.id ? TAG_ORDER.indexOf(l.id) : 50);
  const placed = [];
  for (const l of [...sceneLabels].sort((a, b) => rank(a) - rank(b))) {
    let crowded = false;
    let shown = l.obj.visible && !l.el.classList.contains('is-cut');
    for (let p = l.obj.parent; shown && p; p = p.parent) shown = p.visible;
    if (shown) {
      l.obj.getWorldPosition(screenAt).project(camera);
      if (screenAt.z < 1) {
        const x = ((screenAt.x + 1) / 2) * w, y = ((1 - screenAt.y) / 2) * h;
        const n = l.el.textContent.length;
        // Tags sit above their anchor; dimension labels are centred on theirs.
        const half = l.id ? (n * 7.6 + 16) / 2 : (n * 6.4 + 12) / 2;
        const r = l.id ? [x - half, y - 29, x + half, y - 6] : [x - half, y - 9, x + half, y + 9];
        crowded = placed.some((p) => r[0] < p[2] && r[2] > p[0] && r[1] < p[3] && r[3] > p[1]);
        if (!crowded) placed.push(r);
      }
    }
    l.el.classList.toggle('is-crowded', crowded);
  }
}

// The intro's scan ring: a bright outline that rises through the room.
const scan = new THREE.Group();
{
  const m = 4;
  const ring = { line: [[-T - m, 0, -T - m], [W + T + m, 0, -T - m], [W + T + m, 0, D + T + m], [-T - m, 0, D + T + m]], closed: true };
  const g = lineGeometry([ring]);
  scan.add(lines(g, lineMat('scan', { linewidth: 2, clip: false, fog: false }), 6));
  scan.add(lines(g, lineMat('scan', { linewidth: 14, transparent: true, opacity: 0.22, depthWrite: false, clip: false, fog: false }), 6));
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(W + 2 * T, D + 2 * T), meshMat('scan', { transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, clip: false }));
  sheet.rotation.x = -Math.PI / 2;
  sheet.position.set(W / 2, 0, D / 2);
  scan.add(sheet);
  scan.visible = false;
  scene.add(scan);
}

// ---------------------------------------------------------------------------------------------
// The surfaces: materials and light over the model (real.js), on in every view unless the
// Wireframe toggle is. They load just after the page and rise with the intro's scan; turned on
// later, they rise from the floor with the scan ring while the lines fade to faint edges; turned
// off, they sink away. realLevel runs from 0 (lines) to 1 (surfaces).

let real = null;
let realLoading = null;
let realOn = false;
let realLevel = 0;
let dress = null;
const EDGE = 0.3; // the faint edges' share of a line's own opacity
const EDGE_XRAY = 0.85; // with X-ray on, the surfaces are glass and the edges carry the model
const modeLabel = $('#mode');

function setReal(on) {
  if (on === realOn) return;
  realOn = on;
  modeLabel.textContent = on ? 'Surface model' : 'Wireframe survey';
  if (on && !real) {
    // Its code (materials, textures, lights) loads the first time only.
    realLoading ??= import('./real.js')
      .then(({ createReal }) => {
        real = createReal({ renderer, clippingPlanes: CLIP_REAL });
        real.setXray(settings.xray);
        scene.add(real.group);
        startDress();
      })
      .catch((err) => {
        // The wireframe stays; the toggle says so.
        console.error('The surfaces could not load', err);
        realLoading = null;
        realOn = false;
        modeLabel.textContent = 'Wireframe survey';
        settings.wire = true;
        applySettings();
      });
    return;
  }
  startDress();
}

function startDress() {
  const to = realOn ? 1 : 0;
  // During the intro the scan already reveals the model, surfaces and all.
  const dur = reduceMotion.matches || intro ? 0 : cssMs('--dur-deploy') * 2.2;
  if (!dur) {
    dress = null;
    applyLevel(to);
  } else {
    dress = { from: realLevel, to, t0: performance.now(), dur: dur * Math.abs(to - realLevel) };
  }
  requestRender();
}

function applyLevel(k) {
  realLevel = k;
  const h = -10 + (H + 40) * k;
  realBelow.constant = h;
  realAbove.constant = -h;
  if (real) real.group.visible = k > 0;
  occluders.visible = !settings.xray && k < 1;
  floor.visible = k < 1;
  if (!intro) {
    // The intro's scan ring doubles as the reveal's edge.
    scan.visible = Boolean(dress) && k > 0 && k < 1;
    scan.position.y = h;
  }
  const edge = settings.xray ? EDGE_XRAY : EDGE;
  for (const f of fades) {
    const b = f.m.userData.base;
    const to = f.edge ? b.opacity * edge : 0;
    f.m.opacity = b.opacity + (to - b.opacity) * k;
    const transparent = b.transparent || k > 0;
    if (f.m.transparent !== transparent) {
      f.m.transparent = transparent;
      f.m.needsUpdate = true;
    }
    f.m.visible = f.m.opacity > 0.002;
  }
}

function stepDress(now) {
  const k = dress.dur ? Math.min(1, Math.max(0, (now - dress.t0) / dress.dur)) : 1;
  const e = dress.to > dress.from ? 1 - Math.pow(1 - k, 2) : k * k;
  applyLevel(dress.from + (dress.to - dress.from) * e);
  if (k < 1) return true;
  dress = null;
  applyLevel(realLevel);
  return false;
}

// ---------------------------------------------------------------------------------------------
// Picking and the info card

const pickables = ITEMS.map((item) => {
  const boxes = pickBoxesOf(item).map((b) => new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5])));
  const volume = boxes.reduce((s, b) => s + (b.max.x - b.min.x) * (b.max.y - b.min.y) * (b.max.z - b.min.z), 0);
  return { id: item.id, boxes, volume };
});
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const hit = new THREE.Vector3();
function pick(clientX, clientY) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  let best = null, bestDist = Infinity, bestVolume = Infinity;
  for (const p of pickables) {
    for (const b of p.boxes) {
      if (b.containsPoint(raycaster.ray.origin)) continue; // the camera stands in it (the doorway)
      if (!hitSolid(raycaster.ray, b, hit)) continue;
      const d = hit.distanceTo(raycaster.ray.origin);
      // A near tie goes to the smaller item (the hob on the worktop, the can on the table).
      if (d < bestDist - 1 || (d < bestDist + 1 && p.volume < bestVolume)) {
        best = p.id;
        bestDist = d;
        bestVolume = p.volume;
      }
    }
  }
  return best;
}

let selected = null;
let hovered = null;
function paint(id) {
  const v = views.get(id);
  if (!v) return;
  const on = id === selected;
  const faded = !on && id !== hovered && openWalls.has(v.item.wall);
  const s = on ? SELECTED : faded ? FAINT : v.style;
  if (v.main) v.main.material = s.main;
  if (v.halo) {
    v.halo.material = on ? SELECTED.halo : id === hovered ? v.style.hover : v.style.halo;
    v.halo.visible = !faded;
  }
  if (v.ghost) {
    v.ghost.material = s.ghost;
    v.ghost.visible = !faded;
  }
  if (v.dash) v.dash.material = s.dash;
  const tag = tagObjs.get(id);
  if (tag) tag.visible = !faded;
  tagEls.get(id)?.classList.toggle('tag--on', on);
}

const info = $('#info');
const hint = $('#hint');
function select(id) {
  const prev = selected;
  selected = id;
  if (prev) paint(prev);
  if (id) paint(id);
  const item = ITEMS.find((i) => i.id === id);
  if (item) hint.classList.add('hint--gone');
  info.hidden = !item;
  if (item) {
    info.querySelector('.info__group').textContent = GROUP_NAMES[item.group];
    info.querySelector('.info__group').dataset.group = item.group;
    info.querySelector('.info__name').textContent = item.label;
    info.querySelector('.info__size').textContent = item.size;
    const note = info.querySelector('.info__note');
    note.textContent = item.note ?? '';
    note.hidden = !item.note;
    showProduct(PRODUCTS[item.id]);
    info.classList.remove('info--in');
    void info.offsetWidth; // restart the entry animation
    info.classList.add('info--in');
  }
  requestRender();
}
/** The card's Product section: what the photos showed this item to be, or nothing. */
const product = info.querySelector('.product');
function showProduct(p) {
  product.hidden = !p;
  if (!p) return;
  product.querySelector('.product__sure').textContent = p.sure;
  product.querySelector('.product__name').textContent = p.name;
  product.querySelector('.product__by').textContent = p.by;
}
info.querySelector('.info__close').addEventListener('click', () => select(null));

function hover(id) {
  if (id === hovered) return;
  const prev = hovered;
  hovered = id;
  if (prev) paint(prev);
  if (id) paint(id);
  renderer.domElement.style.cursor = id ? 'pointer' : '';
  requestRender();
}

// ---------------------------------------------------------------------------------------------
// Views and camera flights

let activeView = null;
let flight = null;
let intro = null;
const deg = THREE.MathUtils.degToRad;

/**
 * The bars over the top and bottom of the stage. The camera's view is shifted so its centre is
 * the middle of the free area between them, and fitted views fill that area.
 */
const insets = { top: 0, bottom: 0 };
function measureInsets(w, h) {
  insets.top = Math.min(h / 3, Math.max(0, $('.top').getBoundingClientRect().bottom));
  insets.bottom = Math.min(h / 3, Math.max(0, h - viewNav.getBoundingClientRect().top + 8));
  camera.setViewOffset(w, h, 0, (insets.bottom - insets.top) / 2, w, h);
}

/** A view's camera for this screen's shape: fitted views back off until the room fits. */
function resolveView(v) {
  const pos = new THREE.Vector3(...v.pos);
  const target = new THREE.Vector3(...v.target);
  if (v.fixed) target.sub(pos).setLength(LOOK_DIST).add(pos);
  const aspect = camera.aspect || 1;
  let fov = v.fov;
  if (v.fitBox) {
    // Back off until every corner of the box is inside the free area (5% margin).
    const h = stage.clientHeight || window.innerHeight;
    const free = Math.max(0.4, (h - insets.top - insets.bottom) / h);
    const tanV = (Math.tan(deg(fov) / 2) * free) / 1.05;
    const tanH = (Math.tan(deg(fov) / 2) * aspect) / 1.05;
    const from = aspect < 0.8 && v.tallPos ? new THREE.Vector3(...v.tallPos) : pos;
    const back = from.clone().sub(target).normalize();
    const right = new THREE.Vector3().crossVectors(camera.up, back).normalize();
    const up = new THREE.Vector3().crossVectors(back, right);
    const [x0, y0, z0, x1, y1, z1] = v.fitBox;
    let dist = 0;
    for (const x of [x0, x1]) {
      for (const y of [y0, y1]) {
        for (const z of [z0, z1]) {
          const q = new THREE.Vector3(x, y, z).sub(target);
          const depth = q.dot(back);
          dist = Math.max(dist, depth + Math.abs(q.dot(right)) / tanH, depth + Math.abs(q.dot(up)) / tanV);
        }
      }
    }
    pos.copy(target).addScaledVector(back, dist);
  } else if (aspect < 1.2) {
    // Inside the room on a tall screen: keep a landscape view's width, up to 90° tall.
    const halfWidth = Math.tan(deg(fov) / 2) * 1.5;
    fov = Math.min(90, THREE.MathUtils.radToDeg(2 * Math.atan(halfWidth / aspect)));
  }
  return { pos, target, fov };
}

function setCamera(c) {
  camera.position.copy(c.pos);
  controls.target.copy(c.target);
  camera.fov = c.fov;
  camera.updateProjectionMatrix();
  camera.lookAt(c.target);
}

// A fixed view (the doorway): the camera stays where it is and a drag or the arrow keys only turn
// it. OrbitControls is off meanwhile, since it always swings the camera round its target.
const LOOK_DIST = 320; // how far ahead the target sits; also sets the fog as for an orbit at that distance
const LOOK_PITCH = THREE.MathUtils.degToRad(85);
let lookFrom = null;
let lookTurned = false;
function setLook(view, to) {
  lookFrom = view.fixed ? to.pos.clone() : null;
  lookTurned = false;
  controls.enabled = !lookFrom;
  document.documentElement.classList.toggle('is-look', Boolean(lookFrom));
}
function lookAngles() {
  const d = controls.target.clone().sub(camera.position).normalize();
  return { yaw: Math.atan2(d.z, d.x), pitch: Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)) };
}
function lookTo(yaw, pitch) {
  const p = THREE.MathUtils.clamp(pitch, -LOOK_PITCH, LOOK_PITCH);
  camera.position.copy(lookFrom);
  controls.target.set(Math.cos(p) * Math.cos(yaw), Math.sin(p), Math.cos(p) * Math.sin(yaw)).multiplyScalar(LOOK_DIST).add(lookFrom);
  camera.lookAt(controls.target);
  lookTurned = true;
  requestRender();
}
/** Stops a flight; in a fixed view the camera lands at once, so the viewpoint stays put. */
function stopFlight() {
  if (flight && lookFrom) setCamera(flight.to);
  flight = null;
}

function flyTo(name, { instant = false } = {}) {
  const to = resolveView(VIEWS[name]);
  setLook(VIEWS[name], to);
  activeView = name;
  markViews();
  const dur = instant ? 0 : cssMs('--dur-deploy') * 1.6;
  if (!dur) {
    flight = null;
    setCamera(to);
  } else {
    flight = { from: { pos: camera.position.clone(), target: controls.target.clone(), fov: camera.fov }, to, t0: performance.now(), dur };
  }
  requestRender();
}

const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
function stepFlight(now) {
  const k = Math.min(1, Math.max(0, (now - flight.t0) / flight.dur));
  const e = ease(k);
  camera.position.lerpVectors(flight.from.pos, flight.to.pos, e);
  controls.target.lerpVectors(flight.from.target, flight.to.target, e);
  camera.fov = flight.from.fov + (flight.to.fov - flight.from.fov) * e;
  camera.updateProjectionMatrix();
  camera.lookAt(controls.target);
  if (k < 1) return true;
  flight = null;
  return false;
}

function startIntro() {
  const first = Object.keys(VIEWS)[0];
  const to = resolveView(VIEWS[first]);
  setLook(VIEWS[first], to);
  activeView = first;
  markViews();
  if (reduceMotion.matches) {
    setCamera(to);
    return;
  }
  const from = to.pos.clone().sub(to.target).multiplyScalar(1.45).applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.55).add(to.target);
  from.y += 120;
  setCamera({ pos: from, target: to.target, fov: to.fov });
  const now = performance.now();
  flight = { from: { pos: from, target: to.target.clone(), fov: to.fov }, to, t0: now + 120, dur: 2300 };
  intro = { t0: now, dur: 1900 };
  scanPlane.constant = -4;
  scan.visible = true;
  tags.visible = false;
  dims.visible = false;
}
function stepIntro(now) {
  const k = Math.min(1, (now - intro.t0) / intro.dur);
  const e = 1 - Math.pow(1 - k, 2);
  const h = -4 + (H + 14) * e;
  scanPlane.constant = h;
  scan.position.y = h;
  if (k < 1) return true;
  intro = null;
  scanPlane.constant = Number.isFinite(cut) ? cut : 1e6;
  scan.visible = false;
  applySettings();
  return false;
}

// ---------------------------------------------------------------------------------------------
// Rendering on demand

let frameRequest = 0;
function requestRender() {
  if (!frameRequest) frameRequest = requestAnimationFrame(frame);
}
const boot = $('#boot');
function frame(now) {
  frameRequest = 0;
  let again = false;
  if (intro) again = stepIntro(now) || again;
  if (flight) again = stepFlight(now) || again;
  if (dress) again = stepDress(now) || again;
  if (!lookFrom && controls.update()) again = true;
  if (!intro) {
    cut = lookFrom ? Infinity : sectionCut();
    scanPlane.constant = Number.isFinite(cut) ? cut : 1e6;
  }
  updateWalls();
  if (real && realLevel > 0) real.update(camera.position);
  updateOuterDims();
  updateLabelSight();
  const d = camera.position.distanceTo(controls.target);
  scene.fog.near = d * 0.6;
  scene.fog.far = d * 2.2 + 300;
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
  if (boot) boot.classList.add('boot--done');
  if (again) requestRender();
}
controls.addEventListener('change', requestRender);

function resize() {
  const w = stage.clientWidth || window.innerWidth;
  const h = stage.clientHeight || window.innerHeight;
  renderer.setSize(w, h);
  labelRenderer.setSize(w, h);
  camera.aspect = w / h;
  measureInsets(w, h);
  camera.updateProjectionMatrix();
  for (const m of lineMaterials) m.resolution.set(w, h);
  // An untouched preset view refits to the new shape (a phone turned sideways).
  if (activeView && !flight && !intro) {
    const to = resolveView(VIEWS[activeView]);
    if (lookFrom && lookTurned) setCamera({ pos: lookFrom, target: controls.target.clone(), fov: to.fov });
    else setCamera(to);
  }
  requestRender();
}
new ResizeObserver(resize).observe(stage);

// ---------------------------------------------------------------------------------------------
// Controls: views, toggles, keys, pointer

const viewNav = $('.views');
for (const [name, v] of Object.entries(VIEWS)) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'view';
  b.dataset.view = name;
  b.innerHTML = `<kbd class="view__key"></kbd><span class="view__label"></span>`;
  b.querySelector('.view__key').textContent = v.key;
  b.querySelector('.view__label').textContent = v.label;
  b.addEventListener('click', () => flyTo(name));
  viewNav.append(b);
}
function markViews() {
  for (const b of viewNav.children) b.setAttribute('aria-pressed', String(b.dataset.view === activeView));
}

function applySettings() {
  ghosts.visible = !settings.xray;
  real?.setXray(settings.xray);
  applyLevel(realLevel);
  if (!intro) {
    dims.visible = settings.dims;
    tags.visible = settings.labels;
  }
  for (const b of document.querySelectorAll('[data-toggle]')) b.setAttribute('aria-pressed', String(settings[b.dataset.toggle]));
  requestRender();
}
function toggle(key) {
  settings[key] = !settings[key];
  saveSettings();
  applySettings();
  if (key === 'wire') setReal(!settings.wire);
}
for (const b of document.querySelectorAll('[data-toggle]')) b.addEventListener('click', () => toggle(b.dataset.toggle));

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const view = Object.entries(VIEWS).find(([, v]) => v.key === e.key);
  if (view) {
    flyTo(view[0]);
    return;
  }
  const turn = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
  if (turn && lookFrom) {
    e.preventDefault();
    stopFlight();
    const { yaw, pitch } = lookAngles();
    const step = THREE.MathUtils.degToRad(5);
    lookTo(yaw + turn[0] * step, pitch + turn[1] * step);
    return;
  }
  const k = e.key.toLowerCase();
  if (k === 'd') toggle('dims');
  else if (k === 'l') toggle('labels');
  else if (k === 'x') toggle('xray');
  else if (k === 'w') toggle('wire');
  else if (e.key === 'Escape') select(null);
});

// A tap (or click) picks; a drag turns the view and leaves the preset. In a fixed view a drag
// looks around instead: the scene follows the finger, and the view stays the preset.
let gesture = null;
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => {
  if (!gesture) gesture = { x: e.clientX, y: e.clientY, t: performance.now(), pointers: new Set(), moved: false, id: e.pointerId };
  gesture.pointers.add(e.pointerId);
  if (gesture.pointers.size > 1) gesture.moved = true;
  stopFlight();
  intro && stepIntro(Infinity);
  if (lookFrom && gesture.pointers.size === 1) {
    gesture.look = lookAngles();
    canvas.setPointerCapture(e.pointerId);
  }
  hint.classList.add('hint--gone');
});
canvas.addEventListener('pointermove', (e) => {
  if (gesture && !gesture.moved && Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > 6) {
    gesture.moved = true;
    if (!lookFrom) {
      activeView = null;
      markViews();
    }
  }
  if (gesture?.look && lookFrom && e.pointerId === gesture.id && gesture.pointers.size === 1) {
    const perPx = THREE.MathUtils.degToRad(camera.fov) / (canvas.clientHeight || 1);
    lookTo(gesture.look.yaw - (e.clientX - gesture.x) * perPx, gesture.look.pitch + (e.clientY - gesture.y) * perPx);
  }
  if (!gesture && e.pointerType === 'mouse') hover(pick(e.clientX, e.clientY));
});
function endGesture(e) {
  if (!gesture) return;
  gesture.pointers.delete(e.pointerId);
  if (gesture.pointers.size) return;
  const tap = !gesture.moved && performance.now() - gesture.t < 600 && e.type === 'pointerup';
  gesture = null;
  if (tap) {
    const id = pick(e.clientX, e.clientY);
    select(id === selected ? null : id);
  }
}
canvas.addEventListener('pointerup', endGesture);
canvas.addEventListener('pointercancel', endGesture);
canvas.addEventListener('pointerleave', () => hover(null));
canvas.addEventListener('wheel', () => {
  if (lookFrom) return; // a fixed view has no zoom
  activeView = null;
  markViews();
  flight = null;
  hint.classList.add('hint--gone');
}, { passive: true });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// The app's theme, if it changes in another tab.
function retheme() {
  readPalette();
  for (const m of lineMaterials) m.color.copy(palette[m.userData.key]);
  for (const m of meshMaterials) m.color.copy(palette[m.userData.key]);
  scene.fog.color.copy(palette.bg);
  colourGrid();
  requestRender();
}
window.addEventListener('storage', (e) => {
  if (e.key !== THEME_KEY) return;
  if (e.newValue === 'nv') document.documentElement.dataset.theme = 'nv';
  else delete document.documentElement.dataset.theme;
  retheme();
});

// ---------------------------------------------------------------------------------------------

applySettings();
resize();
startIntro();
setReal(!settings.wire);
requestRender();
// The title's web font changes the bar's height once it loads.
document.fonts?.ready.then(resize);
