// The surfaces (every view, unless Wireframe is on): the measured model (model.js) dressed in
// solid surfaces, materials and evening light (looks.js says what each part is made of). Every
// colour is a --real-* token in tokens.css, read at runtime; the textures are drawn on canvases,
// so no photo leaves this PC. main.js loads this module just after the page opens and fades the
// wireframe to faint edges over it; the scan reveals it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ROOM, ITEMS, DECOR, OPENINGS, onWall } from './model.js';
import { MATERIALS, TEXTURES, LIGHT_TOKENS, ROOM_LOOK, SHELL, styleOf, flatAxis } from './looks.js';

const { width: W, depth: D, height: H, wall: T } = ROOM;

// ---------------------------------------------------------------------------------------------
// Colours

const probe = document.createElement('canvas').getContext('2d');
/** A --real-* token as #rrggbb (black when missing, which the tests rule out). */
function token(name) {
  probe.fillStyle = '#000000';
  const raw = getComputedStyle(document.documentElement).getPropertyValue(`--real-${name}`).trim();
  if (raw) probe.fillStyle = raw;
  return probe.fillStyle;
}

// ---------------------------------------------------------------------------------------------
// Textures, drawn in the tokens' colours. Each gets (ctx, size, colours, random).

function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DRAW = {
  // Broad soft stripes with a pinstripe, as on the walls in the photos (32 cm a repeat).
  wallpaper: { size: [256, 8], draw(ctx, [w, h], [base, stripe]) {
    const px = w / 32;
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    const g = ctx.createLinearGradient(0, 0, 14 * px, 0);
    g.addColorStop(0, base);
    g.addColorStop(0.12, stripe);
    g.addColorStop(0.88, stripe);
    g.addColorStop(1, base);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 14 * px, h);
    ctx.fillStyle = stripe;
    for (const x of [16, 29.6]) ctx.fillRect(x * px, 0, 0.45 * px, h);
  } },
  // Oak-look laminate: 20 cm planks along z, staggered, each a shade apart, with grain (1.6 m).
  floor: { size: [1024, 1024], draw(ctx, [w, h], [base, grain], rnd) {
    const px = w / 160;
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let col = 0; col < 8; col++) {
      const x = col * 20 * px;
      let y = -rnd() * 120 * px;
      while (y < h) {
        const len = (90 + rnd() * 90) * px;
        for (const dy of [0, h, -h]) {
          const y0 = y + dy;
          if (y0 > h || y0 + len < 0) continue;
          ctx.globalAlpha = 0.05 + rnd() * 0.22;
          ctx.fillStyle = grain;
          ctx.fillRect(x, y0, 20 * px, len);
          // grain: long, slightly wavy lines
          ctx.strokeStyle = grain;
          ctx.lineWidth = 1;
          for (let i = 0; i < 9; i++) {
            ctx.globalAlpha = 0.08 + rnd() * 0.14;
            const gx = x + rnd() * 20 * px, amp = 1 + rnd() * 3, f = 0.01 + rnd() * 0.02;
            ctx.beginPath();
            for (let t = 0; t <= len; t += 8) ctx.lineTo(gx + Math.sin((y0 + t) * f) * amp, y0 + t);
            ctx.stroke();
          }
          ctx.globalAlpha = 0.7;
          ctx.fillRect(x, y0, w / 512, len); // the joint along the plank
          ctx.fillRect(x, y0, 20 * px, w / 512); // its end
        }
        y += len;
      }
    }
    ctx.globalAlpha = 1;
  } },
  // Black stone-look worktop with a fine fleck (40 cm).
  worktop: { size: [512, 512], draw(ctx, [w, h], [base, fleck], rnd) {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = fleck;
    for (let i = 0; i < 5000; i++) {
      ctx.globalAlpha = 0.15 + rnd() * 0.5;
      const s = rnd() < 0.96 ? 1 : 2;
      ctx.fillRect(rnd() * w, rnd() * h, s, s);
    }
    ctx.globalAlpha = 1;
  } },
  // The woven rug: a dark border round a zigzag weave of light and dark (the whole rug, 190 × 75).
  rug: { size: [760, 300], draw(ctx, [w, h], [dark, light], rnd) {
    const px = w / 190;
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, w, h);
    const b = 5 * px, cell = 1.6 * px;
    for (let j = 0; b + j * cell < h - b; j++) {
      for (let i = 0; b + i * cell < w - b; i++) {
        const zig = (i + (j % 6 < 3 ? j % 6 : 6 - (j % 6))) % 4 < 2;
        ctx.globalAlpha = (zig ? 0.75 : 0.35) + rnd() * 0.18;
        ctx.fillStyle = light;
        ctx.fillRect(b + i * cell, b + j * cell, Math.min(cell, w - b - (b + i * cell)) - 0.6, Math.min(cell, h - b - (b + j * cell)) - 0.6);
      }
    }
    ctx.globalAlpha = 1;
  } },
  // The valance: black squares on a light grid (14 cm).
  check: { size: [128, 128], draw(ctx, [w, h], [black, line]) {
    const px = w / 14;
    ctx.fillStyle = line;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = black;
    ctx.fillRect(0.8 * px, 0.8 * px, 12.4 * px, 12.4 * px);
  } },
  // The chairs' webbing: straps woven over and under (9 cm).
  webbing: { size: [128, 128], draw(ctx, [w, h], [strap, sheen, gap]) {
    const px = w / 9;
    ctx.fillStyle = gap;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = strap;
    ctx.fillRect(0, 0.6 * px, w, 3.3 * px);
    ctx.fillRect(0, 5.1 * px, w, 3.3 * px);
    ctx.fillRect(0.6 * px, 0, 3.3 * px, h / 2);
    ctx.fillRect(5.1 * px, h / 2, 3.3 * px, h / 2);
    ctx.strokeStyle = sheen;
    ctx.globalAlpha = 0.5;
    for (let y = 1; y < 9; y += 0.8) {
      ctx.beginPath();
      ctx.moveTo(0, y * px);
      ctx.lineTo(w, y * px);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } },
  // Birch: pale wood with a soft straight grain along v (30 × 60 cm).
  birch: { size: [128, 256], draw(ctx, [w, h], [base, grain], rnd) {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = grain;
    for (let i = 0; i < 26; i++) {
      ctx.globalAlpha = 0.12 + rnd() * 0.22;
      ctx.lineWidth = 0.6 + rnd() * 1.4;
      const x = rnd() * w, amp = 0.5 + rnd() * 2.5, f = 0.02 + rnd() * 0.03;
      ctx.beginPath();
      for (let y = 0; y <= h; y += 4) ctx.lineTo(x + Math.sin(y * f) * amp, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } },
};

function makeTexture(name, renderer) {
  const spec = TEXTURES[name];
  const { size, draw } = DRAW[name];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = size;
  draw(canvas.getContext('2d'), size, spec.tokens.map(token), seeded(name.length * 7919 + 17));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  if (!spec.face) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1 / spec.period[0], 1 / spec.period[1]);
  }
  return tex;
}

// ---------------------------------------------------------------------------------------------
// Geometry. Surfaces get UVs in cm (worldUv) so a texture's period is real size.

function scaleUv(g, perFace) {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    const [su, sv] = perFace(i);
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
}
function boxGeo([x0, y0, z0, x1, y1, z1], worldUv) {
  const dx = Math.max(x1 - x0, 0.05), dy = Math.max(y1 - y0, 0.05), dz = Math.max(z1 - z0, 0.05);
  const g = new THREE.BoxGeometry(dx, dy, dz);
  // Faces in order +x, -x, +y, -y, +z, -z, four vertices each.
  const dims = [[dz, dy], [dz, dy], [dx, dz], [dx, dz], [dx, dy], [dx, dy]];
  if (worldUv) scaleUv(g, (i) => dims[Math.floor(i / 4)]);
  return g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
}
function panelGeo(pts, worldUv) {
  const lo = [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k])));
  const hi = [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k])));
  const s = hi.map((v, k) => v - lo[k]);
  const axis = flatAxis(pts);
  let g;
  if (axis === 0) g = new THREE.PlaneGeometry(s[2], s[1]).rotateY(Math.PI / 2);
  else if (axis === 1) g = new THREE.PlaneGeometry(s[0], s[2]).rotateX(-Math.PI / 2);
  else g = new THREE.PlaneGeometry(s[0], s[1]);
  if (worldUv) {
    const dims = axis === 0 ? [s[2], s[1]] : axis === 1 ? [s[0], s[2]] : [s[0], s[1]];
    scaleUv(g, () => dims);
  }
  return g.translate((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
}
const UP = new THREE.Vector3(0, 1, 0);
/** A polyline as rods of radius r, with a ball at each bend. */
function rodGeos(pts, r) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = new THREE.Vector3(...pts[i]), b = new THREE.Vector3(...pts[i + 1]);
    const len = a.distanceTo(b);
    if (len < 1e-3) continue;
    const g = new THREE.CylinderGeometry(r, r, len, 10, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize()));
    out.push(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2));
  }
  for (const p of [pts[0], ...pts.slice(1, -1), pts.at(-1)]) out.push(new THREE.SphereGeometry(r, 10, 6).translate(...p));
  return out;
}
function partGeos(part, style, worldUv) {
  switch (style.kind) {
    case 'box':
      return [boxGeo(part.box, worldUv)];
    case 'panel':
      return [panelGeo(part.line, worldUv)];
    case 'line':
      return rodGeos(part.line, style.r);
    case 'circle': {
      const [cx, y, cz, r] = part.circle;
      return [new THREE.TorusGeometry(r, style.r, 8, Math.max(16, Math.round(r * 5))).rotateX(Math.PI / 2).translate(cx, y, cz)];
    }
    case 'cyl': {
      const [cx, cz, r, y0, y1] = part.cyl;
      const g = new THREE.CylinderGeometry(r, r, y1 - y0, 28);
      if (worldUv) scaleUv(g, () => [2 * Math.PI * r, y1 - y0]);
      return [g.translate(cx, (y0 + y1) / 2, cz)];
    }
    case 'prism': {
      // The outline is in (x, z); extruded along +e, then turned so e points down from the top.
      const { pts, y0, y1 } = part.prism;
      const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
      const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false });
      return [g.rotateX(Math.PI / 2).translate(0, y1, 0)];
    }
    default:
      return [];
  }
}
const flat = (g) => (g.index ? g.toNonIndexed() : g);

/**
 * A wall with its openings cut out: { face } the room side (wallpaper), { body } the wall's
 * thickness behind it (its top, ends and outer side, drawn as a section cut).
 */
function wallGeos(wall) {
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
  const toWall = (g, d0) => {
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) pos.setXYZ(i, ...onWall(wall, pos.getX(i), pos.getY(i), d0 + pos.getZ(i)));
    g.computeVertexNormals();
    return g;
  };
  return {
    face: toWall(new THREE.ShapeGeometry(shape), 0),
    body: toWall(new THREE.ExtrudeGeometry(shape, { depth: T - 0.3, bevelEnabled: false }), 0.3),
  };
}

// ---------------------------------------------------------------------------------------------

/**
 * Builds the surfaces. clippingPlanes: the planes every surface is cut by (the scan, the section
 * cut, the reveal). Returns { group, update(cameraPosition), setXray(on) }.
 */
export function createReal({ renderer, clippingPlanes }) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

  const textures = {};
  const materials = {};
  function material(key) {
    if (materials[key]) return materials[key];
    const spec = MATERIALS[key];
    const m = new THREE.MeshStandardMaterial({
      roughness: spec.roughness ?? 0.7,
      metalness: spec.metalness ?? 0,
      envMap: env,
      envMapIntensity: spec.env ?? 0.35,
      side: THREE.DoubleSide,
      shadowSide: THREE.BackSide,
      // The faint edges are drawn exactly on these faces: the faces step back.
      polygonOffset: spec.offset !== false,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    if (spec.color) m.color.setStyle(token(spec.color));
    if (spec.map) m.map = textures[spec.map] ??= makeTexture(spec.map, renderer);
    if (spec.emissive) {
      m.emissive.setStyle(token(spec.emissive));
      m.emissiveIntensity = spec.emissiveIntensity ?? 1;
    }
    if (spec.opacity !== undefined) {
      m.transparent = true;
      m.opacity = spec.opacity;
      m.depthWrite = false;
    }
    m.fog = false;
    m.clippingPlanes = clippingPlanes;
    m.userData.base = { opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite };
    materials[key] = m;
    return m;
  }
  const worldUv = (key) => !TEXTURES[MATERIALS[key].map]?.face;

  const group = new THREE.Group();
  group.name = 'real';
  /** Meshes on a wall (hidden with it) and the ceiling (hidden from above). */
  const onWalls = [];
  let ceiling;

  /** Adds geometries by material as one mesh each. */
  function addMeshes(byMat, { wall, cast = true } = {}) {
    for (const [key, geos] of byMat) {
      if (!geos.length) continue;
      const mesh = new THREE.Mesh(mergeGeometries(geos.map(flat)), material(key));
      mesh.castShadow = cast && !MATERIALS[key].emissive && MATERIALS[key].opacity === undefined;
      mesh.receiveShadow = true;
      if (wall) {
        mesh.userData.wall = wall;
        onWalls.push(mesh);
      }
      group.add(mesh);
    }
  }
  const push = (byMat, key, geos) => {
    if (!byMat.has(key)) byMat.set(key, []);
    byMat.get(key).push(...geos);
  };

  // The room: walls, floor, ceiling, plinths.
  for (const wall of ['north', 'east', 'south', 'west']) {
    const { face, body } = wallGeos(wall);
    addMeshes(new Map([[ROOM_LOOK.wall, [face]], [ROOM_LOOK.cut, [body]]]), { wall, cast: false });
  }
  // Just over the floor grid, which it hides.
  const floorGeo = new THREE.PlaneGeometry(W, D);
  scaleUv(floorGeo, () => [W, D]);
  addMeshes(new Map([[ROOM_LOOK.floor, [floorGeo.rotateX(-Math.PI / 2).translate(W / 2, 0.3, D / 2)]]]), { cast: false });
  ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2).translate(W / 2, H - 0.05, D / 2), material(ROOM_LOOK.ceiling));
  group.add(ceiling);
  const plinths = new Map();
  for (const d of DECOR) if (d.solid) for (const p of d.parts) if (p.box) push(plinths, ROOM_LOOK.plinth, [boxGeo(p.box, true)]);
  addMeshes(plinths);

  // Splashback, crown, casings, frames.
  const shellByWall = new Map();
  for (const s of SHELL) {
    const w = s.wall ?? '';
    if (!shellByWall.has(w)) shellByWall.set(w, new Map());
    push(shellByWall.get(w), s.mat, [s.box ? boxGeo(s.box, worldUv(s.mat)) : panelGeo(s.panel, worldUv(s.mat))]);
  }
  for (const [wall, byMat] of shellByWall) addMeshes(byMat, { wall: wall || undefined });

  // The items, part by part.
  for (const item of ITEMS) {
    const byMat = new Map();
    item.parts.forEach((part, i) => {
      const style = styleOf(item, part, i);
      if (style) push(byMat, style.mat, partGeos(part, style, worldUv(style.mat)));
    });
    addMeshes(byMat, { wall: item.wall });
  }

  // Evening light: the chandelier over the table, the LED strips under the wall cabinets, a dim
  // room glow, and soft reflections in the glass and steel.
  const [lamp, led, sky, ground] = LIGHT_TOKENS.map(token);
  group.add(new THREE.HemisphereLight(sky, ground, 1.1));
  const chandelier = ITEMS.find((i) => i.id === 'chandelier').parts[0].circle;
  const spot = new THREE.SpotLight(lamp, 55000, 0, 1.2, 0.9, 2);
  spot.position.set(chandelier[0], 186, chandelier[2]);
  spot.target.position.set(chandelier[0], 0, chandelier[2]);
  spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024);
  spot.shadow.camera.near = 10;
  spot.shadow.camera.far = 450;
  spot.shadow.bias = -0.0004;
  spot.shadow.normalBias = 0.6;
  group.add(spot, spot.target);
  const glow = new THREE.PointLight(lamp, 16000, 0, 2);
  glow.position.set(chandelier[0], 200, chandelier[2]);
  group.add(glow);
  // The LED strips: soft spots along them, shining down on the worktop (no shadows).
  for (const [x, z] of [[296, 40], [296, 120], [296, 200], [296, 275], [160, 322], [240, 322]]) {
    const s = new THREE.SpotLight(led, 5200, 0, 1.25, 1, 2);
    s.position.set(x, 136.5, z);
    s.target.position.set(x - 6, 92, z);
    group.add(s, s.target);
  }

  function update(p) {
    for (const m of onWalls) {
      const w = m.userData.wall;
      m.visible = w === 'north' ? p.z > 0 : w === 'south' ? p.z < D : w === 'west' ? p.x > 0 : p.x < W;
    }
    ceiling.visible = p.y < H - 1;
  }

  /** X-ray: every surface turns to glass so the edges show through. */
  function setXray(on) {
    for (const m of Object.values(materials)) {
      const b = m.userData.base;
      const transparent = on || b.transparent;
      if (m.transparent !== transparent) m.needsUpdate = true;
      m.transparent = transparent;
      m.opacity = on ? b.opacity * 0.16 : b.opacity;
      m.depthWrite = on ? false : b.depthWrite;
    }
  }

  return { group, update, setXray };
}
