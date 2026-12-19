// The Rauma kitchen as data, in centimetres. Pure JS (no three.js) so node:test can check it.
//
// Axes: x runs from the doorway wall (0) to the sink and oven wall (ROOM.width), y is up from the
// floor, z runs from the window wall (0) to the fridge and drawer wall (ROOM.depth).
//
// How it was measured (2026-12-12, docs/03-design.md §8.5): the 1x photo from the doorway
// (Galaxy S24+ main camera, focal length 1520 px at 1659 x 2212) solved for the camera with the
// can on the worktop for scale; the oven came out at 61 cm, the 30 cm cabinet at 30.0. The sink
// run's units come from a perspective fit along the run (70 / 60 / 60 / 60 / 30, residuals under
// 0.5 cm), the table from its top's perspective with the can on it (its corners meet at 90.0°),
// and the window from two photos that agree on the blind's width (155 cm). Expect about ±5 cm.
// The top (P13-P15, photos from up at the cabinet tops): a camera solved square-on to the sink
// wall puts the wall cabinets at 138-209, the ceiling at 240 with a 3 cm crown moulding, and the duct
// boxing 19 deep and 58.5 wide; the tall units' tops are level with the wall cabinets'. The wall
// cabinets stop 10 cm short of the window wall (P10, with P16-P18 showing the can in the gap).
// The photos, every pixel read from them and the calculations are in rauma/ (README there;
// `npm run rauma:survey` reruns them and compares the results with this file).

export const ROOM = { width: 323, depth: 342, height: 240, wall: 12 };

/** The crown moulding where the walls meet the ceiling: this far down the wall and out along the ceiling. */
export const CROWN = 3;

/** The top of the wall cabinets and of the tall units (level with each other). */
const TOP = 209;

/** Seen from straight above, everything over this height is cut away (as in a floor plan). */
export const SECTION_CUT = 150;

export const WALLS = {
  north: 'Window wall',
  east: 'Sink and oven wall',
  south: 'Fridge and drawer wall',
  west: 'Doorway wall',
};

/** Holes in the walls. u runs along the wall (z on west/east walls, x on north/south), v is height. */
export const OPENINGS = [
  { id: 'doorway', wall: 'west', u0: 183, u1: 273, v0: 0, v1: 202.5 },
  { id: 'window', wall: 'north', u0: 72, u1: 227, v0: 88, v1: 205 },
];

// ---------------------------------------------------------------------------------------------
// Part builders. A part is { box: [x0, y0, z0, x1, y1, z1] } (drawn as its 12 edges and used for
// picking and hidden lines), { line: [[x, y, z], ...], closed? } (a polyline), { circle: [cx, y,
// cz, r] } (horizontal), { cyl: [cx, cz, r, y0, y1] } (an upright cylinder's outline) or
// { prism: { pts: [[x, z], ...], y0, y1 } } (an upright extruded outline, e.g. the L worktop).

const box = (x0, y0, z0, x1, y1, z1) => ({ box: [x0, y0, z0, x1, y1, z1] });
const line = (pts, closed = false) => ({ line: pts, closed });
const dashed = (pts, closed = false) => ({ line: pts, closed, dashed: true });
/** Rectangle on the plane x = const (a front facing the room from the east wall). */
const rectX = (x, z0, z1, y0, y1) => line([[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]], true);
/** Rectangle on the plane z = const (a front on the window or back wall). */
const rectZ = (z, x0, x1, y0, y1) => line([[x0, y0, z], [x0, y1, z], [x1, y1, z], [x1, y0, z]], true);
/** Rectangle on the plane y = const (seen from above). */
const rectY = (y, x0, x1, z0, z1) => line([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], true);
/** Bar handle on a front at x (facing -x): legs at zc ± len/2, bar 3 cm proud. */
const handleX = (x, zc, y, len) => line([[x, y, zc - len / 2], [x - 3, y, zc - len / 2], [x - 3, y, zc + len / 2], [x, y, zc + len / 2]]);
/** Bar handle on a front at z (facing -z). */
const handleZ = (z, xc, y, len) => line([[xc - len / 2, y, z], [xc - len / 2, y, z - 3], [xc + len / 2, y, z - 3], [xc + len / 2, y, z]]);
/** Upright bar handle on a front at x. */
const vHandleX = (x, z, y0, y1) => line([[x, y0, z], [x - 3, y0, z], [x - 3, y1, z], [x, y1, z]]);

const INSET = 0.4; // door gaps

/** A base or wall unit on the east wall: carcass box, its fronts and handles. */
function eastUnit(z0, z1, y0, y1, fronts = [[y0, y1]], extra = []) {
  const x = 263;
  return [box(x, y0, z0, 323, y1, z1), ...fronts.map(([a, b]) => rectX(x - 0.3, z0 + INSET, z1 - INSET, a + INSET, b - INSET)), ...extra];
}
/** A unit on the back wall (fronts at z = 282 for base and tall units). */
function southUnit(x0, x1, y0, y1, frontZ, fronts = [[y0, y1]], extra = []) {
  return [box(x0, y0, frontZ, x1, y1, 342), ...fronts.map(([a, b]) => rectZ(frontZ - 0.3, x0 + INSET, x1 - INSET, a + INSET, b - INSET)), ...extra];
}

function chair(id, label, zc, facing) {
  // Seat 44 x 44 at 45 cm, backrest to 80 cm; facing +x (west side) or -x (east side).
  const west = facing > 0;
  const back0 = west ? 55 : 212, back1 = back0 + 3;
  const front0 = west ? 99 : 168, front1 = front0 + 3;
  const seat0 = west ? 57 : 168, seat1 = seat0 + 45;
  const z0 = zc - 22, z1 = zc + 22;
  return {
    id, label, group: 'furniture', size: '45 × 44 cm, seat at 45 cm',
    parts: [
      box(seat0, 42, z0, seat1, 45, z1),
      box(back0, 50, z0, back1, 80, z1),
      box(back0, 0, z0, back1, 50, z0 + 3), box(back0, 0, z1 - 3, back1, 50, z1),
      box(front0, 0, z0, front1, 42, z0 + 3), box(front0, 0, z1 - 3, front1, 42, z1),
      // webbing on the seat and the back
      ...[-14, -5, 4, 13].map((dz) => line([[seat0 + 2, 45.2, zc + dz], [seat1 - 2, 45.2, zc + dz]])),
      ...[58, 66, 74].map((y) => line([[west ? back0 - 0.2 : back1 + 0.2, y, z0 + 2], [west ? back0 - 0.2 : back1 + 0.2, y, z1 - 2]])),
    ],
  };
}

function cylinder(cx, cz, r, y0, y1) {
  return { cyl: [cx, cz, r, y0, y1] };
}

function chandelier(cx, cz) {
  const parts = [
    { circle: [cx, ROOM.height - 0.5, cz, 6] },
    line([[cx, ROOM.height - 0.5, cz], [cx, 203, cz]]),
    { circle: [cx, 199, cz, 7] },
    line([[cx, 203, cz], [cx, 195, cz]]),
  ];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + Math.PI / 10;
    const at = (r, y) => [cx + r * Math.cos(a), y, cz + r * Math.sin(a)];
    // A curved arm out to the candle cup, then the candle.
    parts.push(line([at(0, 197), at(8, 191), at(16, 188), at(24, 189), at(29, 192), at(30, 195)]));
    parts.push({ circle: [at(30, 195)[0], 195, at(30, 195)[2], 2.6] });
    parts.push(line([at(30, 195), at(30, 207)]));
    parts.push(line([at(30, 207), at(30, 210)], false));
    // Crystal drops
    parts.push(line([at(16, 188), at(16, 179)]));
    parts.push(line([at(29, 192), at(29, 184)]));
    parts.push(line([at(5, 194), at(5, 176)]));
  }
  return parts;
}

// ---------------------------------------------------------------------------------------------
// Items: everything drawn and pickable. group picks the colour: structure, cabinet, appliance,
// furniture, fixture, light, reference. tag: the short name shown when Labels is on (over the item, or at tagAt). wall: it hangs on that wall, and
// fades with it when the camera looks through the wall from outside.

export const ITEMS = [
  // Structure and fixtures
  {
    id: 'doorway', label: 'Doorway to the hall', group: 'structure', tag: 'Doorway', wall: 'west', size: '90 × 202.5 cm opening, casing to 208 cm',
    note: 'Your 1× doorway photo was taken from here, 127 cm up; it carries the scale.',
    parts: [
      line([[0.6, 0, 176], [0.6, 208, 176], [0.6, 208, 280], [0.6, 0, 280]]),
      line([[0.6, 0, 183], [0.6, 202.5, 183], [0.6, 202.5, 273], [0.6, 0, 273]]),
    ],
    pick: [-12, 0, 176, 1, 208, 280],
  },
  {
    id: 'switch', label: 'Light switches', group: 'fixture', wall: 'west', size: '2 plates, 8 × 8 cm',
    parts: [box(0, 104, 163, 1.5, 112, 171), box(0, 117, 163, 1.5, 125, 171)],
  },
  {
    id: 'window', label: 'Window', group: 'fixture', tag: 'Window', wall: 'north', size: '155 × 117 cm, sill at 88 cm',
    note: 'The blind is 155 cm wide in both the table photo and the wide photo.',
    parts: [
      box(70, 85, 0, 229, 88, 6),
      rectZ(-7, 72, 227, 88, 205),
      line([[149.5, 88, -7], [149.5, 205, -7]]),
    ],
    pick: [70, 85, -8, 229, 205, 1],
  },
  {
    id: 'blind', label: 'Roller blind and sheer', group: 'fixture', wall: 'north', size: '155 cm wide',
    parts: [box(72, 99, 2, 227, 198, 3.2), box(71, 98, 1.6, 228, 100, 4), dashed([[78, 98, 3], [78, 86, 3], [226, 86, 3], [226, 98, 3]])],
  },
  {
    id: 'valance', label: 'Curtain valance', group: 'fixture', wall: 'north', size: '228 cm wide',
    note: 'Hangs from a rod just under the crown moulding.',
    parts: [box(59, 202, 4, 287, 234.5, 7), line([[55, 236, 5.5], [291, 236, 5.5]])],
  },
  {
    id: 'hatch', label: 'Vent hatch', group: 'fixture', wall: 'north', size: '41 × 106 cm',
    parts: [rectZ(0.4, 229, 270, 96, 202), rectZ(0.6, 232, 267, 99, 199), box(234, 160, 0.4, 237, 166, 3)],
    pick: [229, 96, -1, 270, 202, 3],
  },
  {
    id: 'clock', label: 'Wall clock', group: 'fixture', wall: 'north', size: '26 × 26 cm',
    parts: [box(32.5, 161.5, 0, 58.5, 187.5, 4), line([[45.5, 174.5, 4.3], [45.5, 182.5, 4.3]]), line([[45.5, 174.5, 4.3], [51.5, 171.5, 4.3]])],
  },
  {
    id: 'soffit', label: 'Duct boxing', group: 'structure', size: '58.5 × 19 cm, to the ceiling',
    note: 'Off-centre: from over the hood to the next cabinet. A 3.5 cm cap moulding runs round its top.',
    parts: [box(304, TOP, 207.5, 323, ROOM.height, 266), box(303, ROOM.height - 3.5, 206.5, 323, ROOM.height, 267)],
  },

  // Sink and oven wall (east), from the window
  {
    id: 'b-drawers', label: 'Drawer unit', group: 'cabinet', size: '70 × 60 cm, 3 drawers',
    note: 'Wider than the others: 70 cm in the perspective fit along the run.',
    parts: eastUnit(0, 70, 10, 89, [[73, 89], [49, 73], [10, 49]], [handleX(262.5, 35, 84, 32), handleX(262.5, 35, 69, 32), handleX(262.5, 35, 45, 32)]),
  },
  {
    id: 'sink-cab', label: 'Sink cabinet', group: 'cabinet', size: '60 × 60 cm',
    parts: eastUnit(70, 130, 10, 89, undefined, [handleX(262.5, 100, 85, 34)]),
  },
  {
    id: 'dishwasher', label: 'Dishwasher (integrated)', group: 'appliance', tag: 'Dishwasher', size: '60 cm',
    parts: eastUnit(130, 190, 10, 89, undefined, [handleX(262.5, 160, 84, 32)]),
  },
  {
    id: 'oven', label: 'Oven and hob', group: 'appliance', tag: 'Oven', tagAt: [268, 96, 220], size: '60 cm, under the hob',
    note: 'Measured 61 cm against the can: the scale check for the whole model.',
    parts: [
      box(263, 10, 190, 323, 89, 250),
      rectX(262.7, 190.4, 249.6, 22, 82),
      line([[262.6, 74, 191], [262.6, 74, 249]]),
      rectX(262.5, 212, 228, 76, 80),
      rectX(262.5, 198, 242, 30, 66),
      handleX(262.5, 220, 70, 46),
      rectX(262.7, 190.4, 249.6, 10.4, 21.6),
      handleX(262.5, 220, 17, 24),
    ],
  },
  {
    id: 'narrow', label: 'Narrow cabinet', group: 'cabinet', size: '30 × 60 cm',
    note: 'Measured 30.0 cm next to the oven.',
    parts: eastUnit(250, 280, 10, 89, undefined, [vHandleX(262.5, 254, 64, 84)]),
  },
  {
    id: 'corner-b', label: 'Corner cabinet', group: 'cabinet', size: '62 × 60 cm, blind corner',
    parts: [box(263, 10, 280, 323, 89, 342)],
  },
  {
    id: 'worktop', label: 'Worktop', group: 'cabinet', size: '62 cm deep, top at 92 cm',
    note: 'Height solved from the doorway photo: 92 cm.',
    parts: [{ prism: { pts: [[261, 0], [323, 0], [323, 342], [123, 342], [123, 280], [261, 280]], y0: 89, y1: 92 } }],
  },
  {
    id: 'hob', label: 'Induction hob', group: 'appliance', size: '59 × 52 cm',
    parts: [
      box(266, 92, 190.5, 318, 92.6, 249.5),
      { circle: [282, 92.8, 205, 8] }, { circle: [282, 92.8, 234, 10] },
      { circle: [304, 92.8, 205, 7] }, { circle: [304, 92.8, 234, 8] },
    ],
  },
  {
    id: 'sink', label: 'Sink and tap', group: 'appliance', tag: 'Sink', size: 'Bowl about 50 × 40 cm',
    parts: [
      rectY(92.2, 271, 313, 74, 124),
      box(275, 72, 78, 309, 92, 120),
      { circle: [292, 72.2, 99, 3] },
      line([[317, 92, 99], [317, 119, 99], [316, 124.5, 99], [312.5, 127.5, 99], [308, 127, 99], [305.5, 123, 99], [305.5, 120, 99]]),
      line([[317, 112, 99], [317, 112, 93.5]]),
    ],
  },
  {
    id: 'coffee', label: 'Coffee maker', group: 'appliance', size: '29 × 36 cm, 37 cm tall',
    parts: [box(289, 92, 11, 318, 95, 47), box(304, 95, 13, 318, 129, 25), box(290, 121, 26, 316, 127, 45), cylinder(300, 36, 7, 95, 113)],
  },
  {
    id: 'paper', label: 'Paper towel holder', group: 'fixture', size: '11 × 30 cm',
    parts: [cylinder(306, 141, 5.5, 92, 122), line([[306, 92, 141], [306, 126, 141]])],
  },
  {
    id: 'wc-1', label: 'Wall cabinet', group: 'cabinet', size: '60 × 35 cm, 138–209 cm',
    note: 'Stops 10 cm short of the window wall.',
    parts: [box(288, 138, 10, 323, TOP, 70), rectX(287.7, 10.4, 69.6, 138.4, TOP - 0.4)],
  },
  { id: 'wc-2', label: 'Wall cabinet', group: 'cabinet', size: '60 × 35 cm', parts: [box(288, 138, 70, 323, TOP, 130), rectX(287.7, 70.4, 129.6, 138.4, TOP - 0.4)] },
  { id: 'wc-3', label: 'Wall cabinet', group: 'cabinet', size: '60 × 35 cm', parts: [box(288, 138, 130, 323, TOP, 190), rectX(287.7, 130.4, 189.6, 138.4, TOP - 0.4)] },
  { id: 'wc-4', label: 'Wall cabinet over the hood', group: 'cabinet', size: '60 × 35 cm', parts: [box(288, 138, 190, 323, TOP, 250), rectX(287.7, 190.4, 249.6, 138.4, TOP - 0.4)] },
  { id: 'wc-5', label: 'Wall cabinet', group: 'cabinet', size: '57 × 35 cm', parts: [box(288, 138, 250, 323, TOP, 307), rectX(287.7, 250.4, 306.6, 138.4, TOP - 0.4)] },
  {
    id: 'hood', label: 'Cooker hood', group: 'appliance', size: '60 cm, slide-out',
    parts: [box(274, 132, 191, 288, 138, 249), line([[274, 134.5, 196], [274, 134.5, 244]])],
  },
  {
    id: 'led', label: 'LED strips', group: 'light', size: 'Under the wall cabinets',
    parts: [
      line([[290, 137.6, 11], [290, 137.6, 189]]),
      line([[290, 137.6, 251], [290, 137.6, 306]]),
      line([[124, 137.6, 309], [288, 137.6, 309]]),
    ],
    pick: [286, 136, 10, 294, 139, 312],
  },

  // Fridge and drawer wall (south), from the oven wall's corner towards the doorway
  { id: 'filler', label: 'Corner filler', group: 'cabinet', size: '20 cm', parts: southUnit(243, 263, 10, 89, 282) },
  {
    id: 'c-drawers', label: 'Wide drawer unit', group: 'cabinet', tag: 'Drawers', size: '120 × 60 cm, 3 drawers',
    note: 'One 120 cm stack: its handles sit at its centre in the doorway photo.',
    parts: southUnit(123, 243, 10, 89, 282, [[74, 89], [50, 74], [10, 50]], [handleZ(281.5, 183, 82, 24), handleZ(281.5, 183, 67.5, 24), handleZ(281.5, 183, 40, 24)]),
  },
  {
    id: 'fridge', label: 'Fridge-freezer', group: 'appliance', tag: 'Fridge', size: '63 × 60 cm, 209 cm tall',
    note: 'Integrated: freezer door below 85 cm, fridge door above.',
    parts: southUnit(60, 123, 10, TOP, 282, [[85, TOP], [10, 85]], [handleZ(281.5, 108, 90, 26), handleZ(281.5, 108, 80, 26)]),
  },
  {
    id: 'pantry', label: 'Tall cabinet', group: 'cabinet', size: '60 × 60 cm, 209 cm tall',
    note: 'Its width is assumed: no photo shows its far side.',
    parts: southUnit(0, 60, 10, TOP, 282),
  },
  { id: 'wc-corner', label: 'Corner wall cabinet', group: 'cabinet', size: '60 × 35 cm', parts: [box(263, 138, 307, 323, TOP, 342), rectZ(306.7, 263.4, 287.6, 138.4, TOP - 0.4)] },
  { id: 'wc-6', label: 'Wall cabinet', group: 'cabinet', size: '80 × 35 cm, 2 doors', parts: [box(183, 138, 307, 263, TOP, 342), rectZ(306.7, 183.4, 222.6, 138.4, TOP - 0.4), rectZ(306.7, 223.4, 262.6, 138.4, TOP - 0.4)] },
  {
    id: 'microwave', label: 'Microwave (built-in)', group: 'appliance', tag: 'Microwave', tagAt: [153, 157, 300], size: '60 cm unit, 38 cm tall',
    parts: [box(123, 138, 307, 183, 176, 342), rectZ(306.7, 125, 181, 139.5, 175), rectZ(306.5, 129, 165, 143, 171), rectZ(306.5, 169, 178, 147, 167)],
  },
  { id: 'wc-mw', label: 'Cabinet over the microwave', group: 'cabinet', size: '60 × 35 cm', parts: [box(123, 176, 307, 183, TOP, 342), rectZ(306.7, 123.4, 182.6, 176.4, TOP - 0.4)] },

  // Furniture
  {
    id: 'table', label: 'Dining table', group: 'furniture', tag: 'Table', size: '86 × 136 cm, 72 cm high',
    note: 'Sized from its top in perspective with the can for scale (corners at 90.0°).',
    parts: [box(92, 68, 20, 178, 72, 156), box(94, 0, 22, 99, 68, 27), box(171, 0, 22, 176, 68, 27), box(94, 0, 149, 99, 68, 154), box(171, 0, 149, 176, 68, 154)],
  },
  chair('chair-nw', 'Chair', 54, 1),
  chair('chair-sw', 'Chair', 122, 1),
  chair('chair-ne', 'Chair', 54, -1),
  chair('chair-se', 'Chair', 122, -1),
  {
    id: 'stool', label: 'Step stool', group: 'furniture', size: '34 × 28 cm, 63 cm tall',
    parts: [
      box(12, 60, 8, 46, 63, 36),
      box(12, 0, 8, 15, 60, 11), box(43, 0, 8, 46, 60, 11), box(12, 0, 33, 15, 60, 36), box(43, 0, 33, 46, 60, 36),
      box(15, 38, 30, 43, 40, 40), box(15, 17, 34, 43, 19, 46),
    ],
  },
  {
    id: 'rug', label: 'Rug', group: 'furniture', size: 'About 75 × 190 cm',
    parts: [box(60, 0, 200, 250, 0.8, 275), ...[215, 230, 245, 260].map((z) => dashed([[64, 0.9, z], [246, 0.9, z]]))],
  },
  {
    id: 'chandelier', label: 'Chandelier', group: 'light', tag: 'Chandelier', size: '5 arms, about 62 cm across',
    parts: chandelier(135, 88),
    pick: [103, 174, 56, 167, 240, 120],
  },
  {
    id: 'can', label: 'Reference can', group: 'reference', size: 'Ø 6.6 cm × 11.5 cm (0.33 l)',
    note: 'Your A. Le Coq can: 66 mm across, the ruler for the doorway and table photos.',
    parts: [cylinder(138.8, 110.7, 3.3, 72, 83.5)],
    pick: [133, 72, 105, 145, 86, 117],
  },
];

/** A point on a wall: u along it, v up, d into the wall from its room face (0) to its outer face. */
export function onWall(wall, u, v, d) {
  const { width: W, depth: D } = ROOM;
  if (wall === 'north') return [u, v, -d];
  if (wall === 'south') return [u, v, D + d];
  if (wall === 'west') return [-d, v, u];
  return [W + d, v, u];
}

/**
 * The walls as lines. bright: the room's floor outline (broken at the doorway) and its corners,
 * each opening's outline on both faces and its reveal through the wall. faint: the ceiling, the
 * wall's outer faces and the outer corners.
 */
function wallParts() {
  const { width: W, depth: D, height: H, wall: t } = ROOM;
  const bright = [], faint = [rectY(H, 0, W, 0, D), rectY(H, -t, W + t, -t, D + t)];
  for (const wall of ['north', 'east', 'south', 'west']) {
    const len = wall === 'north' || wall === 'south' ? W : D;
    // Floor lines, with a gap for openings that reach the floor.
    const gaps = OPENINGS.filter((o) => o.wall === wall && o.v0 === 0).sort((p, q) => p.u0 - q.u0);
    for (const [d, from, to, list] of [[0, 0, len, bright], [t, -t, len + t, faint]]) {
      let u = from;
      for (const g of gaps) {
        list.push(line([onWall(wall, u, 0, d), onWall(wall, g.u0, 0, d)]));
        u = g.u1;
      }
      list.push(line([onWall(wall, u, 0, d), onWall(wall, to, 0, d)]));
    }
    for (const o of OPENINGS.filter((p) => p.wall === wall)) {
      for (const d of [0, t]) {
        const pts = [onWall(wall, o.u0, o.v0, d), onWall(wall, o.u0, o.v1, d), onWall(wall, o.u1, o.v1, d), onWall(wall, o.u1, o.v0, d)];
        bright.push(line(pts, o.v0 > 0));
      }
      for (const [u, v] of [[o.u0, o.v0], [o.u0, o.v1], [o.u1, o.v1], [o.u1, o.v0]]) bright.push(line([onWall(wall, u, v, 0), onWall(wall, u, v, t)]));
    }
  }
  for (const [x, z] of [[0, 0], [W, 0], [W, D], [0, D]]) bright.push(line([[x, 0, z], [x, H, z]]));
  for (const [x, z] of [[-t, -t], [W + t, -t], [W + t, D + t], [-t, D + t]]) faint.push(line([[x, 0, z], [x, H, z]]));
  return { bright, faint };
}

const WALL_LINES = wallParts();

/**
 * The crown moulding: its edge on the walls (CROWN below the ceiling) and on the ceiling (CROWN out
 * from the walls), round the room from one side of the duct boxing to the other.
 */
function crownParts() {
  const { width: W, depth: D, height: H } = ROOM;
  const c = CROWN, north = 206.5, south = 267; // the boxing's cap on the east wall
  return [
    line([[W, H - c, south], [W, H - c, D], [0, H - c, D], [0, H - c, 0], [W, H - c, 0], [W, H - c, north]]),
    line([[W - c, H, south], [W - c, H, D - c], [c, H, D - c], [c, H, c], [W - c, H, c], [W - c, H, north]]),
  ];
}

/** Decoration: drawn, never picked. faint: drawn dimmer; solid: hides what is behind it (the plinths). */
export const DECOR = [
  { group: 'structure', parts: WALL_LINES.bright },
  { group: 'structure', faint: true, parts: WALL_LINES.faint },
  { group: 'structure', faint: true, parts: crownParts() },
  { group: 'structure', faint: true, solid: true, parts: [box(269, 0, 0, 323, 10, 288), box(123, 0, 288, 323, 10, 342), box(0, 0, 288, 123, 10, 342)] },
];

/** Dimension lines: a and b are the ends; ext lists extension lines from the object to the line. */
export const DIMENSIONS = [
  { a: [0, 0, -40], b: [323, 0, -40], text: '3.23 m', ext: [[[0, 0, -12], [0, 0, -48]], [[323, 0, -12], [323, 0, -48]]] },
  { a: [-40, 0, 0], b: [-40, 0, 342], text: '3.42 m', ext: [[[-12, 0, 0], [-48, 0, 0]], [[-12, 0, 342], [-48, 0, 342]]] },
  { a: [345, 0, -40], b: [345, 240, -40], text: '2.40 m' },
  { a: [252, 0, 3], b: [252, 92, 3], text: '92 cm' },
  { a: [92, 73.5, 164], b: [178, 73.5, 164], text: '86 cm' },
  { a: [186, 73.5, 20], b: [186, 73.5, 156], text: '136 cm' },
  { a: [3, 211, 183], b: [3, 211, 273], text: '90 cm' },
  { a: [123, 95, 274], b: [243, 95, 274], text: '120 cm' },
  { a: [258, 95, 0], b: [258, 95, 70], text: '70 cm' },
];

/**
 * Camera views: position and target in cm, vertical field of view in degrees. The first is the
 * one the page opens on. fixed: the viewpoint stays where it is and a drag only turns the view
 * (looking around); the dining view sits on the chair nearest the doorway (chair-sw), at seated
 * eye height, looking across the table at the sink run. fitBox: the camera backs off along its
 * line of sight until that box [x0, y0, z0, x1, y1, z1] just fits the screen, whatever its shape;
 * on a tall screen it looks from tallPos instead. Looking down, the model is cut at SECTION_CUT
 * like a floor plan. Every view draws the kitchen with surfaces, materials and light (looks.js,
 * real.js); the Wireframe toggle draws it as lines instead.
 */
export const DINING_SEAT = 'chair-sw';
export const VIEWS = {
  overview: { label: '3D', key: '1', pos: [-250, 330, 215], tallPos: [-170, 560, 215], target: [170, 85, 190], fov: 40, fitBox: [-48, 0, -48, 353, 240, 354] },
  cooking: { label: 'Cooking', key: '2', pos: [80, 165, 30], target: [290, 95, 260], fov: 58 },
  top: { label: 'Top', key: '3', pos: [161.5, 900, 153.5], target: [161.5, 0, 153], fov: 24, fitBox: [-48, 0, -48, 371, 150, 354] },
  dining: { label: 'Dining', key: '4', pos: [70, 118, 122], target: [320, 88, 122], fov: 62, fixed: true },
};

// ---------------------------------------------------------------------------------------------
// Geometry helpers (shared by the renderer and the tests)

/** Line segments of one part as a flat [x, y, z, x, y, z, ...] array. */
export function segmentsOf(part) {
  const out = [];
  const seg = (a, b) => out.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  if (part.box) {
    const [x0, y0, z0, x1, y1, z1] = part.box;
    const c = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
    for (const [i, j] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) seg(c[i], c[j]);
  } else if (part.line) {
    const p = part.line;
    for (let i = 0; i + 1 < p.length; i++) seg(p[i], p[i + 1]);
    if (part.closed && p.length > 2) seg(p[p.length - 1], p[0]);
  } else if (part.circle) {
    const [cx, y, cz, r] = part.circle;
    ring(cx, y, cz, r, seg);
  } else if (part.cyl) {
    const [cx, cz, r, y0, y1] = part.cyl;
    ring(cx, y0, cz, r, seg);
    ring(cx, y1, cz, r, seg);
    for (const a of [0, 0.5, 1, 1.5]) {
      const x = cx + r * Math.cos(a * Math.PI), z = cz + r * Math.sin(a * Math.PI);
      seg([x, y0, z], [x, y1, z]);
    }
  } else if (part.prism) {
    const { pts, y0, y1 } = part.prism;
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
      seg([ax, y0, az], [bx, y0, bz]);
      seg([ax, y1, az], [bx, y1, bz]);
      seg([ax, y0, az], [ax, y1, az]);
    }
  }
  return out;
}

function ring(cx, y, cz, r, seg) {
  const n = Math.max(12, Math.round(r * 2.4));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
    seg([cx + r * Math.cos(a), y, cz + r * Math.sin(a)], [cx + r * Math.cos(b), y, cz + r * Math.sin(b)]);
  }
}

/** Solid boxes of an item (for hidden lines and picking), [x0, y0, z0, x1, y1, z1] each. */
export function solidsOf(item) {
  const boxes = item.parts.filter((p) => p.box).map((p) => p.box);
  for (const p of item.parts) {
    if (p.prism) {
      // The L worktop: split into the rectangles of its outline's bounding rows.
      const xs = p.prism.pts.map(([x]) => x), zs = p.prism.pts.map(([, z]) => z);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
      const inner = p.prism.pts.find(([x, z]) => x > minX && x < maxX && z > minZ && z < maxZ);
      if (inner) {
        boxes.push([inner[0], p.prism.y0, minZ, maxX, p.prism.y1, maxZ]);
        boxes.push([minX, p.prism.y0, inner[1], inner[0], p.prism.y1, maxZ]);
      } else boxes.push([minX, p.prism.y0, minZ, maxX, p.prism.y1, maxZ]);
    }
  }
  return boxes;
}

/** Bounding box of everything an item draws. */
export function boundsOf(item) {
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const part of item.parts) {
    const s = segmentsOf(part);
    for (let i = 0; i < s.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        b[k] = Math.min(b[k], s[i + k]);
        b[k + 3] = Math.max(b[k + 3], s[i + k]);
      }
    }
  }
  return b;
}

/** Boxes the pointer can hit for an item: its pick box, else its solids, else its bounds. */
export function pickBoxesOf(item) {
  if (item.pick) return [item.pick];
  const solids = solidsOf(item);
  return solids.length ? solids : [boundsOf(item)];
}
