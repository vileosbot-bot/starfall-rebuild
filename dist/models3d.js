// Procedural stylized 3D models for the Starfall 3D renderer. Everything here is original
// geometry assembled from primitives; no external meshes or textures.
// A hero model is { rig: 'humanoid16', groups, pivots, parents, joints, height, headHeight,
//   legHeight, shoulderWidth, defScale, sizeMult, worldScale, worldHeight, spec, team,
//   teamColor, teamBaked, style }.
// Model space: +Y up, +Z forward, feet at y = 0.
import { Geo, M, TAU, VERTEX_STRIDE, MAT, clamp, lerp, hex, shade, rng } from './glkit.js';

// Legacy 7-part rig pivots (used by minions and golems).
const HIP = .55, SHOULDER_Y = 1.13, SHOULDER_X = .47, NECK = 1.22, HEAD_Y = 1.62, HEAD_R = .42;
export const PIVOTS = { body: [0, 0, 0], head: [0, NECK, 0], armL: [-SHOULDER_X, SHOULDER_Y, 0], armR: [SHOULDER_X, SHOULDER_Y, 0], legL: [-.17, HIP, 0], legR: [.17, HIP, 0], cape: [0, 1.26, -.26] };
const hand = side => [side * SHOULDER_X, .6, .04];
const TEAM = { blue: '#3f8cff', red: '#f0483e', neutral: '#d8c27a' };
// Localized hero team accent colors (aligned with original Yt.blue/red.main @630365).
export const TEAM_MAIN = { blue: '#3f8fff', red: '#ff493e', neutral: '#d8c27a' };

// 16-segment hierarchical humanoid skeleton (upgraded from 7 rigid parts).
export const HERO_JOINTS = [
  'hips', 'torso', 'head',
  'armL', 'foreL', 'weaponL',
  'armR', 'foreR', 'weaponR',
  'thighL', 'shinL', 'thighR', 'shinR',
  'cape0', 'cape1', 'cape2',
];
export const HERO_PARENTS = {
  hips: null,
  torso: 'hips',
  head: 'torso',
  armL: 'torso',
  foreL: 'armL',
  weaponL: 'foreL',
  armR: 'torso',
  foreR: 'armR',
  weaponR: 'foreR',
  thighL: 'hips',
  shinL: 'thighL',
  thighR: 'hips',
  shinR: 'thighR',
  cape0: 'torso',
  cape1: 'cape0',
  cape2: 'cape1',
};

// World-space hero height normalization constants (aligned with original qO.hero / Np / XO @1333905..1333970).
export const HERO_BASE_SCALE = 1.32;
export const HERO_WORLD_HEIGHT_RANGE = [3.05, 3.55];
export const HERO_SIZE_MULT = { tank: 1.07, fighter: 0.97, mage: 1.0, marksman: 1.0, assassin: 1.0 };

// Independent per-hero anatomical specs (head:body ~1:3.8-4.1, leg ~35%-40%, distinct shoulder widths).
// Shoulder widths aligned with original skeletons: OU(0.265) < GU(0.275) < RU(0.31) < kU(0.34) < DU(0.45-0.47).
export const HERO_SPECS = {
  tank: {
    id: 'tank', shoulderX: 0.45, hipX: 0.185, hipY: 0.76, kneeY: 0.41, waistY: 0.85,
    chestY: 1.20, shoulderY: 1.43, elbowY: 1.06, handY: 0.72, neckY: 1.50, headBaseY: 1.56,
    headH: 0.54, headRx: 0.235, headRz: 0.245, jawTaper: 1.12, torsoBulk: 1.24, limbBulk: 1.20,
    defScale: 1.33, sizeMult: 1.07, capeY: 1.40, capeZ: -0.24, capeLen: 0.90, capeW: 0.82,
  },
  fighter: {
    id: 'fighter', shoulderX: 0.34, hipX: 0.15, hipY: 0.78, kneeY: 0.43, waistY: 0.86,
    chestY: 1.17, shoulderY: 1.38, elbowY: 1.04, handY: 0.73, neckY: 1.44, headBaseY: 1.50,
    headH: 0.51, headRx: 0.215, headRz: 0.225, jawTaper: 1.08, torsoBulk: 1.08, limbBulk: 1.06,
    defScale: 1.34, sizeMult: 0.97, capeY: 1.37, capeZ: -0.21, capeLen: 1.02, capeW: 0.78,
  },
  mage: {
    id: 'mage', shoulderX: 0.265, hipX: 0.11, hipY: 0.78, kneeY: 0.43, waistY: 0.86,
    chestY: 1.15, shoulderY: 1.35, elbowY: 1.04, handY: 0.75, neckY: 1.41, headBaseY: 1.47,
    headH: 0.495, headRx: 0.195, headRz: 0.205, jawTaper: 0.84, torsoBulk: 0.82, limbBulk: 0.80,
    defScale: 1.26, sizeMult: 1.0, capeY: 1.34, capeZ: -0.18, capeLen: 1.02, capeW: 0.48,
  },
  marksman: {
    id: 'marksman', shoulderX: 0.31, hipX: 0.13, hipY: 0.79, kneeY: 0.44, waistY: 0.87,
    chestY: 1.17, shoulderY: 1.37, elbowY: 1.01, handY: 0.67, neckY: 1.43, headBaseY: 1.49,
    headH: 0.495, headRx: 0.20, headRz: 0.21, jawTaper: 0.96, torsoBulk: 0.95, limbBulk: 0.92,
    defScale: 1.24, sizeMult: 1.0, capeY: 1.36, capeZ: -0.19, capeLen: 0.84, capeW: 0.62,
  },
  assassin: {
    id: 'assassin', shoulderX: 0.275, hipX: 0.115, hipY: 0.77, kneeY: 0.42, waistY: 0.85,
    chestY: 1.14, shoulderY: 1.34, elbowY: 1.02, handY: 0.72, neckY: 1.40, headBaseY: 1.46,
    headH: 0.485, headRx: 0.195, headRz: 0.205, jawTaper: 0.92, torsoBulk: 0.88, limbBulk: 0.84,
    defScale: 1.23, sizeMult: 1.0, capeY: 1.33, capeZ: -0.18, capeLen: 1.04, capeW: 0.46,
  },
};

export function computeHeroWorldScale(specOrModel, heroId) {
  const id = heroId || specOrModel?.id || specOrModel?.spec?.id || 'fighter';
  const height = specOrModel?.height ?? ((specOrModel?.headBaseY ?? 1.50) + (specOrModel?.headH ?? 0.50));
  const defScale = specOrModel?.defScale ?? specOrModel?.spec?.defScale ?? 1.24;
  const mult = specOrModel?.sizeMult ?? HERO_SIZE_MULT[id] ?? 1.0;
  const raw = height * defScale * HERO_BASE_SCALE;
  const clamped = clamp(raw, HERO_WORLD_HEIGHT_RANGE[0], HERO_WORLD_HEIGHT_RANGE[1]);
  const worldHeight = clamped * mult;
  return { worldHeight, worldScale: worldHeight / (height || 1), clampedBaseHeight: clamped };
}

function heroPivots(s) {
  const segLen = s.capeLen / 3;
  return {
    hips: [0, s.hipY, 0],
    torso: [0, s.waistY, 0],
    head: [0, s.neckY, 0],
    armL: [-s.shoulderX, s.shoulderY, 0],
    foreL: [-s.shoulderX, s.elbowY, 0],
    weaponL: [-s.shoulderX, s.handY, 0.04],
    armR: [s.shoulderX, s.shoulderY, 0],
    foreR: [s.shoulderX, s.elbowY, 0],
    weaponR: [s.shoulderX, s.handY, 0.04],
    thighL: [-s.hipX, s.hipY, 0],
    shinL: [-s.hipX, s.kneeY, 0],
    thighR: [s.hipX, s.hipY, 0],
    shinR: [s.hipX, s.kneeY, 0],
    cape0: [0, s.capeY, s.capeZ],
    cape1: [0, s.capeY - segLen, s.capeZ - 0.04],
    cape2: [0, s.capeY - segLen * 2, s.capeZ - 0.09],
  };
}
function newHeroGroups() {
  const g = {};
  for (const name of HERO_JOINTS) g[name] = new Geo();
  return g;
}
function newGroups() { return { body: new Geo(), head: new Geo(), armL: new Geo(), armR: new Geo(), legL: new Geo(), legR: new Geo(), cape: new Geo() }; }

// ---- procedural modeling primitives (lathe / tube / extrude / bevel) --------
function lerpCol(a, b, t) {
  const ca = typeof a === 'string' ? hex(a) : a, cb = typeof b === 'string' ? hex(b) : b;
  return [lerp(ca[0], cb[0], t), lerp(ca[1], cb[1], t), lerp(ca[2], cb[2], t), lerp(ca[3] ?? 0, cb[3] ?? 0, t)];
}

/** Surface of revolution from a bottom-to-top profile of [r, y] or [rx, rz, y]. */
export function lathe(geo, profile, {
  seg = 12, x = 0, y = 0, z = 0, scaleX = 1, scaleZ = 1, caps = true, smooth: sm = true, phase = 0, a0 = 0, a1 = TAU, c0 = null, c1 = null
} = {}) {
  const rings = profile.map((pt, idx) => {
    const rx = pt[0] * scaleX, rz = (pt.length >= 3 && typeof pt[2] === 'number' ? pt[1] : pt[0]) * scaleZ;
    const py = y + (pt.length >= 3 && typeof pt[2] === 'number' ? pt[2] : pt[1]);
    const t = profile.length > 1 ? idx / (profile.length - 1) : 0;
    const col = c0 && c1 ? lerpCol(c0, c1, t) : null;
    return { rx, rz, y: py, col };
  });
  const slopes = rings.map((r, i) => {
    const p = rings[Math.max(0, i - 1)], n = rings[Math.min(rings.length - 1, i + 1)];
    const dr = ((n.rx + n.rz) - (p.rx + p.rz)) * 0.5, dy = n.y - p.y;
    const len = Math.hypot(dr, dy) || 1;
    return { nr: dy / len, ny: -dr / len };
  });
  const keep = geo.c;
  for (let j = 0; j < rings.length - 1; j++) {
    const r0 = rings[j], r1 = rings[j + 1], s0 = slopes[j], s1 = slopes[j + 1];
    for (let i = 0; i < seg; i++) {
      const t0 = phase + lerp(a0, a1, i / seg), t1 = phase + lerp(a0, a1, (i + 1) / seg);
      const cs0 = Math.cos(t0), sn0 = Math.sin(t0), cs1 = Math.cos(t1), sn1 = Math.sin(t1);
      const p0 = [x + cs0 * r0.rx, r0.y, z + sn0 * r0.rz];
      const p1 = [x + cs1 * r0.rx, r0.y, z + sn1 * r0.rz];
      const p2 = [x + cs1 * r1.rx, r1.y, z + sn1 * r1.rz];
      const p3 = [x + cs0 * r1.rx, r1.y, z + sn0 * r1.rz];
      const nrm = (cs, sn, rx, rz, sl) => {
        const ax = cs / Math.max(rx, 1e-4), az = sn / Math.max(rz, 1e-4), al = Math.hypot(ax, az) || 1;
        const bx = ax / al * sl.nr, by = sl.ny, bz = az / al * sl.nr, bl = Math.hypot(bx, by, bz) || 1;
        return [bx / bl, by / bl, bz / bl];
      };
      const ca = r0.col || keep, cb = r1.col || keep;
      if (sm) {
        const n0 = nrm(cs0, sn0, r0.rx, r0.rz, s0), n1 = nrm(cs1, sn1, r0.rx, r0.rz, s0);
        const n2 = nrm(cs1, sn1, r1.rx, r1.rz, s1), n3 = nrm(cs0, sn0, r1.rx, r1.rz, s1);
        if (r0.rx + r0.rz > 1e-4) geo.tri(p0, p2, p1, n0, n2, n1, ca, cb, ca);
        if (r1.rx + r1.rz > 1e-4) geo.tri(p0, p3, p2, n0, n3, n2, ca, cb, cb);
      } else {
        if (r0.rx + r0.rz > 1e-4) geo.tri(p0, p2, p1, null, null, null, ca, cb, ca);
        if (r1.rx + r1.rz > 1e-4) geo.tri(p0, p3, p2, null, null, null, ca, cb, cb);
      }
    }
  }
  if (caps && Math.abs(a1 - a0 - TAU) < 1e-3) {
    const bot = rings[0], top = rings[rings.length - 1];
    for (let i = 0; i < seg; i++) {
      const t0 = phase + lerp(a0, a1, i / seg), t1 = phase + lerp(a0, a1, (i + 1) / seg);
      const cs0 = Math.cos(t0), sn0 = Math.sin(t0), cs1 = Math.cos(t1), sn1 = Math.sin(t1);
      if (bot.rx + bot.rz > 1e-4) {
        const c = bot.col || keep;
        geo.tri([x, bot.y, z], [x + cs0 * bot.rx, bot.y, z + sn0 * bot.rz], [x + cs1 * bot.rx, bot.y, z + sn1 * bot.rz], [0, -1, 0], [0, -1, 0], [0, -1, 0], c, c, c);
      }
      if (top.rx + top.rz > 1e-4) {
        const c = top.col || keep;
        geo.tri([x, top.y, z], [x + cs1 * top.rx, top.y, z + sn1 * top.rz], [x + cs0 * top.rx, top.y, z + sn0 * top.rz], [0, 1, 0], [0, 1, 0], [0, 1, 0], c, c, c);
      }
    }
  }
  return geo;
}

/** Variable-radius circular/elliptical tube swept along a 3D polyline using parallel-transport frames. */
export function tube(geo, points, radii, { seg = 8, caps = true, scaleX = 1, scaleY = 1, c0 = null, c1 = null } = {}) {
  const n = points.length;
  if (n < 2) return geo;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const tangents = points.map((p, i) => norm(sub(points[Math.min(n - 1, i + 1)], points[Math.max(0, i - 1)])));
  // Initial normal perpendicular to tangent[0]
  const t0 = tangents[0];
  let ref = Math.abs(t0[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let U = norm(cross(t0, ref)), V = norm(cross(t0, U));
  const frames = [{ U, V, T: t0 }];
  for (let i = 1; i < n; i++) {
    const T = tangents[i];
    // Project previous U orthogonal to new T (parallel transport)
    const proj = dot(U, T);
    let nU = [U[0] - T[0] * proj, U[1] - T[1] * proj, U[2] - T[2] * proj];
    if (Math.hypot(nU[0], nU[1], nU[2]) < 1e-4) nU = cross(T, Math.abs(T[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
    U = norm(nU); V = norm(cross(T, U));
    frames.push({ U, V, T });
  }
  const radAt = i => typeof radii === 'function' ? radii(i / (n - 1)) : Array.isArray(radii) ? radii[Math.min(radii.length - 1, i)] : radii;
  const keep = geo.c;
  const rings = points.map((p, i) => {
    const r = Math.max(0, radAt(i)), f = frames[i], verts = [], norms = [];
    const col = c0 && c1 ? lerpCol(c0, c1, i / (n - 1)) : keep;
    for (let k = 0; k < seg; k++) {
      const a = k / seg * TAU, cs = Math.cos(a), sn = Math.sin(a);
      const nx = f.U[0] * cs / scaleX + f.V[0] * sn / scaleY;
      const ny = f.U[1] * cs / scaleX + f.V[1] * sn / scaleY;
      const nz = f.U[2] * cs / scaleX + f.V[2] * sn / scaleY;
      const dx = (f.U[0] * cs * scaleX + f.V[0] * sn * scaleY) * r;
      const dy = (f.U[1] * cs * scaleX + f.V[1] * sn * scaleY) * r;
      const dz = (f.U[2] * cs * scaleX + f.V[2] * sn * scaleY) * r;
      verts.push([p[0] + dx, p[1] + dy, p[2] + dz]);
      norms.push(norm([nx, ny, nz]));
    }
    return { p, r, verts, norms, col, T: f.T };
  });
  for (let i = 0; i < n - 1; i++) {
    const a = rings[i], b = rings[i + 1];
    for (let k = 0; k < seg; k++) {
      const k1 = (k + 1) % seg;
      // U x V = -T when V = T x U => outward winding uses (a[k], a[k1], b[k1]) and (a[k], b[k1], b[k])
      if (a.r > 1e-4) geo.tri(a.verts[k], a.verts[k1], b.verts[k1], a.norms[k], a.norms[k1], b.norms[k1], a.col, a.col, b.col);
      if (b.r > 1e-4) geo.tri(a.verts[k], b.verts[k1], b.verts[k], a.norms[k], b.norms[k1], b.norms[k], a.col, b.col, b.col);
    }
  }
  if (caps) {
    const start = rings[0], end = rings[n - 1];
    const nStart = [-start.T[0], -start.T[1], -start.T[2]], nEnd = end.T;
    for (let k = 0; k < seg; k++) {
      const k1 = (k + 1) % seg;
      if (start.r > 1e-4) geo.tri(start.p, start.verts[k1], start.verts[k], nStart, nStart, nStart, start.col, start.col, start.col);
      if (end.r > 1e-4) geo.tri(end.p, end.verts[k], end.verts[k1], nEnd, nEnd, nEnd, end.col, end.col, end.col);
    }
  }
  return geo;
}

// 2D ear-clipping triangulation for arbitrary simple CCW polygons (returns index triples).
function triangulate2D(pts) {
  const idx = pts.map((_, i) => i), tris = [];
  const cross2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTri = (p, a, b, c) => cross2(a, b, p) >= -1e-7 && cross2(b, c, p) >= -1e-7 && cross2(c, a, p) >= -1e-7;
  let guard = pts.length * pts.length + 10;
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const i0 = idx[(i + idx.length - 1) % idx.length], i1 = idx[i], i2 = idx[(i + 1) % idx.length];
      const a = pts[i0], b = pts[i1], c = pts[i2];
      if (cross2(a, b, c) <= 1e-7) continue;
      let empty = true;
      for (let j = 0; j < idx.length; j++) {
        const k = idx[j];
        if (k === i0 || k === i1 || k === i2) continue;
        if (inTri(pts[k], a, b, c)) { empty = false; break; }
      }
      if (!empty) continue;
      tris.push([i0, i1, i2]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (idx.length === 3) tris.push([idx[0], idx[1], idx[2]]);
  return tris;
}

/** Extrude a 2D XY contour along Z with optional front/back bevel chamfers (CCW outward). */
export function extrude(geo, outline2D, depth, { bevel: bv = 0, bevelZ = null, m = null, sideColor = null, capColor = null } = {}) {
  if (!outline2D || outline2D.length < 3) return geo;
  let area = 0;
  for (let i = 0; i < outline2D.length; i++) {
    const a = outline2D[i], b = outline2D[(i + 1) % outline2D.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const poly = area < 0 ? outline2D.slice().reverse() : outline2D.slice();
  const n = poly.length;
  let cx = 0, cy = 0;
  for (const p of poly) { cx += p[0]; cy += p[1]; }
  cx /= n; cy /= n;
  const bz = Math.min(bevelZ ?? bv, depth * 0.42);
  const inset = bv > 1e-4 ? poly.map(p => {
    const dx = cx - p[0], dy = cy - p[1], l = Math.hypot(dx, dy) || 1;
    const step = Math.min(bv, l * 0.45);
    return [p[0] + dx / l * step, p[1] + dy / l * step];
  }) : poly;
  const prevM = geo.m, keepC = geo.c;
  if (m) geo.at(m);
  const hz = depth * 0.5, hzIn = Math.max(0, hz - bz);
  const tris = triangulate2D(inset);
  // Front (+Z) and back (-Z) caps
  if (capColor) geo.color(capColor);
  for (const [i0, i1, i2] of tris) {
    const a = inset[i0], b = inset[i1], c = inset[i2];
    geo.tri([a[0], a[1], hz], [b[0], b[1], hz], [c[0], c[1], hz], [0, 0, 1], [0, 0, 1], [0, 0, 1]);
    geo.tri([a[0], a[1], -hz], [c[0], c[1], -hz], [b[0], b[1], -hz], [0, 0, -1], [0, 0, -1], [0, 0, -1]);
  }
  // Bevel strips & side walls
  if (sideColor) geo.color(sideColor);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const o0 = poly[i], o1 = poly[j], in0 = inset[i], in1 = inset[j];
    if (bv > 1e-4 && bz > 1e-4) {
      geo.quad([o0[0], o0[1], hzIn], [o1[0], o1[1], hzIn], [in1[0], in1[1], hz], [in0[0], in0[1], hz]);
      geo.quad([in0[0], in0[1], -hz], [in1[0], in1[1], -hz], [o1[0], o1[1], -hzIn], [o0[0], o0[1], -hzIn]);
    }
    geo.quad([o0[0], o0[1], -hzIn], [o1[0], o1[1], -hzIn], [o1[0], o1[1], hzIn], [o0[0], o0[1], hzIn]);
  }
  geo.c = keepC;
  if (m) geo.at(prevM);
  return geo;
}

/** Chamfered beveled box centred on (x, z) with base at y (CCW outward). */
export function bevel(geo, w, h, d, r = 0.025, x = 0, y = 0, z = 0) {
  const cr = Math.min(r, w * 0.35, h * 0.35, d * 0.35);
  if (cr <= 1e-4) return geo.box(w, h, d, x, y, z);
  const hw = w * 0.5, hd = d * 0.5;
  const ring = (rx, rz, ry) => [
    [x + rx - cr, ry, z + rz], [x + rx, ry, z + rz - cr],
    [x + rx, ry, z - rz + cr], [x + rx - cr, ry, z - rz],
    [x - rx + cr, ry, z - rz], [x - rx, ry, z - rz + cr],
    [x - rx, ry, z + rz - cr], [x - rx + cr, ry, z + rz],
  ];
  const r0 = ring(hw - cr * 0.65, hd - cr * 0.65, y);
  const r1 = ring(hw, hd, y + cr);
  const r2 = ring(hw, hd, y + h - cr);
  const r3 = ring(hw - cr * 0.65, hd - cr * 0.65, y + h);
  const layers = [r0, r1, r2, r3];
  for (let l = 0; l < 3; l++) {
    const a = layers[l], b = layers[l + 1];
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      // r[] runs CCW when viewed from +Y (bottom-right -> right -> top-right -> ...)
      geo.quad(a[i], a[j], b[j], b[i]);
    }
  }
  // Bottom (-Y) and Top (+Y) caps
  const bc = [x, y, z], tc = [x, y + h, z];
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    geo.tri(bc, r0[j], r0[i], [0, -1, 0], [0, -1, 0], [0, -1, 0]);
    geo.tri(tc, r3[i], r3[j], [0, 1, 0], [0, 1, 0], [0, 1, 0]);
  }
  return geo;
}

// ---- sculpted 3D head & expressive face builder (9-ring cranium + 3D features) ----
// Aligned with original MU/qh (@1135322) and Xh (@1136823).
export function buildHead(geo, spec, o = {}) {
  const skin = o.skin || '#f0c79c';
  const skinDark = shade(hex(skin), 0.88);
  const jaw = o.jawTaper ?? spec.jawTaper ?? 1.0;
  const h = spec.headH, rx = spec.headRx, rz = spec.headRz;
  const y0 = spec.headBaseY;
  const prevStyle = [...geo.ms];

  // Neck joining torso to jaw base
  geo.style({ mat: MAT.skin, team: 0, line: 1, ao: 0.92 }).color(skinDark);
  lathe(geo, [
    [rx * 0.44, spec.neckY - 0.04],
    [rx * 0.39, spec.neckY + 0.03],
    [rx * 0.42, y0 + h * 0.14],
  ], { seg: 10, scaleZ: 0.95, caps: false });

  // 9-ring anatomical cranium contour (chin -> jaw -> mouth -> cheek -> eye -> brow -> forehead -> crown -> apex)
  geo.style({ mat: MAT.skin, team: 0, line: 1, ao: 1.0 }).color(skin);
  const skullProfile = [
    [rx * 0.24 * jaw, rz * 0.28 * jaw, 0.00 * h],
    [rx * 0.66 * jaw, rz * 0.72 * jaw, 0.12 * h],
    [rx * 0.84 * jaw, rz * 0.88,       0.25 * h],
    [rx * 0.96,       rz * 0.98,       0.40 * h],
    [rx * 1.00,       rz * 1.00,       0.55 * h],
    [rx * 0.98,       rz * 0.99,       0.70 * h],
    [rx * 0.90,       rz * 0.92,       0.84 * h],
    [rx * 0.66,       rz * 0.70,       0.94 * h],
    [rx * 0.24,       rz * 0.26,       1.00 * h],
  ];
  lathe(geo, skullProfile, { seg: 14, y: y0, caps: true, smooth: true, c0: skinDark, c1: skin });

  // Sculpted ears
  const earY = y0 + h * 0.48;
  for (const s of [-1, 1]) {
    geo.style({ mat: MAT.skin, team: 0, line: 0.7, ao: 0.95 }).color(skinDark)
      .sphere(rx * 0.18, h * 0.12, rz * 0.12, s * rx * 0.96, earY, -rz * 0.05, 7, 5);
  }

  // Sculpted 3D nose bridge + tip
  const noseY0 = y0 + h * 0.57, noseY1 = y0 + h * 0.37;
  geo.style({ mat: MAT.skin, team: 0, line: 0.35, ao: 1.0 }).color(skin);
  tube(geo, [
    [0, noseY0, rz * 0.93],
    [0, (noseY0 + noseY1) * 0.5, rz * 1.04],
    [0, noseY1, rz * 1.09],
  ], [rx * 0.08, rx * 0.11, rx * 0.125], { seg: 6, caps: true });

  // Expressive 3D eyes: sclera, glowing iris, pupil, catchlight dot, upper/lower lashes (line: 0!)
  const eyeY = y0 + h * 0.51;
  const eyeX = rx * 0.40;
  const eyeW = o.eyeW ?? rx * 0.27;
  const eyeH = o.eyeH ?? h * 0.075;
  const slant = o.slant ?? 0.08;
  const lashFlip = o.lashFlip ?? 0.35; // outer corner upturn (~38° stylized)
  const irisCol = o.iris || '#3c2a24';
  const browCol = o.brow || '#261e1c';
  const browTilt = o.browTilt ?? 0.14;
  const browThick = o.browThick ?? rx * 0.075;

  for (const s of [-1, 1]) {
    const ex = s * eyeX, ez = rz * 0.93;
    // Sclera (no outline -> clean readable eye)
    geo.style({ mat: MAT.cloth, team: 0, line: 0, ao: 1.0 }).color('#f5f3ee')
      .sphere(eyeW, eyeH, rz * 0.06, ex, eyeY, ez, 8, 5);
    // Slightly emissive colored iris
    geo.style({ mat: MAT.crystal, team: 0, line: 0, ao: 1.0 }).color(irisCol, 0.16)
      .sphere(eyeW * 0.58, eyeH * 0.82, rz * 0.055, ex - s * eyeW * 0.05, eyeY, ez + rz * 0.03, 8, 4);
    // Dark pupil
    geo.style({ mat: MAT.cloth, team: 0, line: 0, ao: 1.0 }).color('#141118')
      .sphere(eyeW * 0.32, eyeH * 0.52, rz * 0.04, ex - s * eyeW * 0.05, eyeY, ez + rz * 0.055, 6, 4);
    // Specular catchlight dot
    geo.style({ mat: MAT.crystal, team: 0, line: 0, ao: 1.0 }).color('#ffffff', 0.85)
      .sphere(eyeW * 0.16, eyeH * 0.24, rz * 0.025, ex + s * eyeW * 0.16, eyeY + eyeH * 0.28, ez + rz * 0.075, 5, 3);
    // Upper eyelid / eyelash with outer upturn
    const dySlant = Math.sin(slant) * eyeW;
    geo.style({ mat: MAT.cloth, team: 0, line: 0, ao: 1.0 }).color('#1d1720');
    tube(geo, [
      [ex - s * eyeW * 1.05, eyeY + eyeH * 0.45 - dySlant, ez + rz * 0.04],
      [ex,                   eyeY + eyeH * 1.05,           ez + rz * 0.06],
      [ex + s * eyeW * 1.08, eyeY + eyeH * 0.65 + dySlant, ez + rz * 0.01],
      [ex + s * eyeW * (1.28 + lashFlip * 0.22), eyeY + eyeH * (0.92 + lashFlip * 0.55) + dySlant, ez - rz * 0.04],
    ], [eyeH * 0.24, eyeH * 0.34, eyeH * 0.28, eyeH * 0.14], { seg: 5, caps: true });
    // Lower lid rim
    tube(geo, [
      [ex - s * eyeW * 0.85, eyeY - eyeH * 0.72, ez + rz * 0.04],
      [ex,                   eyeY - eyeH * 0.92, ez + rz * 0.055],
      [ex + s * eyeW * 0.90, eyeY - eyeH * 0.62, ez + rz * 0.01],
    ], [eyeH * 0.12, eyeH * 0.14, eyeH * 0.10], { seg: 4, caps: true });

    // Sculpted 3D eyebrow ridge (MAT.fur, line: 0)
    const by = eyeY + h * 0.125;
    const tiltOff = Math.sin(browTilt) * eyeW * 0.85;
    geo.style({ mat: MAT.fur, team: 0, line: 0, ao: 1.0 }).color(browCol);
    tube(geo, [
      [ex - s * eyeW * 0.95, by - tiltOff,          rz * 0.96],
      [ex + s * eyeW * 0.10, by + h * 0.032,        rz * 0.99],
      [ex + s * eyeW * 1.15, by + tiltOff * 0.85,   rz * 0.87],
    ], [browThick * 0.95, browThick * 1.1, browThick * 0.65], { seg: 5, caps: true });

    // Optional cheek blush
    if (o.cheek) {
      geo.style({ mat: MAT.skin, team: 0, line: 0, ao: 1.0 }).color(o.cheek)
        .sphere(rx * 0.16, h * 0.05, rz * 0.035, s * rx * 0.55, y0 + h * 0.34, rz * 0.85, 6, 3);
    }
  }

  // Sculpted 3D mouth: upper & lower lips + optional open grin/scowl teeth (line: 0)
  const mouthY = y0 + h * 0.24;
  const mouthW = (o.mouthW ?? 1.0) * rx * 0.34;
  const smile = clamp(o.smile ?? 0.1, -1, 1);
  const open = clamp(o.open ?? 0, 0, 1);
  const lipCol = o.lip || '#b8685c';
  const cornerDy = smile * h * 0.045;
  const mz = rz * 0.91;

  if (open > 0.2) {
    // Dark mouth interior + bright teeth strip for heroic grin/roar
    geo.style({ mat: MAT.cloth, team: 0, line: 0, ao: 1.0 }).color('#3a181c')
      .sphere(mouthW * 0.88, h * 0.038 * open + 0.008, rz * 0.05, 0, mouthY, mz - 0.01, 7, 4);
    geo.style({ mat: MAT.cloth, team: 0, line: 0, ao: 1.0 }).color('#f7f2e6')
      .box(mouthW * 1.35, h * 0.032 * open + 0.006, rz * 0.04, 0, mouthY - h * 0.005, mz + 0.005);
  }
  geo.style({ mat: MAT.skin, team: 0, line: 0, ao: 1.0 }).color(lipCol);
  tube(geo, [
    [-mouthW, mouthY + cornerDy, mz - 0.02],
    [0, mouthY + h * (0.012 + open * 0.028), mz + 0.022],
    [mouthW, mouthY + cornerDy, mz - 0.02],
  ], [h * 0.016, h * 0.024, h * 0.016], { seg: 5, caps: true });
  tube(geo, [
    [-mouthW * 0.92, mouthY + cornerDy - h * 0.006, mz - 0.022],
    [0, mouthY - h * (0.016 + open * 0.034), mz + 0.018],
    [mouthW * 0.92, mouthY + cornerDy - h * 0.006, mz - 0.022],
  ], [h * 0.015, h * 0.022, h * 0.015], { seg: 5, caps: true });

  geo.ms = prevStyle;
  return geo;
}

// Bake localized team tint into vertex RGB for aMat.y > 0 vertices (preserving hero main colors).
export function applyTeamChannel(groups, team) {
  const tcHex = TEAM_MAIN[team];
  if (!tcHex) return false;
  const tc = hex(tcHex);
  for (const geo of Object.values(groups)) {
    const b = geo.buf;
    for (let i = 0; i < geo.n; i += VERTEX_STRIDE) {
      const tw = b[i + 11];
      if (tw > 1e-4) {
        b[i + 6] = lerp(b[i + 6], tc[0], tw);
        b[i + 7] = lerp(b[i + 7], tc[1], tw);
        b[i + 8] = lerp(b[i + 8], tc[2], tw);
      }
    }
  }
  return true;
}

// ---- shared hero 16-segment body & articulated 3-segment cape builders ------
function heroBody(g, s, o) {
  const k = s.torsoBulk, lk = s.limbBulk;
  const trim = o.trim || o.belt || o.torso2;

  // Hips / pelvis (hips group)
  g.hips.style({ mat: o.torsoMat ?? MAT.cloth, team: 0, line: 1, ao: 0.96 }).color(o.torso2);
  lathe(g.hips, [
    [0.19 * k, s.hipY - 0.08],
    [0.23 * k, s.hipY + 0.02],
    [0.21 * k, s.waistY + 0.05],
  ], { seg: 12, scaleZ: 0.80, caps: true });
  // Waist belt + metallic buckle + localized team belt piping
  g.hips.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color(o.belt || '#372e34');
  lathe(g.hips, [[0.232 * k, s.waistY - 0.04], [0.236 * k, s.waistY + 0.05]], { seg: 12, scaleZ: 0.82, caps: false });
  g.hips.style({ mat: MAT.cloth, team: 0.9, line: 1, ao: 1.0 }).color('#e8e4dc');
  lathe(g.hips, [[0.242 * k, s.waistY - 0.052], [0.242 * k, s.waistY - 0.026]], { seg: 12, scaleZ: 0.83, caps: false });
  g.hips.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(trim);
  bevel(g.hips, 0.13 * k, 0.075, 0.04, 0.012, 0, s.waistY - 0.032, 0.195 * k);

  // Torso / ribcage / shoulders (torso group)
  g.torso.style({ mat: o.torsoMat ?? MAT.cloth, team: 0, line: 1, ao: 1.0 }).color(o.torso);
  lathe(g.torso, [
    [0.195 * k, s.waistY - 0.02],
    [0.22 * k,  lerp(s.waistY, s.chestY, 0.45)],
    [0.285 * k, s.chestY],
    [0.295 * k, s.shoulderY - 0.02],
    [0.16 * k,  s.neckY + 0.01],
  ], { seg: 12, scaleZ: 0.78, caps: true, c0: shade(hex(o.torso), 0.90), c1: o.torso });

  // Sculpted chest armor plate if hero wears armor
  if (o.chest) {
    const armor = hex(o.chest);
    g.torso.style({ mat: o.chestMat ?? MAT.metal, team: 0, line: 1, ao: 1.0 });
    for (const side of [-1, 1]) {
      const edge = (w, y, z) => [side * w * k, y, z * k];
      const ridge = [0, s.chestY + 0.02, 0.255 * k], mid = edge(0.21, s.chestY, 0.175);
      g.torso.color(shade(armor, 0.84)).quad([0, s.waistY + 0.12, 0.215 * k], edge(0.16, s.waistY + 0.15, 0.165), mid, ridge);
      g.torso.color(armor).quad(ridge, mid, edge(0.25, s.shoulderY - 0.01, 0.165), [0, s.shoulderY + 0.01, 0.23 * k]);
    }
    // Team-colored shoulder strap accents across collar/shoulder seam
    g.torso.style({ mat: MAT.cloth, team: 0.9, line: 1, ao: 1.0 }).color('#ebe6dc');
    for (const side of [-1, 1]) {
      bevel(g.torso, 0.06 * k, 0.045, 0.26 * k, 0.01, side * (s.shoulderX * 0.66), s.shoulderY - 0.01, 0.01);
    }
  } else {
    // Cloth/robe heroes: team-colored shoulder/sash trim
    g.torso.style({ mat: MAT.cloth, team: 0.9, line: 1, ao: 1.0 }).color('#ebe6dc');
    for (const side of [-1, 1]) {
      bevel(g.torso, 0.05 * k, 0.038, 0.22 * k, 0.008, side * (s.shoulderX * 0.68), s.shoulderY - 0.01, 0.01);
    }
  }

  // Articulated 4-limb segments: armL/R -> foreL/R, thighL/R -> shinL/R
  const armR = 0.072 * lk, foreR = 0.058 * lk, thighR = 0.095 * lk, shinR = 0.072 * lk;
  for (const side of [-1, 1]) {
    const arm = side < 0 ? g.armL : g.armR;
    const fore = side < 0 ? g.foreL : g.foreR;
    const thigh = side < 0 ? g.thighL : g.thighR;
    const shin = side < 0 ? g.shinL : g.shinR;
    const ax = side * s.shoulderX, lx = side * s.hipX;

    // Upper arm + shoulder pauldron + elbow joint sphere (gapless bend!)
    arm.style({ mat: o.armMat ?? MAT.cloth, team: 0, line: 1, ao: 1.0 }).color(o.arm);
    lathe(arm, [
      [armR * 0.85, s.elbowY - 0.01],
      [armR * 0.98, lerp(s.elbowY, s.shoulderY, 0.5)],
      [armR * 1.12, s.shoulderY + 0.02],
    ], { seg: 8, x: ax, caps: true });
    arm.sphere(armR * 0.92, armR * 0.92, armR * 0.92, ax, s.elbowY, 0, 7, 5);
    if (o.shoulder) {
      arm.style({ mat: o.shoulderMat ?? MAT.metal, team: 0, line: 1, ao: 1.0 }).color(o.shoulder)
        .sphere(0.145 * lk, 0.115 * lk, 0.145 * lk, ax + side * 0.02, s.shoulderY + 0.03, 0, 9, 5, 0, 0.68);
      // Localized team trim band on pauldron rim
      arm.style({ mat: MAT.cloth, team: 0.92, line: 1, ao: 1.0 }).color('#ece8df')
        .cyl(0.142 * lk, 0.146 * lk, 0.026, 9, ax + side * 0.02, s.shoulderY - 0.015, 0, { caps: false });
    }

    // Forearm + cuff + sculpted hand
    fore.style({ mat: o.armMat ?? MAT.cloth, team: 0, line: 1, ao: 1.0 }).color(o.arm);
    lathe(fore, [
      [foreR * 0.82, s.handY + 0.03],
      [foreR * 0.96, lerp(s.handY, s.elbowY, 0.55)],
      [foreR * 1.06, s.elbowY + 0.02],
    ], { seg: 8, x: ax, caps: true });
    fore.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color(trim)
      .cyl(foreR * 1.12, foreR * 1.18, 0.075, 8, ax, s.handY + 0.045, 0);
    fore.style({ mat: o.glove ? MAT.leather : MAT.skin, team: 0, line: 1, ao: 1.0 }).color(o.glove || o.skin)
      .sphere(foreR * 1.12, foreR * 1.18, foreR * 1.12, ax, s.handY, 0.02, 8, 5);

    // Thigh + seamless knee cap
    thigh.style({ mat: o.legMat ?? MAT.cloth, team: 0, line: 1, ao: 0.98 }).color(o.leg);
    lathe(thigh, [
      [thighR * 0.82, s.kneeY - 0.01],
      [thighR * 0.98, lerp(s.kneeY, s.hipY, 0.52)],
      [thighR * 1.14, s.hipY + 0.04],
    ], { seg: 9, x: lx, caps: true });
    thigh.sphere(thighR * 0.88, thighR * 0.88, thighR * 0.88, lx, s.kneeY, 0, 7, 5);

    // Shin + knee guard + sculpted beveled boot grounded at y = 0
    shin.style({ mat: o.legMat ?? MAT.cloth, team: 0, line: 1, ao: 0.96 }).color(o.leg);
    lathe(shin, [
      [shinR * 0.82, 0.14],
      [shinR * 1.02, lerp(0.14, s.kneeY, 0.58)],
      [shinR * 1.05, s.kneeY + 0.02],
    ], { seg: 9, x: lx, caps: true });
    shin.style({ mat: o.bootMat ?? MAT.metal, team: 0, line: 1, ao: 1.0 }).color(trim);
    bevel(shin, shinR * 1.9, 0.085, 0.06, 0.015, lx, s.kneeY - 0.04, shinR * 0.95);
    // Boot shaft + foot resting cleanly on y = 0
    shin.style({ mat: o.bootMat ?? MAT.leather, team: 0, line: 1, ao: 0.92 }).color(o.boot);
    lathe(shin, [[shinR * 0.98, 0.07], [shinR * 1.08, 0.24]], { seg: 8, x: lx, caps: true });
    bevel(shin, shinR * 2.2, 0.11, 0.28 * lk, 0.025, lx, 0, 0.05 * lk);
  }
}

/** 3-segment articulated cape across cape0 -> cape1 -> cape2 (for 2-segment angular-velocity damping). */
function heroCape3(g, s, color, lining, w = s.capeW, len = s.capeLen) {
  const segLen = len / 3;
  const colOut = typeof color === 'string' ? hex(color) : color;
  const colIn = lining ? (typeof lining === 'string' ? hex(lining) : lining) : shade(colOut, 0.72);
  const segs = [g.cape0, g.cape1, g.cape2];
  const widths = [w * 0.36, w * 0.43, w * 0.49, w * 0.54];
  const zs = [s.capeZ, s.capeZ - 0.04, s.capeZ - 0.09, s.capeZ - 0.15];
  const ys = [s.capeY, s.capeY - segLen, s.capeY - segLen * 2, s.capeY - segLen * 3];
  const thick = 0.026;
  for (let i = 0; i < 3; i++) {
    const geo = segs[i];
    const w0 = widths[i], w1 = widths[i + 1], y0 = ys[i], y1 = ys[i + 1], z0 = zs[i], z1 = zs[i + 1];
    // Outer back face (normal -Z) + inner face (normal +Z) + side edges -> solid thin slab for clean outlines
    geo.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 - i * 0.04 }).color(colOut)
      .quad([w0, y0, z0 - thick], [-w0, y0, z0 - thick], [-w1, y1, z1 - thick], [w1, y1, z1 - thick]);
    geo.color(colIn)
      .quad([-w0, y0, z0], [w0, y0, z0], [w1, y1, z1], [-w1, y1, z1]);
    // Side edges
    geo.color(colOut)
      .quad([-w0, y0, z0 - thick], [-w0, y0, z0], [-w1, y1, z1], [-w1, y1, z1 - thick])
      .quad([w0, y0, z0], [w0, y0, z0 - thick], [w1, y1, z1 - thick], [w1, y1, z1]);
    // Bottom hem on final segment with localized team border stripe
    if (i === 2) {
      geo.style({ mat: MAT.cloth, team: 0.9, line: 1, ao: 1.0 }).color('#ece8df')
        .quad([w1 * 0.98, y1 + 0.06, z1 - thick - 0.004], [-w1 * 0.98, y1 + 0.06, z1 - thick - 0.004], [-w1, y1, z1 - thick - 0.004], [w1, y1, z1 - thick - 0.004])
        .quad([-w1, y1, z1], [w1, y1, z1], [w1, y1, z1 - thick], [-w1, y1, z1 - thick]);
    }
  }
}

/** 3-segment split twin ribbons / scarf tails across cape0 -> cape1 -> cape2. */
function heroTails3(g, s, color, len = s.capeLen, width = 0.11, teamTip = true) {
  const segLen = len / 3;
  const segs = [g.cape0, g.cape1, g.cape2];
  const thick = 0.02;
  for (let i = 0; i < 3; i++) {
    const geo = segs[i];
    const y0 = s.capeY - segLen * i, y1 = s.capeY - segLen * (i + 1);
    const z0 = s.capeZ - i * 0.06, z1 = s.capeZ - (i + 1) * 0.07;
    const xOff0 = 0.06 + i * 0.045, xOff1 = 0.06 + (i + 1) * 0.055;
    const w0 = width * (1 - i * 0.1), w1 = width * (1 - (i + 1) * 0.15);
    for (const side of [-1, 1]) {
      const a0 = side * xOff0, b0 = side * (xOff0 + w0), a1 = side * xOff1, b1 = side * (xOff1 + w1);
      const l0 = Math.min(a0, b0), r0 = Math.max(a0, b0), l1 = Math.min(a1, b1), r1 = Math.max(a1, b1);
      geo.style({ mat: MAT.cloth, team: (teamTip && i === 2) ? 0.85 : 0, line: 1, ao: 0.98 }).color(color)
        .quad([r0, y0, z0 - thick], [l0, y0, z0 - thick], [l1, y1, z1 - thick], [r1, y1, z1 - thick])
        .quad([l0, y0, z0], [r0, y0, z0], [r1, y1, z1], [l1, y1, z1]);
    }
  }
}

function finalizeHero(id, g, s, style, team) {
  const height = s.headBaseY + s.headH;
  const { worldHeight, worldScale } = computeHeroWorldScale({ id, height, defScale: s.defScale, sizeMult: s.sizeMult }, id);
  const teamBaked = Boolean(team && TEAM_MAIN[team]);
  if (teamBaked) applyTeamChannel(g, team);
  return {
    rig: 'humanoid16',
    id,
    groups: g,
    pivots: heroPivots(s),
    parents: HERO_PARENTS,
    joints: HERO_JOINTS,
    height,
    headHeight: s.headH,
    legHeight: s.hipY,
    shoulderWidth: s.shoulderX * 2,
    defScale: s.defScale,
    sizeMult: s.sizeMult,
    worldScale,
    worldHeight,
    spec: s,
    team: team || null,
    teamColor: TEAM_MAIN[team] || TEAM_MAIN.blue,
    teamBaked,
    style: { hero: true, ...style },
  };
}

// Legacy chibi body & helpers (still used by minions and jungle golems).
function body(g, o) {
  const k = o.bulk || 1;
  g.body.color(o.torso).at(M.scale(k, 1, .8 * k)).cyl(.33, .41, .7, 10, 0, .5, 0);
  if (o.robe) g.body.color(o.robe).at(M.scale(k, 1, .9 * k)).cyl(.56, .33, .56, 12, 0, .04, 0);
  else g.body.color(o.torso2).at(M.scale(k, 1, .85 * k)).cyl(.44, .35, .24, 10, 0, .34, 0, { caps: false });
  g.body.at(null);
  if (o.chest) {
    const first = g.body.n, armor = hex(o.chest, -.62);
    for (const side of [-1, 1]) {
      const edge = (width,y,z) => [side*width*k,y,z*k];
      const ridge = [0,.96,.375*k], mid = edge(.28,.94,.23);
      g.body.color(shade(armor,.82)).quad([0,.76,.32*k],edge(.21,.80,.22),mid,ridge);
      g.body.color(armor).quad(ridge,mid,edge(.34,1.12,.22),[0,1.15,.33*k]);
    }
    for (let i=first; i<g.body.n; i+=VERTEX_STRIDE) {
      const tone=.88+.15*(g.body.buf[i+1]-.76)/.39;
      for(let ch=6;ch<9;ch++) g.body.buf[i+ch]*=tone;
    }
  }
  const trim = o.trim || o.belt || o.torso2;
  g.body.color('#372e34').at(M.scale(k,1,.82*k)).cyl(.354,.36,.10,10,0,.54,0,{caps:false}).at(null);
  g.body.color(trim,-.52).box(.17*k,.075,.035,0,.556,.29*k);
  for (const s of [-1, 1]) {
    const arm = s < 0 ? g.armL : g.armR, leg = s < 0 ? g.legL : g.legR;
    arm.color(o.arm).cyl(.1, .115, .5, 8, s * SHOULDER_X * k, .63, 0);
    arm.color(o.glove || o.skin).sphere(.125, .125, .125, s * SHOULDER_X * k, .6, .02, 8, 5);
    arm.color(trim).cyl(.12 * k, .12 * k, .075, 8, s * SHOULDER_X * k, .65, 0);
    if (o.shoulder) arm.color(o.shoulder).sphere(.21 * k, .17, .21 * k, s * SHOULDER_X * k, 1.17, 0, 8, 5);
    leg.color(o.leg).cyl(.125, .145, .4, 8, s * .17, .16, 0);
    leg.color(trim).box(.22 * k, .09, .055, s * .17, .25, .18);
    leg.color(o.boot).at(M.chain(M.translate(s*.17,0,0),M.rotZ(-Math.PI/2)))
      .prism([[0,-.12],[-.18,-.10],[-.16,.09],[-.105,.25],[-.045,.28],[-.01,.16]],-.12,.12).at(null);
  }
}
function cape(g, color, lining, w = .88, len = 1.08) {
  const p = PIVOTS.cape;
  g.cape.color(color).at(M.chain(M.translate(p[0], p[1], p[2]), M.rotX(-.1)));
  g.cape.quad([-w * .36, 0, 0], [w * .36, 0, 0], [w * .5, -len, -.06], [-w * .5, -len, -.06]);
  g.cape.color(lining || shade(typeof color === 'string' ? hex(color) : color, .7)).quad([w * .36, 0, .03], [-w * .36, 0, .03], [-w * .5, -len, -.03], [w * .5, -len, -.03]);
  g.cape.at(null);
}
// blade polygon drawn in the X-Y plane (thin in Z); pts are [x,y]
function plate(geo, pts, thick, m) {
  geo.at(M.chain(m, M.rotX(-Math.PI / 2))).prism(pts.map(p => [p[0], p[1]]), -thick / 2, thick / 2).at(null);
}

// Smooth band between two narrow raised piping lines.
function inlayBand(mesh, band, highlight, seg, r0, r1, height, y) {
  const start = mesh.n;
  mesh.color(band).cyl(r0,r1,height,seg,0,y,0,{caps:false});
  for (let i=start; i<mesh.n; i+=VERTEX_STRIDE) {
    const tone = mesh.buf[i+1] < y+height*.5 ? .81 : 1;
    for (let ch=6; ch<9; ch++) mesh.buf[i+ch] *= tone;
  }
  mesh.style({ mat: MAT.metal }).color(highlight).cyl(r0+.004,r0+.004,.014,seg,0,y,0,{caps:false})
    .cyl(r1+.004,r1+.004,.014,seg,0,y+height-.014,0,{caps:false});
}

// ---- heroes (16-segment stylized base; hero-specific visual redesigns in r22-r24) ----
function fighter(team) { // 程咬金: red cape, crested helmet, plate armour, great two-handed axe
  const s = HERO_SPECS.fighter, g = newHeroGroups(), gold = '#e0a63c', iron = '#4a4650', red = '#cf2f22';
  heroBody(g, s, {
    skin: '#f2c391', torso: gold, torso2: iron, belt: '#7a2a1c', chest: '#f1c257',
    arm: iron, glove: '#7a4a2a', leg: '#5a3a2a', boot: iron, shoulder: gold,
    torsoMat: MAT.metal, chestMat: MAT.metal, armMat: MAT.metal, shoulderMat: MAT.metal, legMat: MAT.leather, bootMat: MAT.metal,
  });
  // Armored waist tassets (hips) with localized team edge on front/back plates
  for (let i = 0; i < 4; i++) {
    g.hips.style({ mat: MAT.metal, team: i % 2 ? 0 : 0.75, line: 1, ao: 1.0 }).color(i % 2 ? gold : '#b9822c')
      .at(M.chain(M.rotY(i * TAU / 4 + TAU / 8), M.translate(0, s.hipY - 0.14, 0.23)))
      .quad([-.10, .18, -.03], [.10, .18, -.03], [.13, -.04, .02], [-.13, -.04, .02]).at(null);
  }
  g.torso.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color('#9d4d25')
    .quad([-.14, s.chestY + 0.06, .245], [0, s.chestY - 0.04, .285], [.14, s.chestY + 0.06, .245], [0, s.chestY - 0.11, .285]);
  // Sculpted expressive grinning head + iron helmet + crest + beard
  buildHead(g.head, s, { skin: '#f2c391', cheek: '#e79a7b', smile: 0.75, open: 0.52, browTilt: -0.06, iris: '#4a2b1c', brow: '#3a2a22' });
  const hy = s.headBaseY + s.headH * 0.52;
  g.head.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(iron)
    .sphere(s.headRx + 0.032, s.headH * 0.54, s.headRz + 0.032, 0, hy + 0.02, 0, 12, 6, 0, 0.50);
  inlayBand(g.head, gold, '#ffdc79', 12, s.headRx + 0.04, s.headRx + 0.03, 0.065, hy + 0.03);
  // Sculpted beard (MAT.fur)
  g.head.style({ mat: MAT.fur, team: 0, line: 0.8, ao: 0.96 }).color('#3a2a22')
    .sphere(s.headRx * 0.68, s.headH * 0.22, s.headRz * 0.45, 0, s.headBaseY + 0.06, s.headRz * 0.72, 8, 5);
  // Helmet plume holder + red plume (kept compact to preserve tank > fighter height gradient)
  inlayBand(g.head, gold, '#fff0a8', 6, 0.055, 0.045, 0.09, s.headBaseY + s.headH - 0.02);
  g.head.style({ mat: MAT.fur, team: 0, line: 1, ao: 1.0 }).color(red)
    .sphere(0.065, 0.115, 0.16, 0, s.headBaseY + s.headH + 0.10, -0.06, 8, 5)
    .sphere(0.05, 0.08, 0.13, 0, s.headBaseY + s.headH + 0.02, -0.22, 6, 4);
  heroCape3(g, s, red, '#8f1f18');
  for (const side of [-1, 1]) g.torso.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(gold).sphere(0.055, 0.05, 0.07, side * 0.22, s.shoulderY - 0.02, -0.15, 6, 4);
  // Two-handed axe in weaponR (beveled extruded double blades)
  const wm = M.chain(M.translate(s.shoulderX, s.handY, 0.04), M.rotZ(-1.05), M.rotX(0.22));
  g.weaponR.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color('#6b4a2b').at(wm)
    .cyl(0.038, 0.038, 1.62, 6, 0, -0.45, 0)
    .style({ mat: MAT.metal }).color(gold).cyl(0.062, 0.062, 0.10, 6, 0, 1.16, 0).cyl(0.052, 0.0, 0.18, 6, 0, 1.26, 0).at(null);
  for (const side of [-1, 1]) {
    g.weaponR.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color('#c3ced8');
    extrude(g.weaponR, [[side * 0.04, 0.90], [side * 0.25, 0.86], [side * 0.42, 0.64], [side * 0.52, 1.00], [side * 0.42, 1.36], [side * 0.25, 1.15], [side * 0.04, 1.10]], 0.05, { bevel: 0.012, m: wm });
    g.weaponR.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(gold);
    extrude(g.weaponR, [[side * 0.42, 0.64], [side * 0.50, 0.62], [side * 0.61, 1.00], [side * 0.50, 1.38], [side * 0.42, 1.36], [side * 0.52, 1.00]], 0.062, { bevel: 0.012, m: wm });
  }
  return finalizeHero('fighter', g, s, { twoHanded: true, attack: 'swing', armBase: -0.18, elbowBase: 0.35 }, team);
}

function tank(team) { // 樊哙: heavy steel, tower shield, short mace (tallest & broadest)
  const s = HERO_SPECS.tank, g = newHeroGroups(), steel = '#74808e', dark = '#48525e', gold = '#d9a441', brown = '#7a4e30';
  heroBody(g, s, {
    skin: '#e9b98c', torso: steel, torso2: dark, belt: brown, chest: '#8c98a6',
    arm: dark, glove: brown, leg: '#4a3a30', boot: dark, shoulder: steel,
    torsoMat: MAT.metal, chestMat: MAT.metal, armMat: MAT.metal, shoulderMat: MAT.metal, legMat: MAT.leather, bootMat: MAT.metal,
  });
  buildHead(g.head, s, { skin: '#e9b98c', smile: -0.55, open: 0.35, browTilt: 0.32, browThick: 0.022, iris: '#38251a', brow: '#3a261c' });
  const hy = s.headBaseY + s.headH * 0.52;
  g.head.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(steel)
    .sphere(s.headRx + 0.034, s.headH * 0.55, s.headRz + 0.034, 0, hy + 0.02, 0, 12, 6, 0, 0.54);
  inlayBand(g.head, gold, '#f9d888', 12, s.headRx + 0.042, s.headRx + 0.032, 0.065, hy + 0.03);
  g.head.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(dark).box(0.065, 0.19, 0.055, 0, hy - 0.06, s.headRz + 0.02);
  for (const side of [-1, 1]) {
    g.head.style({ mat: MAT.rock, team: 0, line: 1, ao: 1.0 }).color('#e8e0cc')
      .at(M.chain(M.translate(side * (s.headRx + 0.01), hy + 0.12, 0), M.rotZ(-side * 0.85))).cyl(0.048, 0, 0.24, 6).at(null);
  }
  g.head.style({ mat: MAT.fur, team: 0, line: 0.8, ao: 0.96 }).color('#4a3324')
    .sphere(s.headRx * 0.78, s.headH * 0.24, s.headRz * 0.48, 0, s.headBaseY + 0.06, s.headRz * 0.72, 8, 5);
  heroCape3(g, s, brown, '#5a3822');
  // Heavy tower shield in weaponL with localized team crest
  const sm = M.chain(M.translate(-s.shoulderX - 0.08, s.handY + 0.14, 0.18), M.rotY(-0.25));
  g.weaponL.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(steel).at(sm);
  bevel(g.weaponL, 0.68, 0.94, 0.085, 0.02, 0, -0.45, 0);
  g.weaponL.color(gold)
    .box(0.73, 0.08, 0.10, 0, 0.44, 0).box(0.73, 0.08, 0.10, 0, -0.47, 0)
    .box(0.08, 0.94, 0.10, -0.33, -0.45, 0).box(0.08, 0.94, 0.10, 0.33, -0.45, 0)
    .at(M.chain(sm, M.translate(0, 0.02, 0.055), M.rotX(Math.PI / 2))).cyl(0.16, 0.08, 0.08, 8).at(null);
  g.weaponL.style({ mat: MAT.cloth, team: 0.92, line: 1, ao: 1.0 }).color('#d9dfe6').at(sm);
  for (const side of [-1, 1]) g.weaponL.quad([0, 0.26, 0.052], [side * 0.24, 0.34, 0.052], [side * 0.20, 0.22, 0.052], [0, 0.12, 0.052]);
  g.weaponL.at(null);
  // Short heavy mace in weaponR
  const wm = M.chain(M.translate(s.shoulderX, s.handY, 0.04), M.rotX(0.78));
  g.weaponR.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color('#5d4630').at(wm)
    .cyl(0.042, 0.042, 0.92, 6, 0, -0.18, 0)
    .style({ mat: MAT.metal }).color(dark).cyl(0.16, 0.16, 0.28, 8, 0, 0.64, 0)
    .color(gold).cyl(0.18, 0.18, 0.055, 8, 0, 0.76, 0).at(null);
  return finalizeHero('tank', g, s, { attack: 'swing', armBase: -0.35, elbowBase: 0.42, shield: true }, team);
}

function mage(team) { // 王昭君: slender silhouette, indigo/cream robe, pipa, twin ribbons
  const s = HERO_SPECS.mage, g = newHeroGroups(), indigo = '#4353b4', cream = '#f6f0e6', red = '#c8324a';
  heroBody(g, s, {
    skin: '#fbe0cf', torso: cream, torso2: indigo, belt: red, arm: indigo,
    leg: cream, boot: indigo, torsoMat: MAT.cloth, armMat: MAT.cloth, legMat: MAT.cloth, bootMat: MAT.leather,
  });
  // Layered skirt on hips + flowing cuffs on forearms
  g.hips.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.98 }).color('#9bbfe7');
  lathe(g.hips, [[0.34, 0.14], [0.27, 0.44], [0.21, s.hipY + 0.04]], { seg: 14, caps: false, c0: '#9bbfe7', c1: '#d2e5fa' });
  g.hips.style({ mat: MAT.cloth, team: 0.85, line: 1, ao: 1.0 }).color('#e6ecf6')
    .cyl(0.345, 0.33, 0.05, 14, 0, 0.14, 0, { caps: false });
  for (const side of [-1, 1]) {
    g.torso.style({ mat: MAT.cloth, team: 0, line: 1, ao: 1.0 }).color('#accce7')
      .quad([side * 0.18, s.shoulderY - 0.02, 0.14], [side * 0.13, s.shoulderY - 0.01, 0.17], [-side * 0.06, s.chestY - 0.04, 0.21], [-side * 0.10, s.chestY - 0.03, 0.195]);
    (side < 0 ? g.foreL : g.foreR).style({ mat: MAT.cloth, team: 0, line: 1, ao: 1.0 }).color(cream)
      .cyl(0.11, 0.072, 0.26, 10, side * s.shoulderX, s.handY + 0.04, 0, { caps: false });
  }
  // Sculpted expressive serene face (upturned lashes + cheek blush)
  buildHead(g.head, s, { skin: '#fbe0cf', cheek: '#f4a9a9', smile: 0.28, open: 0, browTilt: 0.04, lashFlip: 0.68, iris: '#3c4d8a', lip: '#c84858', brow: '#241c2c' });
  const hy = s.headBaseY + s.headH * 0.52;
  g.head.style({ mat: MAT.fur, team: 0, line: 1, ao: 0.98 }).color('#231c2c')
    .sphere(s.headRx + 0.032, s.headH * 0.54, s.headRz + 0.032, 0, hy + 0.015, -0.025, 12, 6, 0, 0.44)
    .sphere(0.17, 0.36, 0.10, 0, hy - 0.24, -s.headRz - 0.03, 8, 6)
    .sphere(0.10, 0.10, 0.10, 0, s.headBaseY + s.headH + 0.04, -0.04, 8, 5);
  g.head.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color('#d6ac5a')
    .at(M.chain(M.translate(-0.14, s.headBaseY + s.headH + 0.02, -0.04), M.rotZ(-1.24))).cyl(0.014, 0.017, 0.36, 6).at(null);
  for (const side of [-1, 0, 1]) {
    g.head.style({ mat: MAT.crystal, team: 0, line: 0.6, ao: 1.0 }).color('#a3dafa', 0.18)
      .crystal(0.042, 0.11 - Math.abs(side) * 0.028, 5, side * 0.072, s.headBaseY + s.headH + 0.01, 0.12);
  }
  heroTails3(g, s, '#86b7df', s.capeLen, 0.095, true);
  // Pipa in weaponL
  const pm = M.chain(M.translate(-s.shoulderX + 0.34, s.handY + 0.12, 0.30), M.rotZ(0.88));
  g.weaponL.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color('#a66a3a').at(pm)
    .sphere(0.17, 0.175, 0.072, 0, -0.04, 0, 10, 5)
    .at(M.chain(pm, M.scale(1, 1, 0.42))).cyl(0.155, 0.036, 0.28, 10, 0, -0.02, 0)
    .at(pm).color('#6f4324').cyl(0.035, 0.032, 0.48, 6, 0, 0.20, 0)
    .style({ mat: MAT.metal }).color('#f3d27a').box(0.16, 0.04, 0.048, 0, 0.65, 0)
    .style({ mat: MAT.crystal, line: 0 }).color(hex('#bfe4ff', 0.9)).box(0.13, 0.025, 0.025, 0, -0.06, 0.072).at(null);
  for (const x of [-0.04, -0.013, 0.013, 0.04]) {
    g.weaponL.style({ mat: MAT.crystal, line: 0 }).color('#ffe4ab', 0.25).at(pm)
      .quad([x - 0.004, -0.055, 0.078], [x + 0.004, -0.055, 0.078], [x * 0.55 + 0.004, 0.62, 0.038], [x * 0.55 - 0.004, 0.62, 0.038]).at(null);
  }
  return finalizeHero('mage', g, s, { attack: 'cast', armBase: -0.55, armLBase: -0.22, elbowBase: 0.65 }, team);
}

function marksman(team) { // 李广: long ape-arms, teal coat, cream trousers, curved tube bow & quiver
  const s = HERO_SPECS.marksman, g = newHeroGroups(), teal = '#2f8f8a', cream = '#e9e2cf', gold = '#c99a45', leather = '#7b5433';
  heroBody(g, s, {
    skin: '#f0c79c', torso: teal, torso2: leather, belt: gold, chest: '#3aa39c',
    arm: teal, glove: leather, leg: cream, boot: leather, shoulder: leather,
    torsoMat: MAT.cloth, chestMat: MAT.leather, armMat: MAT.cloth, shoulderMat: MAT.leather, legMat: MAT.cloth, bootMat: MAT.leather,
  });
  g.torso.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color(leather)
    .quad([-.19, s.shoulderY - 0.04, .18], [-.13, s.shoulderY - 0.02, .21], [.05, s.chestY - 0.06, .245], [.01, s.chestY - 0.09, .245])
    .quad([.01, s.chestY - 0.09, .245], [.05, s.chestY - 0.06, .245], [.20, s.waistY + 0.02, .17], [.16, s.waistY - 0.01, .19]);
  // Quiver on back of torso with team-colored arrow fletching
  const qm = M.chain(M.translate(0.16, s.waistY + 0.08, -0.24), M.rotZ(0.32));
  g.torso.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color(leather).at(qm).cyl(0.075, 0.085, 0.48, 8)
    .style({ mat: MAT.fur, team: 0.92, line: 1, ao: 1.0 }).color('#eaf7f0').cyl(0.068, 0.02, 0.13, 6, 0, 0.48, 0).at(null);
  // Sculpted stern ranger face
  buildHead(g.head, s, { skin: '#f0c79c', smile: 0.04, open: 0, browTilt: 0.18, eyeH: 0.036, iris: '#2a3a36', brow: '#2b2422' });
  const hy = s.headBaseY + s.headH * 0.52;
  g.head.style({ mat: MAT.fur, team: 0, line: 1, ao: 0.98 }).color('#2b2422')
    .sphere(s.headRx + 0.028, s.headH * 0.53, s.headRz + 0.028, 0, hy + 0.015, -0.015, 12, 6, 0, 0.46);
  inlayBand(g.head, gold, '#f2e7bf', 12, s.headRx + 0.034, s.headRx + 0.028, 0.065, hy + 0.06);
  g.head.style({ mat: MAT.fur, team: 0, line: 1, ao: 1.0 }).color('#2b2422')
    .sphere(0.075, 0.075, 0.075, 0, s.headBaseY + s.headH + 0.03, -0.05, 6, 4)
    .style({ mat: MAT.fur, team: 0.85, line: 1, ao: 1.0 }).color('#eaf7f0')
    .at(M.chain(M.translate(0.06, s.headBaseY + s.headH + 0.04, -0.06), M.rotZ(-0.48))).cyl(0.024, 0, 0.22, 5).at(null);
  heroCape3(g, s, teal, '#1f5f5c');
  // Smooth curved bow in weaponL built with tube() + no-outline string
  const bm = M.chain(M.translate(-s.shoulderX, s.handY, 0.04), M.rotX(1.38), M.translate(0, 0, -0.32));
  const bowPts = [];
  for (let i = 0; i <= 10; i++) {
    const a = -1.15 + 2.3 * i / 10, r = 0.78;
    bowPts.push([0, Math.sin(a) * r, Math.cos(a) * r - 0.46]);
  }
  g.weaponL.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color('#8a5a2c').at(bm);
  tube(g.weaponL, bowPts, t => lerp(0.018, 0.032, Math.sin(t * Math.PI)), { seg: 6, caps: true });
  g.weaponL.style({ mat: MAT.cloth, team: 0, line: 0, ao: 1.0 }).color('#f4f0e2').box(0.012, 1.42, 0.012, 0, -0.71, -0.14).at(null);
  return finalizeHero('marksman', g, s, { attack: 'shoot', armBase: -0.25, armLBase: -1.15, elbowBase: 0.40 }, team);
}

function assassin(team) { // 荆轲: lean silhouette, violet hood, split scarf, twin beveled daggers
  const s = HERO_SPECS.assassin, g = newHeroGroups(), black = '#2a2538', violet = '#4a3e6e', white = '#ece8de', glow = '#b48cff';
  heroBody(g, s, {
    skin: '#f1d2b6', torso: black, torso2: violet, belt: glow, arm: black,
    glove: violet, leg: black, boot: '#1c1926', shoulder: violet,
    torsoMat: MAT.cloth, armMat: MAT.cloth, shoulderMat: MAT.leather, legMat: MAT.cloth, bootMat: MAT.leather,
  });
  inlayBand(g.torso, white, '#ada3cb', 10, 0.21, 0.24, 0.11, s.shoulderY - 0.06);
  g.torso.style({ mat: MAT.cloth, team: 0.85, line: 1, ao: 1.0 }).color('#c8c2d8')
    .quad([-.16, s.shoulderY - 0.04, .145], [-.12, s.shoulderY - 0.02, .175], [.15, s.waistY + 0.05, .18], [.11, s.waistY + 0.03, .195]);
  // Sculpted sharp-eyed assassin face + hood
  buildHead(g.head, s, { skin: '#f1d2b6', smile: -0.12, open: 0, eyeH: 0.032, slant: 0.14, browTilt: 0.26, iris: '#463868', brow: '#1f1a28' });
  const hy = s.headBaseY + s.headH * 0.52;
  g.head.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 }).color('#392c54')
    .sphere(s.headRx + 0.036, s.headH * 0.56, s.headRz + 0.032, 0, hy + 0.02, -0.025, 12, 5, 0, 0.47);
  g.head.color('#47355f').at(M.chain(M.translate(0, s.headBaseY + s.headH - 0.03, -0.03), M.rotX(-0.52))).cyl(0.16, 0, 0.17, 7).at(null);
  for (const side of [-1, 1]) {
    g.head.color('#49385f').quad([0, hy + 0.19, s.headRz + 0.03], [side * 0.22, hy + 0.16, 0.15], [side * 0.21, s.headBaseY + 0.03, 0.13], [side * 0.14, hy + 0.11, 0.21]);
  }
  g.head.color(white).tri([-0.20, hy + 0.13, 0.16], [-0.14, hy + 0.11, 0.20], [-0.20, s.headBaseY + 0.06, 0.17]);
  g.head.color(black).at(M.scale(1, 1, 0.96)).cyl(0.17, 0.225, 0.13, 12, 0, s.headBaseY + 0.01, 0.015, { caps: false }).at(null);
  heroTails3(g, s, white, s.capeLen, 0.105, true);
  // Twin beveled daggers in weaponL & weaponR
  for (const side of [-1, 1]) {
    const wm = M.chain(M.translate(side * s.shoulderX, s.handY, 0.04), M.rotY(-side * 0.92), M.rotX(-1.76), M.scale(1.18));
    const wp = side < 0 ? g.weaponL : g.weaponR;
    wp.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color('#3a3348').at(wm).cyl(0.036, 0.036, 0.18, 6, 0, -0.09, 0)
      .style({ mat: MAT.crystal }).color(glow, 0.25).box(0.16, 0.032, 0.055, 0, 0.09, 0).at(null);
    wp.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color('#a8a6cb');
    extrude(wp, [[-0.048, 0.12], [0.048, 0.12], [0.04, 0.52], [0, 0.68], [-0.04, 0.52]], 0.026, { bevel: 0.008, m: wm });
    wp.style({ mat: MAT.crystal, line: 0 }).at(wm).color(glow, 0.35).tri([-0.048, 0.12, 0.018], [-0.04, 0.52, 0.018], [0, 0.68, 0.018]).at(null);
  }
  return finalizeHero('assassin', g, s, { attack: 'stab', armBase: -0.35, armLBase: -0.28, elbowBase: 0.58, dual: true }, team);
}
export const HERO_BUILDERS = { fighter, tank, mage, marksman, assassin };

// ---- minions ---------------------------------------------------------------
export function minion(variant, team) {
  const g = newGroups(), armor = '#7f90a6', dark = '#566579', tc = TEAM[team] || TEAM.neutral, big = variant === 'super';
  g.body.color(armor,-.4).cyl(.32,big ? .45 : .39,.66,8,0,.51,0)
    .color(tc).box(.28,.45,.045,0,.48,.31).color('#b49a69',-.4).cyl(.34,.34,.075,8,0,.54,0,{caps:false})
    .color('#d8b48e').sphere(.37,.33,.36,0,HEAD_Y-.02,0,8,5)
    .color(armor,-.55).sphere(.447,.447,.447,0,HEAD_Y+.025,0,8,5,0,.59)
    .color(tc).cyl(.439,.45,.065,8,0,1.54,0,{caps:false})
    .color(tc).sphere(.065,.14,.18,0,2.08,-.04,6,3);
  for (const side of [-1,1]) {
    const arm = side<0 ? g.armL : g.armR, leg=side<0 ? g.legL : g.legR;
    arm.color(dark).cyl(.105,.125,.53,6,side*SHOULDER_X,.60,0)
      .color(big?'#e2b64e':armor,-.4).sphere(.18,.14,.18,side*SHOULDER_X,1.13,0,8,4,0,.6);
    leg.color(dark).cyl(.12,.14,.40,6,side*.17,.12,0,{caps:false}).color('#39414e').box(.25,.16,.34,side*.17,0,.04);
  }
  const h = hand(1), m = M.chain(M.translate(h[0], h[1], h[2]), M.rotX(1.0));
  if (variant === 'ranged') {
    g.armR.color('#7a5a36').at(m).cyl(.04, .04, 1.5, 6, 0, -.5, 0).color('#dfe6ee').cyl(.07, 0, .3, 6, 0, 1.0, 0).at(null); // javelin
    g.body.color('#6d4c2e').at(M.chain(M.translate(-.2, .75, -.34), M.rotZ(-.3))).cyl(.1, .1, .55, 6).at(null);
  } else if (big) {
    g.armR.color('#5a4632').at(m).cyl(.055, .055, 1.5, 6, 0, -.4, 0).color('#c9ced6').box(.46, .32, .32, 0, 1.0, 0).color('#e2b64e').box(.5, .08, .36, 0, 1.12, 0).at(null); // hammer
    cape(g, tc, null, .8, .9);
  } else {
    g.armR.color('#5a4632').at(m).cyl(.045, .045, .2, 6, 0, -.1, 0).color('#e2b64e').box(.26, .05, .08, 0, .1, 0).color('#dfe6ee').at(null);
    plate(g.armR, [[-.07, .15], [.07, .15], [.06, .85], [0, 1.0], [-.06, .85]], .035, m);
    const hl = hand(-1); // round shield
    g.armL.color(tc).at(M.chain(M.translate(hl[0] - .1, hl[1] + .15, hl[2] + .18), M.rotX(Math.PI / 2))).cyl(.36, .36, .06, 8).color('#e2b64e',-.5).cyl(.12,.06,.09,6,0,.06,0).at(null);
  }
  return { groups: g, pivots: PIVOTS, height: 2.3, style: { attack: variant === 'ranged' ? 'stab' : 'swing', armBase: -.5 } };
}
export function siegeCart(team) { // wheeled ballista-cannon; groups: body + 2 wheel sets
  const body = new Geo(), wheels = new Geo(), tc = TEAM[team] || TEAM.neutral;
  body.color('#6d5236').box(1.2, .36, 1.9, 0, .42, 0).color('#8a6a45').box(1.0, .12, 1.7, 0, .78, 0).color(tc).box(1.26, .12, .3, 0, .5, .7).box(1.26, .12, .3, 0, .5, -.7);
  body.color('#59626e').at(M.chain(M.translate(0, 1.05, .1), M.rotX(Math.PI / 2 - .35))).cyl(.3, .22, 1.5, 10).color('#2a2f38').cyl(.17, .17, .05, 10, 0, 1.47, 0).at(null);
  body.color('#e2b64e').at(M.chain(M.translate(0, 1.05, .1), M.rotX(Math.PI / 2 - .35))).cyl(.33, .33, .14, 10, 0, .1, 0).cyl(.27, .27, .1, 10, 0, 1.2, 0).at(null);
  for (const [x, z] of [[-.68, .6], [.68, .6], [-.68, -.6], [.68, -.6]]) wheels.color('#4a3826').at(M.chain(M.translate(x, .42, z), M.rotZ(Math.PI / 2))).cyl(.42, .42, .14, 10, 0, -.07, 0).color('#c9a04a').cyl(.12, .12, .2, 6, 0, -.1, 0).at(null);
  return { groups: { body, wheels }, pivots: { body: [0, 0, 0], wheels: [0, 0, 0] }, height: 1.6, style: { cart: true } };
}

// ---- jungle monsters ---------------------------------------------------------
// Four-legged beasts share groups body/head/legs (legs: FL, FR, BL, BR) + optional wings.
function beast(o) {
  const g = { body: new Geo(), head: new Geo(), legFL: new Geo(), legFR: new Geo(), legBL: new Geo(), legBR: new Geo() };
  const L = o.len, W = o.wid, H = o.hgt, legH = o.leg;
  g.body.color(o.fur).sphere(W, H, L, 0, legH + H * .8, 0, 10, 7).color(o.back).sphere(W * .82, H * .7, L * .86, 0, legH + H * 1.15, -L * .05, 10, 5, 0, .55);
  g.body.color(o.fur2).at(M.chain(M.translate(0, legH + H, -L * .95), M.rotX(-2.2))).cyl(.1 * o.s, .03, .6 * o.s, 6).at(null); // tail
  if (o.spikes) for (let i = 0; i < 4; i++) g.body.color(o.spikes).cyl(.14 * o.s, 0, .4 * o.s, 5, 0, legH + H * 1.6, L * (.5 - i * .33));
  const hy = legH + H * 1.05, hz = L * .95;
  g.head.color(o.fur).sphere(W * .72, H * .78, W * .78, 0, hy, hz, 10, 6).color(o.fur2).sphere(W * .4, H * .36, W * .4, 0, hy - H * .25, hz + W * .55, 8, 5);
  for (const s of [-1, 1]) {
    g.head.color('#16131a').sphere(.07 * o.s, .09 * o.s, .05 * o.s, s * W * .36, hy + H * .12, hz + W * .62, 6, 4).color(hex(o.eye || '#ffd15a', .8)).sphere(.03 * o.s, .03 * o.s, .02 * o.s, s * W * .36, hy + H * .14, hz + W * .67, 5, 3);
    g.head.color(o.fur2).at(M.chain(M.translate(s * W * .5, hy + H * .6, hz - .05), M.rotZ(-s * .5))).cyl(.12 * o.s, 0, .34 * o.s, 5).at(null); // ears
    if (o.horn) g.head.color(o.horn).at(M.chain(M.translate(s * W * .4, hy + H * .55, hz + .1), M.rotZ(-s * .7), M.rotX(.4))).cyl(.09 * o.s, 0, .7 * o.s, 5).at(null);
  }
  const P = {};
  for (const [name, sx, sz] of [['legFL', -1, 1], ['legFR', 1, 1], ['legBL', -1, -1], ['legBR', 1, -1]]) {
    g[name].color(o.fur2).cyl(.13 * o.s, .16 * o.s, legH + .1, 6, sx * W * .62, 0, sz * L * .55).color('#2c2420').box(.3 * o.s, .1 * o.s, .34 * o.s, sx * W * .62, 0, sz * L * .55 + .04);
    P[name] = [sx * W * .62, legH + .1, sz * L * .55];
  }
  if (o.wings) for (const s of [-1, 1]) {
    const w = g[s < 0 ? 'wingL' : 'wingR'] = new Geo(); P[s < 0 ? 'wingL' : 'wingR'] = [s * W * .5, legH + H * 1.5, 0];
    w.color(o.wings); const bx = s * W * .5, by = legH + H * 1.5, sp = o.span;
    w.tri([bx, by, L * .5], [bx + s * sp, by + sp * .25, L * .2], [bx, by, -L * .5]).tri([bx + s * sp, by + sp * .25, L * .2], [bx + s * sp * .8, by + sp * .1, -L * .8], [bx, by, -L * .5]);
    w.color(o.wings2 || o.fur2).tri([bx, by + .02, L * .5], [bx + s * sp * 1.02, by + sp * .27, L * .22], [bx + s * sp * .5, by + sp * .16, L * .42]);
  }
  P.body = [0, 0, 0]; P.head = [0, hy, hz - W * .5];
  return { groups: g, pivots: P, height: legH + H * 2.1, style: { beast: true } };
}
function golem(o) { // upright bulky guardian reusing the humanoid rig
  const g = newGroups();
  body(g, { skin: o.rock, torso: o.rock, torso2: o.rock2, belt: o.glow, chest: o.rock2, arm: o.rock2, glove: o.rock, leg: o.rock2, boot: o.rock, shoulder: o.rock, bulk: 1.3 });
  g.head.color(o.rock).sphere(.4, .36, .38, 0, HEAD_Y - .12, 0, 8, 5);
  for (const s of [-1, 1]) g.head.color(hex(o.glow, 1)).sphere(.07, .05, .04, s * .15, HEAD_Y - .1, .35, 6, 3);
  g.body.color(hex(o.glow, .9)).at(M.translate(0, .9, .33)).crystal(.14, .34, 4).at(null);
  for (const s of [-1, 1]) (s < 0 ? g.armL : g.armR).color(o.rock).sphere(.24, .26, .24, s * SHOULDER_X * 1.3, .55, .02, 7, 5);
  if (o.antlers) for (const s of [-1, 1]) { g.head.color(o.antlers).at(M.chain(M.translate(s * .25, HEAD_Y + .15, 0), M.rotZ(-s * .6))).cyl(.06, .03, .6, 5).at(M.chain(M.translate(s * .5, HEAD_Y + .5, 0), M.rotZ(-s * 1.3))).cyl(.045, 0, .35, 5).at(M.chain(M.translate(s * .42, HEAD_Y + .42, 0), M.rotZ(s * .2))).cyl(.045, 0, .35, 5).at(null); }
  if (o.crown) g.head.color(hex(o.crown, .7)).at(M.translate(0, HEAD_Y + .3, 0)).crystal(.22, .6, 5).at(null);
  if (o.spines) for (let i = 0; i < 3; i++) g.body.color(hex(o.glow, .6)).at(M.chain(M.translate(0, 1.0 - i * .22, -.34), M.rotX(-1.9))).cyl(.1, 0, .36, 4).at(null);
  return { groups: g, pivots: PIVOTS, height: 2.2, style: { attack: 'swing', armBase: -.25, twoHanded: true } };
}
export const MONSTER_BUILDERS = {
  mossback: () => beast({ s: 1, len: .62, wid: .46, hgt: .36, leg: .26, fur: '#8a6442', fur2: '#6a4a30', back: '#5f8f3a', eye: '#ffd15a' }),
  glimwing: () => beast({ s: .8, len: .42, wid: .3, hgt: .28, leg: .2, fur: '#9a7350', fur2: '#70523a', back: '#c9a56a', wings: hex('#e8d49a', .25), wings2: '#b98c4e', span: .9, eye: '#9ff5ff' }),
  frost_golem: () => golem({ rock: '#b9d4ea', rock2: '#7fa3c8', glow: '#7fe3ff', antlers: '#e9f4ff' }),
  ember_golem: () => golem({ rock: '#8a4a36', rock2: '#5e2f25', glow: '#ff8a3c', spines: true }),
  abyss_drake: () => beast({ s: 1.5, len: 1.25, wid: .62, hgt: .5, leg: .4, fur: '#3f6f8f', fur2: '#2c4f6a', back: '#57a6c4', spikes: '#c8f1ff', horn: '#e8f4ff', wings: hex('#3f86a8', .1), wings2: '#2a5670', span: 1.9, eye: '#ffe07a' }),
  star_colossus: () => golem({ rock: '#6a5a8e', rock2: '#463a66', glow: '#ffd76a', crown: '#ffd76a' })
};
// world-space scale so small camps are ~half a hero and the bosses tower over one
export const MONSTER_SCALE = { mossback: 1.0, glimwing: .95, frost_golem: .92, ember_golem: .92, abyss_drake: 1.25, star_colossus: 1.75 };

// ---- structures --------------------------------------------------------------
export function tower(team, tier) {
  const base = new Geo(), gem = new Geo(), tc = TEAM[team], stone = '#b9b4a6', stone2 = '#8f8a7d', k = 1 + (tier - 1) * .08;
  base.color(stone2).cyl(1.75, 1.5, .45, 8, 0, 0, 0, { smooth: false, phase: TAU / 16 }).color(stone).cyl(1.25, 1.0, .9, 8, 0, .45, 0, { smooth: false, phase: TAU / 16 });
  base.color('#a8a294').cyl(.95, .8, 2.5 * k, 8, 0, 1.35, 0, { smooth: false, phase: TAU / 16 });
  base.color(tc).cyl(.99, .97, .22, 8, 0, 1.75, 0, { smooth: false, phase: TAU / 16, caps: false }).cyl(.86, .85, .22, 8, 0, 3.0 * k, 0, { smooth: false, phase: TAU / 16, caps: false });
  const top = 1.35 + 2.5 * k;
  base.color(stone).cyl(.82, 1.2, .35, 8, 0, top, 0, { smooth: false, phase: TAU / 16 }).color(stone2).cyl(1.2, 1.2, .2, 8, 0, top + .35, 0, { smooth: false, phase: TAU / 16 });
  for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + TAU / 16; base.color(i % 2 ? stone : '#cfc9ba').box(.42, .4, .3, Math.cos(a) * 1.05, top + .55, Math.sin(a) * 1.05); }
  for (let i = 0; i < 8; i++) { const a = i * TAU / 8; base.color(i % 2 ? '#77736a' : '#d0cabb').at(M.chain(M.translate(Math.cos(a) * .98, 1.55 * k, Math.sin(a) * .98), M.rotY(-a))).box(.16, 1.7 * k, .12).at(null); }
  base.color('#e2b64e').cyl(.5, .3, .25, 6, 0, top + .55, 0);
  gem.color(hex(tc, .85)).crystal(.42 + tier * .05, 1.3 + tier * .15, 6, 0, 0, 0, .4);
  const ruin = new Geo();
  ruin.color('#77736a').cyl(1.75, 1.5, .45, 8, 0, 0, 0, { smooth: false, phase: TAU / 16 }).color('#8b867a').cyl(1.2, .9, .7, 7, 0, .45, 0, { smooth: false }).color('#6c685f').box(.7, .45, .6, 1.2, 0, .9).box(.5, .35, .7, -1.3, 0, -.6).box(.6, .3, .5, .2, 0, -1.5);
  return { base, gem, ruin, gemY: top + 1.2 };
}
export function core(team) {
  const base = new Geo(), gem = new Geo(), tc = TEAM[team], gold = '#e2b64e';
  base.color('#8f8a7d').cyl(3.5, 3.3, .35, 24).color(gold).cyl(3.32, 3.2, .18, 24, 0, .35, 0).color('#b9b4a6').cyl(2.9, 2.7, .3, 24, 0, .5, 0).color(gold).cyl(1.75, 1.5, .4, 12, 0, .8, 0);
  base.color(hex(tc, .5)).ring(2.0, 2.3, 32, 0, .82, 0).color(hex('#ffe9a8', .5)).star(2.6, 8, .08, 0, .815, 0, 0, 3);
  for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + TAU / 8; base.color('#a8a294').cyl(.34, .26, 1.3, 6, Math.cos(a) * 2.75, .5, Math.sin(a) * 2.75, { smooth: false }).color(hex(tc, .8)).crystal(.24, .8, 5, Math.cos(a) * 2.75, 1.9, Math.sin(a) * 2.75, .4); }
  gem.color(hex(tc, .78)).crystal(1.35, 5.2, 7, 0, 0, 0, .36).color(hex('#ffffff', .95)).crystal(.55, 3.6, 5, 0, .8, 0, .4);
  for (let i = 0; i < 3; i++) { const a = i * TAU / 3 + .6; gem.color(hex(tc, .7)).at(M.chain(M.translate(Math.cos(a) * 1.1, .1, Math.sin(a) * 1.1), M.rotZ(Math.cos(a) * -.35), M.rotX(Math.sin(a) * .35))).crystal(.5, 2.2, 5, 0, 0, 0, .3).at(null); }
  const ruin = new Geo();
  ruin.color('#77736a').cyl(3.5, 3.3, .35, 24).color('#8b867a').cyl(2.9, 2.7, .3, 24, 0, .35, 0);
  for (let i = 0; i < 6; i++) { const a = i * 1.1; ruin.color(hex(tc, .15)).at(M.chain(M.translate(Math.cos(a) * 1.4, .6, Math.sin(a) * 1.4), M.rotZ(1.2 + i), M.rotX(i))).crystal(.4, 1.1, 5).at(null); }
  return { base, gem, ruin, gemY: 1.25 };
}

// ---- scenery (appended to static batches by the renderer) ----------------------
// Fourteen alternating radii trace seven scallops around a low, flat lip.
function canopyLobe(g,x,y,z,radius,height,phase,color) {
  const vertex = (i,upper) => {
    const angle = phase+i*TAU/14, dx=Math.cos(angle), dz=Math.sin(angle);
    const radial = (i%2 ? .84 : 1) * (upper ? .72 : 1);
    const lift = upper ? .65 : 0;
    const p=[x+dx*radius*radial,y+height*lift,z+dz*radius*radial];
    const ny=upper ? .75 : .15, local=Math.hypot(1,ny), dome=Math.hypot(radial,lift-.24);
    const lateral=.65/local+.35*radial/dome, vertical=.65*ny/local+.35*(lift-.24)/dome;
    const len=Math.hypot(lateral,vertical);
    return {p,n:[dx*lateral/len,vertical/len,dz*lateral/len]};
  };
  const down=[0,-1,0], up=[0,1,0], crown=[x,y+height,z], base=[x,y,z];
  for (let i=0;i<14;i++) {
    const a=vertex(i,false), b=vertex(i+1,false), c=vertex(i+1,true), d=vertex(i,true);
    g.color(shade(color,.76)).tri(base,a.p,b.p,down,down,down);
    g.color(color).tri(a.p,c.p,b.p,a.n,c.n,b.n).tri(a.p,d.p,c.p,a.n,d.n,c.n)
      .tri(d.p,crown,c.p,d.n,up,c.n);
  }
}
export function addTree(g,x,y,z,s,r) {
  const leaf=shade(hex('#416f3d'),.9+r()*.22), root=M.trs(x,y,z,r()*TAU,s);
  g.at(root).color('#314932').ring(0,.47,10,0,.022,0);
  const start=g.n;
  g.at(M.mul(root,M.rotZ(.085))).color('#79563b').cyl(.235,.14,1.54,6,0,0,0,{caps:false});
  for (let i=start;i<g.n;i+=VERTEX_STRIDE) if (g.buf[i+1]<y+.25*s) {
    for(let k=6;k<9;k++) g.buf[i+k]*=.72;
  }
  g.at(root);
  if (r()<.20) {
    for (let i=0;i<3;i++) g.color(shade(leaf,.84+i*.12)).cyl(1.04-i*.22,0,1.27-i*.12,11,-.1,1.04+i*.57,0);
  } else {
    canopyLobe(g,-.09,1.16,0,1.04,1.04,0,shade(leaf,.85));
    canopyLobe(g,.14,1.75,.09,.90,.92,.48,leaf);
    canopyLobe(g,-.13,2.25,-.07,.67,.74,.2,shade(leaf,1.16));
  }
  g.at(null);
}
export function addRock(g, x, y, z, s, r) {
  const c = shade(hex('#9a9a96'), .8 + r() * .35);
  g.at(M.chain(M.trs(x, y, z, r() * TAU, s), M.rotZ((r() - .5) * .5))).color(c).sphere(.6, .42, .5, 0, .3, 0, 6, 4).color(shade(c, 1.15)).sphere(.38, .3, .34, .3, .52, .12, 5, 3).color(shade(c, .85)).sphere(.3, .22, .3, -.42, .16, .2, 5, 3).at(null);
}
export function addMushroom(g, x, y, z, s, r) {
  g.at(M.trs(x,y,z,r()*TAU,s)).color('#deceaf').cyl(.07,.055,.24,5,0,0,0,{caps:false})
    .color('#ba4936').sphere(.235,.16,.235,0,.24,0,8,2,0,.5)
    .color('#ebcaae').tri([.07,.373,.075],[.11,.372,.014],[.045,.39,.046]).at(null);
}
export function addGrassTuft(g,x,y,z,s,r) {
  const n=5+Math.floor(r()*2), up=[0,1,0];
  for (let i=0;i<n;i++) {
    const angle=r()*TAU, ax=Math.cos(angle), az=Math.sin(angle), d=r()*.52*s;
    const bx=x+ax*d, bz=z+az*d, h=(.75+r()*.65)*s, w=.105*s;
    const point=(side,lift,bend)=>[bx+az*w*side+ax*bend*h,y+lift*h,bz-ax*w*side+az*bend*h];
    const a=point(-1,0,0), b=point(1,0,0), c=point(.57,.55,.07), e=point(-.57,.55,.07);
    const root=hex('#1d4620',2), mid=hex('#487537',2+Math.min(.55*h,1.2)), tip=hex('#6ca144',2+Math.min(h,1.2));
    g.tri(a,b,c,up,up,up,root,root,mid).tri(a,c,e,up,up,up,root,mid,mid)
      .tri(e,c,point(0,1,.30),up,up,up,mid,mid,tip);
  }
}
export function addLilyPad(g, x, y, z, s, r) {
  const a = r() * TAU;
  g.color(shade(hex('#4faa4a'), .85 + r() * .3)).ring(0, .5 * s, 12, x, y, z, a + .35, a + TAU - .35).color('#3b8a3c').ring(0, .16 * s, 8, x, y + .004, z);
  if (r() < .35) g.color('#ffe1ee').at(M.translate(x + .1 * s, y, z)).crystal(.13 * s, .2 * s, 6, 0, 0, 0, .5).color('#ffd34a').sphere(.04 * s, .04 * s, .04 * s, 0, .12 * s, 0, 5, 3).at(null);
}
export function addWall(g, pts, h, r, planted = true) { // stone block wall around a polygon with a planted top
  const side = hex('#7a756b'), cap = hex('#b4b2aa');
  let area = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
  const p = area > 0 ? pts.slice().reverse() : pts;
  let cx = 0, cz = 0; for (const q of p) { cx += q[0]; cz += q[1]; } cx /= p.length; cz /= p.length;
  const inward = (q, d) => { const dx = cx - q[0], dz = cz - q[1], l = Math.hypot(dx, dz) || 1; return [q[0] + dx / l * d, q[1] + dz / l * d]; };
  for (let i = 0; i < p.length; i++) { // courses of individually tinted blocks along every edge
    const a = p[i], b = p[(i + 1) % p.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(len / 1.5)), rows = 3;
    for (let row = 0; row < rows; row++) for (let j = 0; j < n; j++) {
      const o = row % 2 ? .5 : 0, t0 = Math.max(0, (j - o) / n), t1 = Math.min(1, (j + 1 - o) / n); if (t1 <= t0) continue;
      const y0 = h * row / rows, y1 = h * (row + 1) / rows - .03, x0 = a[0] + (b[0] - a[0]) * t0, z0 = a[1] + (b[1] - a[1]) * t0, x1 = a[0] + (b[0] - a[0]) * (t1 - .03 / n), z1 = a[1] + (b[1] - a[1]) * (t1 - .03 / n);
      const start=g.n;
      g.color(shade(side, .82 + r() * .3)).quad([x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0]);
      for (let v=start; v<g.n; v+=VERTEX_STRIDE) for (let ch=6; ch<9; ch++) g.buf[v+ch] *= .75+.25*g.buf[v+1]/h;
    }
    const ma = inward(a, .05), mb = inward(b, .05);
    g.color('#5d5c58').quad([ma[0], 0, ma[1]], [mb[0], 0, mb[1]], [mb[0], h - .01, mb[1]], [ma[0], h - .01, ma[1]]); // recessed mortar
  }
  // capstone rim + grassy top
  const inset = p.map(q => inward(q, planted ? .7 : .3)), up = [0, 1, 0];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], ia = inset[i], ib = inset[(i + 1) % p.length];
    g.color(shade(cap, .92 + r() * .14)).tri([a[0], h, a[1]], [ib[0], h, ib[1]], [b[0], h, b[1]], up, up, up).tri([a[0], h, a[1]], [ia[0], h, ia[1]], [ib[0], h, ib[1]], up, up, up);
    const top=(x,z)=>planted ? shade(hex('#3a6c34'),1+.09*Math.sin(x*.54+z*.36)) : shade(cap,.90);
    g.tri([cx, h - .02, cz], [ia[0], h - .02, ia[1]], [ib[0], h - .02, ib[1]], up, up, up, top(cx,cz),top(...ia),top(...ib));
  }
}
// Spawn platform: low round grey stone dais with gold ring, blue ring and star inlay.
export function addSpawnDais(g, decal, x, z, R, h, team) {
  const tc = TEAM[team];
  g.color('#9d9a92').cyl(R + .5, R, h, 40, x, 0, z).color('#c2beb3').ring(0, R, 40, x, h + .001, z);
  for (let i = 0; i < 16; i++) { const a = i * TAU / 16; g.color(i % 2 ? '#b3afa4' : '#cdc9bd').ring(R * .58, R * .8, 3, x, h + .003, z, a, a + TAU / 16); }
  const y = h + .012;
  decal.color(hex('#e9c15a', 1)).ring(R * .86, R * .93, 48, x, y, z).ring(R * .26, R * .3, 32, x, y, z);
  decal.color(hex(tc, .95)).ring(R * .5, R * .56, 48, x, y, z).color(hex(tc, .35)).ring(R * .3, R * .5, 40, x, y - .003, z);
  decal.color(hex('#f4d88a', 1)).star(R * .84, 8, .09, x, y + .002, z, 0, 3).star(R * .48, 5, .08, x, y + .003, z);
  for (let i = 0; i < 24; i++) { const a = i * TAU / 24; decal.line(x + Math.cos(a) * R * .93, z + Math.sin(a) * R * .93, x + Math.cos(a) * R * .99, z + Math.sin(a) * R * .99, .07, y); }
}
// Monster camp marking: red pentagram outline, ring and tick dots on dark earth.
export function addCampMark(decal, x, z, R) {
  const red = hex('#955836', .45), y = .03;
  decal.color(red).ring(R * .96, R * 1.02, 40, x, y, z).star(R * .93, 5, .1, x, y, z);
  for (let i = 0; i < 20; i++) { const a = i * TAU / 20; decal.ring(0, .09, 6, x + Math.cos(a) * R * 1.14, y, z + Math.sin(a) * R * 1.14); }
}
export { TEAM };
export const seeded = rng;
