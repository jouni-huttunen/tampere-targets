// The Rauma kitchen survey: turns the pixel coordinates in measurements.json into centimetres and
// compares them with the model (web/rauma/model.js). Run `npm run rauma:survey` (or
// `node rauma/survey.mjs [measurements file]`). Node built-ins only.
//
// Three methods (see rauma/README.md):
//   1. Doorway camera (P12, 1x): a pinhole camera with a known focal length, its pitch and yaw from a
//      vanishing point, and its height, the worktop's height and distance solved from four
//      measurements (worktop front and back edges, the floor under the plinth, the can's width).
//   2. Sink run (P10): a 1-D perspective fit, u -> distance along a straight edge, from points whose
//      positions are known. Needs no focal length.
//   3. Table (P5): a rectangle seen in perspective gives its shape, its corner angle (a check on the
//      focal length) and the camera's pose; the can on it gives the scale.
//   4. The top (P14, P15, P13): a full pinhole camera (position, angles, focal length) for P14, solved
//      with the wall cabinets' top and bottom, the ceiling and the crown from known edges; then ratios
//      on faces seen square-on in P15 (the duct boxing's depth) and P13 (the doorway's head).
//
// Model axes: x from the doorway wall to the sink and oven wall, y up, z from the window wall to
// the fridge wall, in cm.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const MEASUREMENTS = path.join(here, 'measurements.json');

/** measurements.json without its "_" notes. */
export function loadMeasurements(file = MEASUREMENTS) {
  const strip = (v) => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith('_')).map(([k, x]) => [k, strip(x)]));
    return v;
  };
  return strip(JSON.parse(readFileSync(file, 'utf8')));
}

// ------------------------------------------------------------------------------------------------
// Small linear algebra

/** Solves A x = b by Gaussian elimination with partial pivoting. */
export function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
    [M[i], M[p]] = [M[p], M[i]];
    for (let k = i + 1; k < n; k++) {
      const f = M[k][i] / M[i][i];
      for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j];
    }
  }
  const x = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j];
    x[i] = s / M[i][i];
  }
  return x;
}

/** Gauss-Newton least squares: f(x) returns the residuals; numeric Jacobian. */
export function leastSquares(f, x0, iterations = 200) {
  let x = x0.slice();
  for (let it = 0; it < iterations; it++) {
    const r = f(x);
    const J = x.map((_, j) => {
      const d = x.slice();
      d[j] += 1e-4;
      return f(d).map((v, i) => (v - r[i]) / 1e-4);
    });
    const n = x.length;
    const A = Array.from({ length: n }, () => Array(n).fill(0));
    const g = Array(n).fill(0);
    for (let i = 0; i < r.length; i++) {
      for (let a = 0; a < n; a++) {
        g[a] += J[a][i] * r[i];
        for (let b = 0; b < n; b++) A[a][b] += J[a][i] * J[b][i];
      }
    }
    for (let a = 0; a < n; a++) A[a][a] += 1e-9;
    const dx = solveLinear(A, g.map((v) => -v));
    x = x.map((v, i) => v + dx[i]);
    if (Math.hypot(...dx) < 1e-9) break;
  }
  return x;
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => a.map((v, i) => v - b[i]);
const norm = (a) => Math.hypot(...a);
const unit = (a) => {
  const n = norm(a);
  return a.map((v) => v / n);
};
const deg = (rad) => (rad * 180) / Math.PI;

// ------------------------------------------------------------------------------------------------
// 1. Doorway camera (P12)

/**
 * A level-ish pinhole camera at (0, 0, h) in a frame with X forward, Y right, Z up; pitched down by
 * theta and turned right by psi, both read from the vanishing point of lines running along X.
 */
export function doorwayCamera({ size: [W, H], focalPx: F, vanishingPoint: [vu, vv] }, h = 0) {
  const cx = W / 2;
  const cy = H / 2;
  const theta = Math.atan((cy - vv) / F);
  const psi = Math.atan((vu - cx) / F);
  const cam = { F, cx, cy, theta, psi, h };
  cam.project = ([X, Y, Z]) => {
    const xr = X * Math.cos(psi) + Y * Math.sin(psi);
    const yr = -X * Math.sin(psi) + Y * Math.cos(psi);
    const zr = Z - cam.h;
    const depth = xr * Math.cos(theta) - zr * Math.sin(theta);
    const up = xr * Math.sin(theta) + zr * Math.cos(theta);
    return { u: cx + (F * yr) / depth, v: cy - (F * up) / depth, depth };
  };
  cam.ray = (u, v) => {
    const a = (u - cx) / F;
    const b = -(v - cy) / F;
    const d0 = [Math.cos(theta) + b * Math.sin(theta), a, -Math.sin(theta) + b * Math.cos(theta)];
    return [d0[0] * Math.cos(psi) - d0[1] * Math.sin(psi), d0[0] * Math.sin(psi) + d0[1] * Math.cos(psi), d0[2]];
  };
  /** Where the ray through pixel (u, v) meets the plane X = x0, Y = y0 or Z = z0. */
  cam.onX = (u, v, x0) => {
    const d = cam.ray(u, v);
    const t = x0 / d[0];
    return { X: x0, Y: t * d[1], Z: cam.h + t * d[2] };
  };
  cam.onY = (u, v, y0) => {
    const d = cam.ray(u, v);
    const t = y0 / d[1];
    return { X: t * d[0], Y: y0, Z: cam.h + t * d[2] };
  };
  cam.onZ = (u, v, z0) => {
    const d = cam.ray(u, v);
    const t = (z0 - cam.h) / d[2];
    return { X: t * d[0], Y: t * d[1], Z: z0 };
  };
  return cam;
}

/** Solves P12: camera height, worktop height and the sink run worktop's front edge (X). */
export function solveDoorway(m) {
  const d = m.doorway;
  const a = m.assumed;
  const cam = doorwayCamera(d);
  const residuals = ([h, worktop, edge]) => {
    cam.h = h;
    const canDepth = cam.project([edge + a.canFromWorktopEdge, a.canSideOffset, worktop + m.can.height / 2]).depth;
    return [
      cam.project([edge, 0, worktop]).v - d.worktopFrontV,
      cam.project([edge + a.worktopDepth, 0, worktop]).v - d.worktopBackV,
      ((d.focalPx * m.can.diameter) / canDepth - d.canWidthPx) * 3,
      cam.project([edge + a.doorFrontSetBack + a.plinthRecess, 0, 0]).v - d.floorUnderPlinthV,
    ];
  };
  const [h, worktop, edge] = leastSquares(residuals, [140, 90, 265]);
  const res = residuals([h, worktop, edge]);
  cam.h = h;

  const fronts = edge + a.doorFrontSetBack;
  const gap = (u) => cam.onX(u, d.gapRowV, fronts);
  const ovenL = gap(d.gaps.ovenLeft);
  const ovenR = gap(d.gaps.ovenRight);
  const narrowR = gap(d.gaps.narrowRight);

  // The fridge wall's drawer run: its worktop edge (Y), its door fronts 2 cm behind, its wall 62 behind.
  const edgePts = d.drawerRunWorktopEdge.map(([u, v]) => cam.onZ(u, v, worktop));
  const runEdgeY = edgePts.reduce((s, p) => s + p.Y, 0) / edgePts.length;
  const runFrontsY = runEdgeY + a.doorFrontSetBack;
  const fridgeWallY = runEdgeY + a.worktopDepth;

  const onFronts = Object.fromEntries(Object.entries(d.onDrawerRunFronts).map(([k, [u, v]]) => [k, cam.onY(u, v, runFrontsY)]));
  const onFloor = Object.fromEntries(Object.entries(d.onFloor).map(([k, [u, v]]) => [k, cam.onZ(u, v, 0)]));
  const onPlaneX = Object.fromEntries(Object.entries(d.onPlaneX).map(([k, [u, v, x]]) => [k, cam.onX(u, v, x)]));

  // Into the model: the doorway wall sits one tall cabinet west of the fridge; z from the fridge wall's fronts.
  const doorwayWallX = onFronts.fridgeWest.X - a.tallCabinetWidth;
  const sinkWallX = edge + a.worktopDepth;
  const zOffset = a.southUnitFrontZ - runFrontsY;
  const toModel = ({ X, Y, Z }) => ({ x: X - doorwayWallX, y: Z, z: Y + zOffset });

  return {
    camera: { height: h, pitch: deg(cam.theta), yaw: deg(cam.psi), model: toModel({ X: 0, Y: 0, Z: h }) },
    residualsPx: res,
    worktopHeight: worktop,
    worktopEdgeX: edge,
    sinkWallX,
    ovenWidth: ovenR.Y - ovenL.Y,
    narrowWidth: narrowR.Y - ovenR.Y,
    cornerDepth: fridgeWallY - narrowR.Y,
    drawerRun: { edgeY: runEdgeY, frontsY: runFrontsY, wallY: fridgeWallY },
    onFronts,
    onFloor,
    onPlaneX,
    doorwayWallX,
    roomWidth: sinkWallX - doorwayWallX,
    toModel,
    cam,
  };
}

// ------------------------------------------------------------------------------------------------
// 2. Sink run (P10): 1-D perspective fit

/**
 * Fits distance = (a u + b) / (c u + 1) through [[u, distance], ...] by linear least squares
 * (a u + b - c u d = d); any straight edge seen by any pinhole camera maps this way.
 */
export function fit1d(known) {
  const A = Array.from({ length: 3 }, () => Array(3).fill(0));
  const g = Array(3).fill(0);
  for (const [u, d] of known) {
    const row = [u, 1, -u * d];
    for (let i = 0; i < 3; i++) {
      g[i] += row[i] * d;
      for (let j = 0; j < 3; j++) A[i][j] += row[i] * row[j];
    }
  }
  const [a, b, c] = solveLinear(A, g);
  const at = (u) => (a * u + b) / (c * u + 1);
  return { at, residuals: known.map(([u, d]) => at(u) - d) };
}

export function solveSinkRun(m) {
  const { base, wall } = m.sinkRun;
  const baseFit = fit1d(base.known);
  const wallFit = fit1d(wall.known);
  // Check: fitted from the gaps alone, where does the drawer unit's far end land? (70 cm is measured, not assumed.)
  const [first, ...gaps] = base.known;
  const gapFit = fit1d(gaps.map(([u, d]) => [u, d - gaps[0][1]]));
  return {
    base: { residuals: baseFit.residuals, query: Object.fromEntries(Object.entries(base.query).map(([k, u]) => [k, baseFit.at(u)])) },
    wall: { residuals: wallFit.residuals, query: Object.fromEntries(Object.entries(wall.query).map(([k, u]) => [k, wallFit.at(u)])) },
    drawerUnitFromGaps: -gapFit.at(first[0]),
  };
}

// ------------------------------------------------------------------------------------------------
// 3. Table (P5): metric rectangle

export function solveTable(m) {
  const t = m.table;
  const [W, H] = t.size;
  const F = t.focalPx;
  const cx = W / 2;
  const cy = H / 2;
  const P = t.corners;
  const ray = ([u, v]) => [(u - cx) / F, (v - cy) / F, 1];
  const line = (p, q) => cross([...p, 1], [...q, 1]);
  const vanish = (l1, l2) => cross(l1, l2);
  const dir = (v) => unit([v[0] - cx * v[2], v[1] - cy * v[2], F * v[2]]);
  const along = dir(vanish(line(P.nearLeft, P.farLeft), line(P.nearRight, P.farRight)));
  const across = dir(vanish(line(P.nearLeft, P.nearRight), line(P.farLeft, P.farRight)));
  const cornerAngle = deg(Math.acos(Math.abs(dot(along, across))));
  // The table plane is n . X = 1 (up to scale), n chosen so the table lies in front of the camera.
  let n = cross(along, across);
  if (dot(n, ray(P.nearLeft)) < 0) n = n.map((v) => -v);
  const onPlane = (p) => {
    const r = ray(p);
    const s = 1 / dot(n, r);
    return r.map((v) => v * s);
  };
  const C = Object.fromEntries(Object.entries(P).map(([k, p]) => [k, onPlane(p)]));
  const near = norm(sub(C.nearRight, C.nearLeft));
  const far = norm(sub(C.farRight, C.farLeft));
  const left = norm(sub(C.farLeft, C.nearLeft));
  const right = norm(sub(C.farRight, C.nearRight));
  const ratio = (left + right) / (near + far);

  /** The table frame for a given table width: w across, l along, h up; and a pixel at a height. */
  const frame = (width) => {
    const k = width / ((near + far) / 2);
    const NL = C.nearLeft.map((v) => v * k);
    const ew = unit(sub(C.nearRight, C.nearLeft));
    const el = unit(sub(C.farLeft, C.nearLeft));
    let up = unit(cross(ew, el));
    if (dot(up, NL) > 0) up = up.map((v) => -v);
    const toTable = (X) => {
      const d = sub(X, NL);
      return { w: dot(d, ew), l: dot(d, el), h: dot(d, up), depth: X[2] };
    };
    const at = ([u, v], dh) => {
      const r = ray([u, v]);
      const s = (dh + dot(NL, up)) / dot(r, up);
      return toTable(r.map((x) => x * s));
    };
    return { k, toTable, at, camera: toTable([0, 0, 0]) };
  };

  // Scale from the can: find the width at which the can's axis, at mid-height, is as far away as
  // its pixel width says (depth = F * diameter / width in px).
  const canDepth = (F * m.can.diameter) / t.canWidthPx;
  let width = t.widthUsed;
  for (let i = 0; i < 50; i++) width *= canDepth / frame(width).at(t.canMidHeight, m.can.height / 2).depth;

  const used = frame(t.widthUsed);
  const points = Object.fromEntries(Object.entries(t.points).map(([k, [u, v, dh]]) => [k, used.at([u, v], dh)]));
  const bl = points.blindBottomLeft;
  const br = points.blindBottomRight;
  return {
    cornerAngle,
    ratio,
    widthFromCan: width,
    lengthFromCan: width * ratio,
    widthUsed: t.widthUsed,
    lengthUsed: t.widthUsed * ratio,
    cameraHeight: used.camera.h,
    viewFromVertical: deg(Math.acos(Math.abs(n[2]) / norm(n))),
    points,
    blindWidth: Math.hypot(br.w - bl.w, br.l - bl.l),
    tableToWindowWall: (bl.l + br.l) / 2 - t.widthUsed * ratio,
    tableSkew: deg(Math.atan2(bl.l - br.l, br.w - bl.w)),
    blindLeftOfTable: -bl.w,
  };
}

// ------------------------------------------------------------------------------------------------
// 4. The top (P14, P15, P13)

/**
 * A pinhole camera in model coordinates (x east, y up, z south) at pos, looking along yaw (0 = east,
 * positive towards the fridge wall), pitched up by pitch, rolled by roll (positive: level lines
 * fall to the right), focal length f px, principal point at the image's centre. Angles in radians.
 */
export function modelCamera({ size: [W, H], pos, yaw, pitch, roll, f }) {
  const fwd = [Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw)];
  const right0 = [-Math.sin(yaw), 0, Math.cos(yaw)];
  const up0 = cross(right0, fwd);
  const right = right0.map((v, i) => v * Math.cos(roll) + up0[i] * Math.sin(roll));
  const up = up0.map((v, i) => v * Math.cos(roll) - right0[i] * Math.sin(roll));
  const project = (p) => {
    const d = sub(p, pos);
    const depth = dot(d, fwd);
    return { u: W / 2 + (f * dot(d, right)) / depth, v: H / 2 - (f * dot(d, up)) / depth, depth };
  };
  const ray = (u, v) => fwd.map((c, i) => c + ((u - W / 2) / f) * right[i] - ((v - H / 2) / f) * up[i]);
  /** Where the ray through pixel (u, v) meets the upright plane x = x0. */
  const onX = (u, v, x0) => {
    const d = ray(u, v);
    const t = (x0 - pos[0]) / d[0];
    return [x0, pos[1] + t * d[1], pos[2] + t * d[2]];
  };
  return { project, ray, onX };
}

/** Signed distance (px) from pixel q to the image of the 3-D line through a and b. */
function offLine(cam, a, b, [u, v]) {
  const A = cam.project(a);
  const B = cam.project(b);
  const dx = B.u - A.u;
  const dy = B.v - A.v;
  return ((u - A.u) * dy - (v - A.v) * dx) / Math.hypot(dx, dy);
}

/**
 * P14 sees the sink and oven wall nearly square-on from just above the fridge wall's units. Its
 * camera (position, yaw, pitch, roll, focal length) is solved together with the wall cabinets' top
 * and bottom, the ceiling and the crown moulding, from edges whose positions are known: the gaps
 * between the 60 cm wall cabinets, and the worktop's back and front edges at the measured worktop
 * height. Then P15 (the duct boxing's side, square-on) gives the boxing's depth and cap, the boxing's
 * edges in P14 its width, and P13 (the doorway wall, square-on) the doorway's head.
 */
export function solveTop(m, worktopHeight) {
  const t = m.top;
  const a = m.assumed;
  const p = t.p14;
  const wall = t.sinkWallX;
  const fronts = wall - a.wallCabinetDepth;
  const worktopFront = wall - a.worktopDepth;
  const along = (x, y) => [[x, y, 0], [x, y, 300]]; // a level line along the wall, at x and height y
  const residuals = ([xc, h, zc, yaw, pitch, roll, f, top, bottom, ceiling, crown]) => {
    const cam = modelCamera({ size: p.size, pos: [xc, h, zc], yaw, pitch, roll, f });
    const r = [];
    for (const g of p.gaps) for (const q of g.at) r.push(offLine(cam, [fronts, 150, g.z], [fronts, 200, g.z], q));
    for (const q of p.cabinetTop) r.push(offLine(cam, ...along(fronts, top), q));
    for (const q of p.cabinetBottom) r.push(offLine(cam, ...along(fronts, bottom), q));
    for (const q of p.worktopBack) r.push(offLine(cam, ...along(wall, worktopHeight), q));
    for (const q of p.worktopFront) r.push(offLine(cam, ...along(worktopFront, worktopHeight), q));
    // The crown meets the ceiling as far out from the wall as it reaches down it (a 45° cove).
    for (const q of p.ceilingAtWall) r.push(offLine(cam, ...along(wall - crown, ceiling), q));
    for (const q of p.crownBottom) r.push(offLine(cam, ...along(wall, ceiling - crown), q));
    return r;
  };
  const x0 = [10, 215, 280, 0, 0, 0.03, 1500, 210, 138, 240, 3];
  const x = leastSquares(residuals, x0);
  const res = residuals(x);
  const [xc, h, zc, yaw, pitch, roll, f, top, bottom, ceiling, crown] = x;
  const cam = modelCamera({ size: p.size, pos: [xc, h, zc], yaw, pitch, roll, f });

  // P15: the boxing's north side, seen square-on, is as many boxing-heights deep as it is wide.
  const s = t.p15;
  const sideWidth = s.sideWidthPx.reduce((sum, [l, r]) => sum + r - l, 0) / s.sideWidthPx.length;
  const sideHeight = s.boxBottomV - s.capTopV;
  const boxDepth = (sideWidth / sideHeight) * (ceiling - top);
  const capHeight = ((s.capBottomV - s.capTopV) / sideHeight) * (ceiling - top);
  // P14: the boxing's front edges, on its front plane.
  const boxFront = wall - boxDepth;
  const edgeZ = (pts) => pts.reduce((sum, [u, v]) => sum + cam.onX(u, v, boxFront)[2], 0) / pts.length;
  const boxNorth = edgeZ(p.boxNorthEdge);
  const boxSouth = edgeZ(p.boxSouthEdge);

  // P13: rows on the doorway wall, square-on, levelled to one column with the casing's slope.
  const d = t.p13;
  const slope = (d.casingTop[1][1] - d.casingTop[0][1]) / (d.casingTop[1][0] - d.casingTop[0][0]);
  const level = ([u, v]) => v - slope * (u - d.casingTop[0][0]);
  const tallTopV = level(d.tallTopAtWall);
  const perCm = (tallTopV - level(d.ceiling)) / (ceiling - top); // tall units' tops = the wall cabinets' (P13, P15)
  const below = (q) => top - (level(q) - tallTopV) / perCm;

  return {
    camera: { x: xc, height: h, z: zc, yaw: deg(yaw), pitch: deg(pitch), roll: deg(roll), focalPx: f },
    residualsPx: res,
    rmsPx: Math.sqrt(res.reduce((sum, v) => sum + v * v, 0) / res.length),
    wallCabinetTop: top,
    wallCabinetBottom: bottom,
    ceiling,
    crown,
    box: { depth: boxDepth, front: boxFront, cap: capHeight, north: boxNorth, south: boxSouth, width: boxSouth - boxNorth },
    doorway: {
      casingTop: below(d.casingTop[0]),
      openingTop: (below(d.openingTop[0]) + below(d.openingTop[1])) / 2,
      crown: (level(d.crownBottom) - level(d.ceiling)) / perCm,
    },
    cam,
  };
}

// ------------------------------------------------------------------------------------------------
// Against the model

export async function compareWithModel(results) {
  const { ITEMS, ROOM, OPENINGS, boundsOf } = await import('../web/rauma/model.js');
  const item = (id) => {
    const found = ITEMS.find((i) => i.id === id);
    if (!found) throw new Error(`model.js has no item "${id}"`);
    return boundsOf(found);
  };
  const width = (id, axis) => item(id)[axis + 3] - item(id)[axis];
  const X = 0;
  const Y = 1;
  const Z = 2;
  const { doorway: d, sinkRun: s, table: t, top } = results;
  const f = d.onFronts;
  const door = OPENINGS.find((o) => o.id === 'doorway');
  const toX = (p) => d.toModel(p).x;
  const win = OPENINGS.find((o) => o.id === 'window');
  return [
    ['Room width (doorway wall to sink wall)', d.roomWidth, ROOM.width, 'P12'],
    ['Room depth (window wall to fridge wall)', s.base.queryCorner + d.cornerDepth, ROOM.depth, 'P10 + P12'],
    ['Worktop height', d.worktopHeight, item('worktop')[Y + 3], 'P12'],
    ['Oven width', d.ovenWidth, width('oven', Z), 'P12'],
    ['Narrow cabinet width', d.narrowWidth, width('narrow', Z), 'P12'],
    ['Corner cabinet (narrow cabinet to fridge wall)', d.cornerDepth, width('corner-b', Z), 'P12'],
    ['Drawer unit by the window', s.drawerUnitFromGaps, width('b-drawers', Z), 'P10'],
    ['Sink, window-side edge (z)', s.base.query.sinkLeft, item('sink')[Z], 'P10'],
    ['Sink, oven-side edge (z)', s.base.query.sinkRight, item('sink')[Z + 3], 'P10'],
    ['Hob, oven-side end (z)', s.base.query.hobRight, item('hob')[Z + 3], 'P10'],
    ['Coffee maker, window side (z)', s.base.query.coffeeMakerLeft, item('coffee')[Z], 'P10'],
    ['Coffee maker, far side (z)', s.base.query.coffeeMakerRight, item('coffee')[Z + 3], 'P10'],
    ['Hood, window side (z)', s.wall.query.hoodLeft, item('hood')[Z], 'P10'],
    ['Hood, far side (z)', s.wall.query.hoodRight, item('hood')[Z + 3], 'P10'],
    ['Wall cabinet 1, window side (z)', s.wall.query.cabinet1Start, item('wc-1')[Z], 'P10: a gap (P16–P18)'],
    ['Wall cabinet 5, far end (z)', s.wall.query.cabinet5End, item('wc-5')[Z + 3], 'P10'],
    ['Wall cabinets, bottom', d.onPlaneX.wallCabinetBottom.Z, item('wc-1')[Y], 'P12'],
    ['Wall cabinets, top', d.onPlaneX.wallCabinetTop.Z, item('wc-1')[Y + 3], 'P12'],
    ['Crown line at the sink wall vs ceiling', d.onPlaneX.crownAtWall.Z, ROOM.height, 'P12'],
    ['Wall cabinets, bottom', top.wallCabinetBottom, item('wc-1')[Y], 'P14'],
    ['Wall cabinets, top', top.wallCabinetTop, item('wc-1')[Y + 3], 'P14'],
    ['Tall units, top (= the wall cabinets\' top)', top.wallCabinetTop, item('fridge')[Y + 3], 'P14 + P13, P15'],
    ['Ceiling', top.ceiling, ROOM.height, 'P14'],
    ['Duct boxing, depth', top.box.depth, width('soffit', X), 'P15 + P14'],
    ['Duct boxing, window side (z)', top.box.north, item('soffit')[Z], 'P14'],
    ['Duct boxing, far side (z)', top.box.south, item('soffit')[Z + 3], 'P14'],
    ['Doorway, height of the opening', top.doorway.openingTop, door.v1, 'P13 + P14'],
    ['Fridge, doorway side (x)', toX(f.fridgeWest), item('fridge')[X], 'P12 (sets the wall)'],
    ['Fridge, drawer side (x)', toX(f.fridgeEast), item('fridge')[X + 3], 'P12'],
    ['Wide drawer unit, far end (x)', toX(f.drawerEast), item('c-drawers')[X + 3], 'P12'],
    ['Corner filler, far end (x)', toX(f.fillerEast), item('filler')[X + 3], 'P12'],
    ['Table width', t.widthFromCan, width('table', X), 'P5 (can)'],
    ['Table length', t.lengthFromCan, width('table', Z), 'P5 (can)'],
    ['Table, window-wall gap (z)', t.tableToWindowWall, item('table')[Z], 'P5'],
    ['Table, west side (x) from the window edge', win.u0 + t.blindLeftOfTable, item('table')[X], 'P5'],
    ['Window (blind) width', t.blindWidth, win.u1 - win.u0, 'P5'],
  ].map(([what, calc, model, from]) => ({ what, calc, model, diff: model - calc, from }));
}

// ------------------------------------------------------------------------------------------------
// Report

export function survey(m = loadMeasurements()) {
  const doorway = solveDoorway(m);
  const sinkRun = solveSinkRun(m);
  sinkRun.base.queryCorner = m.sinkRun.base.known.at(-1)[1];
  const table = solveTable(m);
  const top = solveTop(m, doorway.worktopHeight);
  return { doorway, sinkRun, table, top };
}

const n1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : String(v));
const pad = (s, w) => String(s).padEnd(w);
const padL = (s, w) => String(s).padStart(w);

export async function report(m = loadMeasurements()) {
  const r = survey(m);
  const { doorway: d, sinkRun: s, table: t } = r;
  const out = [];
  const say = (line = '') => out.push(line);

  say('RAUMA KITCHEN SURVEY');
  say(`can Ø ${m.can.diameter} cm · all lengths in cm`);
  say();
  say('1. Doorway camera (P12, 1x, F = ' + m.doorway.focalPx + ' px)');
  say(`   camera ${n1(d.camera.height)} high, pitched ${n1(d.camera.pitch)}° down, turned ${n1(d.camera.yaw)}° right`);
  say(`   residuals (px): ${d.residualsPx.map(n1).join(' / ')}  (worktop front, back, can width ×3, floor)`);
  say(`   worktop height ${n1(d.worktopHeight)}, its front edge ${n1(d.worktopEdgeX)} ahead, sink wall at ${n1(d.sinkWallX)}`);
  say(`   oven ${n1(d.ovenWidth)} wide, narrow cabinet ${n1(d.narrowWidth)}, corner (narrow cabinet to fridge wall) ${n1(d.cornerDepth)}`);
  say(`   fridge wall's run: worktop edge Y ${n1(d.drawerRun.edgeY)}, fronts ${n1(d.drawerRun.frontsY)}, wall ${n1(d.drawerRun.wallY)}`);
  say(`   doorway wall at X ${n1(d.doorwayWallX)} (fridge's west edge minus ${m.assumed.tallCabinetWidth}) -> room width ${n1(d.roomWidth)}`);
  const cm = d.camera.model;
  say(`   camera in the model: x ${n1(cm.x)}, y ${n1(cm.y)}, z ${n1(cm.z)}`);
  say('   on the fridge wall\'s fronts (model x, height):');
  for (const [k, p] of Object.entries(d.onFronts)) say(`     ${pad(k, 26)} x ${padL(n1(d.toModel(p).x), 6)}  h ${padL(n1(p.Z), 6)}`);
  say('   on the floor (model x, z):');
  for (const [k, p] of Object.entries(d.onFloor)) {
    const q = d.toModel(p);
    say(`     ${pad(k, 26)} x ${padL(n1(q.x), 6)}  z ${padL(n1(q.z), 6)}`);
  }
  say('   on upright planes (model z, height):');
  for (const [k, p] of Object.entries(d.onPlaneX)) say(`     ${pad(k, 26)} z ${padL(n1(d.toModel(p).z), 6)}  h ${padL(n1(p.Z), 6)}`);
  say();
  say('2. Sink run (P10, 1-D perspective fit; z from the window wall)');
  say(`   base residuals: ${s.base.residuals.map(n1).join(' / ')}`);
  say(`   drawer unit from the gaps alone: ${n1(s.drawerUnitFromGaps)} wide`);
  for (const [k, z] of Object.entries(s.base.query)) say(`     ${pad(k, 26)} z ${padL(n1(z), 6)}`);
  say(`   wall cabinet residuals: ${s.wall.residuals.map(n1).join(' / ')}`);
  for (const [k, z] of Object.entries(s.wall.query)) say(`     ${pad(k, 26)} z ${padL(n1(z), 6)}`);
  say();
  say('3. Table (P5, F = ' + m.table.focalPx + ' px)');
  say(`   corner angle ${n1(t.cornerAngle)}° (90 when the focal length is right), length / width ${t.ratio.toFixed(3)}`);
  say(`   from the can: ${n1(t.widthFromCan)} × ${n1(t.lengthFromCan)}; with the width ${t.widthUsed}: × ${n1(t.lengthUsed)}`);
  say(`   camera ${n1(t.cameraHeight)} above the top, ${n1(t.viewFromVertical)}° from vertical`);
  say(`   blind ${n1(t.blindWidth)} wide; its left edge ${n1(t.blindLeftOfTable)} beyond the table's side; the table ${n1(t.tableToWindowWall)} from the wall, turned ${n1(t.tableSkew)}°`);
  say();
  const p = r.top;
  const c = p.camera;
  say('4. The top (P14 camera, F solved; P15 and P13 square-on ratios)');
  say(`   P14 camera at x ${n1(c.x)}, z ${n1(c.z)}, ${n1(c.height)} high; yaw ${n1(c.yaw)}°, pitch ${n1(c.pitch)}° up, roll ${n1(c.roll)}°, F ${n1(c.focalPx)} px`);
  say(`   residuals: ${p.residualsPx.length} edge readings, RMS ${n1(p.rmsPx)} px, worst ${n1(Math.max(...p.residualsPx.map(Math.abs)))} px`);
  say(`   wall cabinets ${n1(p.wallCabinetBottom)} to ${n1(p.wallCabinetTop)} (${n1(p.wallCabinetTop - p.wallCabinetBottom)} tall); ceiling ${n1(p.ceiling)}; crown moulding ${n1(p.crown)}`);
  say(`   duct boxing (P15): ${n1(p.box.depth)} deep (front at x ${n1(p.box.front)}), cap ${n1(p.box.cap)}; (P14) z ${n1(p.box.north)} to ${n1(p.box.south)}, ${n1(p.box.width)} wide`);
  say(`   doorway wall (P13): casing top ${n1(p.doorway.casingTop)}, opening ${n1(p.doorway.openingTop)} high, crown ${n1(p.doorway.crown)}`);
  say();
  say('Against web/rauma/model.js (diff = model - survey; * = over 3 cm)');
  const rows = await compareWithModel(r);
  for (const row of rows) {
    const flag = Math.abs(row.diff) > 3 ? '*' : ' ';
    say(`  ${flag} ${pad(row.what, 46)} survey ${padL(n1(row.calc), 6)}  model ${padL(n1(row.model), 6)}  diff ${padL((row.diff >= 0 ? '+' : '') + n1(row.diff), 6)}  ${row.from}`);
  }
  return out.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(await report(loadMeasurements(process.argv[2] ?? MEASUREMENTS)));
}
