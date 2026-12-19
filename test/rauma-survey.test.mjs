// The kitchen survey (rauma/survey.mjs): each method recovers a synthetic scene it was given only as
// pixels, and the saved measurements still run and agree with themselves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMeasurements, doorwayCamera, solveDoorway, fit1d, solveTable, modelCamera, solveTop, survey, compareWithModel } from '../rauma/survey.mjs';

const near = (actual, expected, tol, what) => assert.ok(Math.abs(actual - expected) <= tol, `${what}: ${actual} is not within ${tol} of ${expected}`);
const real = loadMeasurements();

test('survey: the doorway solve recovers a synthetic camera, worktop and units', () => {
  const F = 1520;
  const size = [1659, 2212];
  const vanishingPoint = [size[0] / 2, 930]; // no yaw, so one pixel row holds every gap
  const truth = { h: 127, worktop: 91, edge: 268 };
  const a = real.assumed;
  const cam = doorwayCamera({ size, focalPx: F, vanishingPoint }, truth.h);
  const P = (p) => cam.project(p);
  const fronts = truth.edge + a.doorFrontSetBack;
  const gapRow = P([fronts, 0, 85]).v;
  const m = {
    can: real.can,
    assumed: a,
    doorway: {
      size,
      focalPx: F,
      vanishingPoint,
      worktopFrontV: P([truth.edge, 0, truth.worktop]).v,
      worktopBackV: P([truth.edge + a.worktopDepth, 0, truth.worktop]).v,
      floorUnderPlinthV: P([truth.edge + a.doorFrontSetBack + a.plinthRecess, 0, 0]).v,
      canWidthPx: (F * real.can.diameter) / P([truth.edge + a.canFromWorktopEdge, a.canSideOffset, truth.worktop + real.can.height / 2]).depth,
      gapRowV: gapRow,
      gaps: { ovenLeft: P([fronts, -66, 85]).u, ovenRight: P([fronts, -6, 85]).u, narrowRight: P([fronts, 24, 85]).u },
      drawerRunWorktopEdge: [150, 190].map((x) => {
        const p = P([x, 25, truth.worktop]);
        return [p.u, p.v];
      }),
      onDrawerRunFronts: { fridgeWest: (({ u, v }) => [u, v])(P([70, 25 + a.doorFrontSetBack, 100])) },
      onFloor: { mark: (({ u, v }) => [u, v])(P([200, -30, 0])) },
      onPlaneX: { mark: (({ u, v }) => [u, v, 297])(P([297, -40, 150])) },
    },
  };
  const r = solveDoorway(m);
  near(r.camera.height, truth.h, 0.01, 'camera height');
  near(r.worktopHeight, truth.worktop, 0.01, 'worktop height');
  near(r.worktopEdgeX, truth.edge, 0.01, 'worktop edge');
  near(r.ovenWidth, 60, 0.01, 'oven');
  near(r.narrowWidth, 30, 0.01, 'narrow cabinet');
  near(r.drawerRun.edgeY, 25, 0.01, 'drawer run edge');
  near(r.onFronts.fridgeWest.X, 70, 0.01, 'fridge west edge');
  near(r.onFloor.mark.X, 200, 0.01, 'floor point X');
  near(r.onFloor.mark.Y, -30, 0.01, 'floor point Y');
  near(r.onPlaneX.mark.Z, 150, 0.01, 'wall point height');
  near(r.roomWidth, truth.edge + a.worktopDepth - (70 - a.tallCabinetWidth), 0.01, 'room width');
  for (const v of r.residualsPx) near(v, 0, 0.01, 'residual');
});

test('survey: the 1-D perspective fit is exact for a projective map and finds a point between', () => {
  const map = (u) => (2.5 * u - 40) / (0.0004 * u + 1);
  const known = [100, 400, 900, 1500, 2000].map((u) => [u, map(u)]);
  const { at, residuals } = fit1d(known);
  for (const r of residuals) near(r, 0, 1e-6, 'residual');
  near(at(1234), map(1234), 1e-6, 'interpolated');
});

test('survey: the table solve recovers a synthetic table and its scale from the can', () => {
  const F = 1520;
  const size = [2212, 1659];
  const [cx, cy] = [size[0] / 2, size[1] / 2];
  const tilt = (55 * Math.PI) / 180;
  const across = [1, 0, 0];
  const along = [0, -Math.sin(tilt), Math.cos(tilt)];
  const up = [0, -Math.cos(tilt), -Math.sin(tilt)]; // towards the camera
  const origin = [-40, 40, 120];
  const at = (w, l, h) => origin.map((o, i) => o + w * across[i] + l * along[i] + h * up[i]);
  const px = ([X, Y, Z]) => [cx + (F * X) / Z, cy + (F * Y) / Z];
  const mid = at(40, 60, real.can.height / 2);
  const m = {
    can: real.can,
    table: {
      size,
      focalPx: F,
      corners: { nearLeft: px(at(0, 0, 0)), nearRight: px(at(80, 0, 0)), farLeft: px(at(0, 120, 0)), farRight: px(at(80, 120, 0)) },
      canWidthPx: (F * real.can.diameter) / mid[2],
      canMidHeight: px(mid),
      widthUsed: 80,
      points: { blindBottomLeft: [...px(at(-15, 150, 27)), 27], blindBottomRight: [...px(at(135, 150, 27)), 27] },
    },
  };
  const r = solveTable(m);
  near(r.cornerAngle, 90, 1e-6, 'corner angle');
  near(r.ratio, 1.5, 1e-6, 'length over width');
  near(r.widthFromCan, 80, 1e-6, 'width from the can');
  near(r.lengthFromCan, 120, 1e-6, 'length from the can');
  near(r.points.blindBottomLeft.w, -15, 1e-6, 'point across');
  near(r.points.blindBottomLeft.l, 150, 1e-6, 'point along');
  near(r.blindWidth, 150, 1e-6, 'blind width');
  near(r.tableToWindowWall, 30, 1e-6, 'gap to the wall');
  assert.ok(r.cameraHeight > 0, 'camera above the table');
  // A wrong width only rescales the table; the can still gives 80.
  near(solveTable({ ...m, table: { ...m.table, widthUsed: 70 } }).widthFromCan, 80, 1e-6, 'width from the can, other start');
});

test('survey: the top solve recovers a synthetic camera, cabinets, ceiling, boxing and doorway', () => {
  const truth = { top: 207, bottom: 137, ceiling: 243, crown: 4, worktop: 91, box: { depth: 22, north: 205, south: 262 } };
  const a = real.assumed;
  const wall = 323;
  const fronts = wall - a.wallCabinetDepth;
  const size = [2212, 1659];
  const cam = modelCamera({ size, pos: [14, 211, 279], yaw: 0.02, pitch: 0.015, roll: 0.03, f: 1505 });
  const px = (p) => {
    const { u, v } = cam.project(p);
    return [u, v];
  };
  const along = (x, y, zs) => zs.map((z) => px([x, y, z]));
  const T = truth;
  const m = {
    assumed: a,
    top: {
      sinkWallX: wall,
      p14: {
        size,
        gaps: [130, 190, 250].map((z) => ({ z, at: [px([fronts, 195, z]), px([fronts, 150, z])] })),
        cabinetTop: along(fronts, T.top, [20, 120, 220, 250]),
        cabinetBottom: along(fronts, T.bottom, [20, 120]),
        worktopBack: along(wall, T.worktop, [60, 100, 230]),
        worktopFront: along(wall - a.worktopDepth, T.worktop, [60, 100, 230]),
        ceilingAtWall: along(wall - T.crown, T.ceiling, [150, 250]),
        crownBottom: along(wall, T.ceiling - T.crown, [150, 250]),
        boxNorthEdge: [px([wall - T.box.depth, 228, T.box.north])],
        boxSouthEdge: [px([wall - T.box.depth, 228, T.box.south]), px([wall - T.box.depth, 215, T.box.south])],
      },
      // Square-on views: a side 22 deep on a 36 tall boxing, 2 cm of it the cap; on the doorway wall,
      // 5 px per cm, levelled rows with a slope the solve takes back out.
      p15: { sideWidthPx: [[900, 900 + (22 / 36) * 360]], capTopV: 500, capBottomV: 520, boxBottomV: 860 },
      p13: {
        casingTop: [[1000, 900 + 5 * (T.top - 206)], [1400, 900 + 5 * (T.top - 206) - 8]],
        openingTop: [[1000, 900 + 5 * (T.top - 201)], [1400, 900 + 5 * (T.top - 201) - 8]],
        ceiling: [1000, 900 - 5 * (T.ceiling - T.top)],
        crownBottom: [1000, 900 - 5 * (T.ceiling - T.crown - T.top)],
        tallTopAtWall: [1000, 900],
      },
    },
  };
  const r = solveTop(m, T.worktop);
  assert.ok(r.rmsPx < 1e-4, `fit ${r.rmsPx} px`);
  near(r.camera.focalPx, 1505, 1e-3, 'focal length');
  near(r.wallCabinetTop, T.top, 1e-4, 'cabinet top');
  near(r.wallCabinetBottom, T.bottom, 1e-4, 'cabinet bottom');
  near(r.ceiling, T.ceiling, 1e-4, 'ceiling');
  near(r.crown, T.crown, 1e-4, 'crown');
  near(r.box.depth, 22, 1e-4, 'boxing depth');
  near(r.box.cap, 2, 1e-4, 'cap');
  near(r.box.north, T.box.north, 1e-3, 'boxing north side');
  near(r.box.south, T.box.south, 1e-3, 'boxing south side');
  near(r.doorway.casingTop, 206, 1e-6, 'casing top');
  near(r.doorway.openingTop, 201, 1e-6, 'opening top');
  near(r.doorway.crown, T.crown, 1e-6, 'crown on the doorway wall');
});

test('survey: the saved top readings give a 240 cm ceiling and 209 cm cabinet tops', () => {
  const r = survey(real).top;
  assert.ok(r.rmsPx < 1.5, `P14 fit ${r.rmsPx} px`);
  near(r.ceiling, 240, 1.5, 'ceiling');
  near(r.wallCabinetTop, 209, 1.5, 'wall cabinets top');
  near(r.wallCabinetBottom, 138, 1.5, 'wall cabinets bottom');
});

test('survey: the saved measurements run, fit themselves and compare with the model', async () => {
  const r = survey(real);
  const numbers = [];
  JSON.stringify(r, (k, v) => (typeof v === 'number' ? (numbers.push([k, v]), v) : v));
  for (const [k, v] of numbers) assert.ok(Number.isFinite(v), `${k} is ${v}`);
  for (const v of [...r.sinkRun.base.residuals, ...r.sinkRun.wall.residuals]) assert.ok(Math.abs(v) < 2, `sink run residual ${v}`);
  near(r.table.cornerAngle, 90, 2, 'table corner angle');
  const rows = await compareWithModel(r);
  assert.ok(rows.length > 20);
  for (const row of rows) assert.ok(Number.isFinite(row.calc) && Number.isFinite(row.model), row.what);
});
