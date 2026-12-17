// Procedural stylized 3D models for the Starfall 3D renderer. Everything here is original
// geometry assembled from primitives; no external meshes or textures.
// A hero model is { rig: 'humanoid16', groups, pivots, parents, joints, height, headHeight,
//   legHeight, shoulderWidth, defScale, sizeMult, worldScale, worldHeight, spec, team,
//   teamColor, teamBaked, style }.
// Model space: +Y up, +Z forward, feet at y = 0.
import { Geo, mesh, M, Q, TAU, VERTEX_STRIDE, MAT, clamp, lerp, hex, shade, rng } from './glkit.js';
import { attachment, markCloth, clothWeights, clothRig, solveCloth, CAPES } from './cloth3d.js';
const DEG = Math.PI / 180;

// Shared reference arm poses so weaponL mounts (Fan Kuai shield, Wang Zhaojun pipa) lock cleanly to forearms.
export const TANK_STANCE_ARM_L = {
  armL: [-18 * DEG, -4 * DEG, -21 * DEG],
  foreL: [-68 * DEG, 36 * DEG, 0],
};
export const MAGE_CRADLE_POSE = {
  armL: [-19 * DEG, -11 * DEG, -24 * DEG],
  foreL: [-126 * DEG, 34 * DEG, 0],
  armR: [-35 * DEG, -21 * DEG, 16 * DEG],
  foreR: [-46 * DEG, -43 * DEG, 0],
};

// Reference palettes aligned with original index.html@1177353 (de: panyue) & @1194048 (ie: xingli).
export const TANK_PALETTE = {
  ironDark: '#343b46', ironLight: '#7c8898', bronze: '#d9a441', bronzeDark: '#94682a', amber: '#ffc35a',
  lacquer: '#1b181d', lacquerHi: '#3a3440', red: '#a8302a', redDark: '#6e1f1c',
  cloth: '#7a4e30', clothDark: '#543422', clothLight: '#9a6a42',
  skirt: '#8c3b2a', skirtDark: '#5c2219', steel: '#c9d2da', steelDark: '#7c8894',
  skin: '#d9a67c', hair: '#221c1c', hairHi: '#3d3230', leather: '#4c3628', leatherDark: '#2c1f18',
};
export const MAGE_PALETTE = {
  cloak: '#aa2448', cloakDark: '#701737', cloakLight: '#c8426a',
  fur: '#faf7f0', furShade: '#c9cfdd', robe: '#f3ede0', robeShade: '#cbc3b6',
  hem: '#d79aa0', trim: '#2f5d7c', trimDark: '#1f4058',
  skin: '#f6d5c2', hair: '#1c1a22', hairHi: '#3a3448',
  gold: '#f0c060', goldDark: '#b48632', lip: '#c8384a',
  wood: '#e2c08a', woodShade: '#c79a62', woodDark: '#b87a3a', woodDeep: '#7c4a26', string: '#ffe9b8',
};
// Reference palettes aligned with original index.html@1209216 (me: yeque / Jing Ke) & @1161183 (jt: fengling / Li Guang).
export const ASSASSIN_PALETTE = {
  suit: '#242030', suitHi: '#4a3f66', suitDark: '#18141f',
  sash: '#4a3a78', sashDark: '#2c2248',
  scarf: '#ece8de', scarfShade: '#c9c2b4', ink: '#1a1626',
  leather: '#3e2e26', leatherLight: '#6a5040',
  bronze: '#a8843c', bronzeDark: '#6e5424',
  steel: '#9fc2c8', steelDark: '#5e7a82', edge: '#d8f4f2', plain: '#b8bcc4',
  skin: '#e2b690', hair: '#18161c', hairHi: '#3a3644',
  tube: '#5a2a1e', tubeDark: '#34160f', silk: '#e8dfc6', silkShade: '#bfb394',
};
export const MARKSMAN_PALETTE = {
  robe: '#2f6f78', robeDark: '#1d4a52',
  pants: '#2b3940', pantsDark: '#1a252b',
  wrap: '#b9ae92', wrapDark: '#857b62',
  leather: '#8a6238', leatherDark: '#5a3e22', leatherLight: '#a97d4c',
  iron: '#59616b', ironLight: '#8f98a3',
  brass: '#c99a45', brassDark: '#8a6626',
  skin: '#d9a47e', hair: '#2a2a2e', hairHi: '#6a6a70',
  cap: '#1c1b20', capHi: '#3a3842',
  pheasant: '#a07242', pheasantTip: '#2a1c12',
  lining: '#e9e2cf', liningShade: '#bfb69e',
  lacquer: '#3a2a22', lacquerDark: '#1d1512',
  bone: '#e8dcc0', silk: '#b0342a',
  shaft: '#c8a870', head: '#6a7078',
  feather: '#f4f1e8', featherShade: '#c9c3b6', jade: '#e6efe0',
};
// Reference palette aligned with original index.html@1143717 (ne: chijin / Cheng Yaojin).
export const FIGHTER_PALETTE = {
  red: '#cc3a26', redDark: '#8a2018', redLight: '#e9613a',
  ironLight: '#7c767a', ironDark: '#2c2729',
  brass: '#e2a13a', brassDark: '#9a6722', brassHi: '#ffd67a',
  steel: '#c8ccd4', steelDark: '#676b76',
  beard: '#7a2e1c', beardHi: '#a94a28',
  skin: '#d99e72',
  robe: '#9a6a3c', robeDark: '#6c4628',
  leather: '#3b2a25', leatherDark: '#221816',
  shaft: '#5a2c22', shaftHi: '#7a3b2a',
  edge: '#ffb057', edgeHi: '#ffe4a0',
};
// Shared rig geometry specs for Jing Ke Dukang map scroll (orig io=5, Sp=1.05 @1209588), Li Guang recurve bow (orig Ra @1161697), and Cheng Yaojin Xuanhua axe & flexible plume (orig Co @1144017, SU @1144109).
export const ASSASSIN_SCROLL_SPEC = { rows: 5, span: 1.05 };
export const MARKSMAN_BOW_SPEC = { tip: 0.86, string: 0.20, limbPivotZ: 0.12 };
export const FIGHTER_AXE_SPEC = {
  buttY: -0.52, headY: 1.00, tipY: 1.34, length: 1.86,
  gripLY: -0.24, tasselY: 0.78,
  plumePivot: [0, 2.09, -0.015],
};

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
    // Aligned with original Fan Kuai skeleton DU (index.html@1177707): broad 0.47 half-shoulder, 0.19 hipX, worldH ~3.80
    id: 'tank', shoulderX: 0.47, hipX: 0.19, hipY: 0.76, kneeY: 0.42, waistY: 0.85,
    chestY: 1.20, shoulderY: 1.43, elbowY: 1.06, handY: 0.72, neckY: 1.50, headBaseY: 1.56,
    headH: 0.525, headRx: 0.24, headRz: 0.25, jawTaper: 1.12, torsoBulk: 1.28, limbBulk: 1.22,
    defScale: 1.33, sizeMult: 1.07, capeY: 0.88, capeZ: -0.27, capeLen: 0.64, capeW: 0.42,
  },
  fighter: {
    // Aligned with original Cheng Yaojin skeleton kU (index.html@1144017): sturdy 0.34 half-shoulder, 0.15 hipX, jawTaper 1.10, worldH ~3.44 (2nd tallest after Fan Kuai)
    id: 'fighter', shoulderX: 0.34, hipX: 0.15, hipY: 0.78, kneeY: 0.43, waistY: 0.86,
    chestY: 1.17, shoulderY: 1.38, elbowY: 1.04, handY: 0.73, neckY: 1.44, headBaseY: 1.50,
    headH: 0.51, headRx: 0.215, headRz: 0.225, jawTaper: 1.10, torsoBulk: 1.10, limbBulk: 1.06,
    defScale: 1.34, sizeMult: 0.97, capeY: 1.38, capeZ: -0.20, capeLen: 0.96, capeW: 0.76,
  },
  mage: {
    // Aligned with original Wang Zhaojun slender skeleton OU (index.html@1194390): 0.265 half-shoulder, 0.105 hipX, worldH ~3.27
    id: 'mage', shoulderX: 0.265, hipX: 0.105, hipY: 0.76, kneeY: 0.42, waistY: 0.88,
    chestY: 1.18, shoulderY: 1.36, elbowY: 1.05, handY: 0.76, neckY: 1.42, headBaseY: 1.48,
    headH: 0.485, headRx: 0.192, headRz: 0.202, jawTaper: 0.84, torsoBulk: 0.80, limbBulk: 0.78,
    defScale: 1.26, sizeMult: 1.0, capeY: 1.32, capeZ: -0.15, capeLen: 1.04, capeW: 0.84,
  },
  marksman: {
    // Aligned with original Li Guang "ape-arm" skeleton RU (index.html@1161697): 0.31 half-shoulder, 0.125 hipX, elbowY 1.05/wristY 0.76/handY 0.67 (+0.08 arm reach), worldH ~3.26
    id: 'marksman', shoulderX: 0.31, hipX: 0.125, hipY: 0.79, kneeY: 0.44, waistY: 0.87,
    chestY: 1.17, shoulderY: 1.37, elbowY: 1.05, wristY: 0.76, handY: 0.67, neckY: 1.43, headBaseY: 1.49,
    headH: 0.495, headRx: 0.20, headRz: 0.21, jawTaper: 1.04, torsoBulk: 0.94, limbBulk: 0.92,
    defScale: 1.245, sizeMult: 1.0, capeY: 1.36, capeZ: -0.19, capeLen: 0.66, capeW: 0.56,
  },
  assassin: {
    // Aligned with original Jing Ke lean skeleton GU (index.html@1209588): 0.275 half-shoulder, 0.11 hipX, head scale 0.94, jawTaper 0.98, worldH ~3.18
    id: 'assassin', shoulderX: 0.275, hipX: 0.11, hipY: 0.77, kneeY: 0.42, waistY: 0.85,
    chestY: 1.15, shoulderY: 1.35, elbowY: 1.04, wristY: 0.79, handY: 0.72, neckY: 1.41, headBaseY: 1.46,
    headH: 0.48, headRx: 0.192, headRz: 0.20, jawTaper: 0.98, torsoBulk: 0.86, limbBulk: 0.82,
    defScale: 1.242, sizeMult: 1.0, capeY: 1.41, capeZ: -0.17, capeLen: 1.14, capeW: 0.36,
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
  const noseScale = o.noseScale ?? 1.0;
  const noseY0 = y0 + h * 0.57, noseY1 = y0 + h * 0.37;
  geo.style({ mat: MAT.skin, team: 0, line: 0.35, ao: 1.0 }).color(skin);
  tube(geo, [
    [0, noseY0, rz * 0.93],
    [0, (noseY0 + noseY1) * 0.5, rz * (0.93 + 0.11 * noseScale)],
    [0, noseY1, rz * (0.93 + 0.16 * noseScale)],
  ], [rx * 0.08 * noseScale, rx * 0.11 * noseScale, rx * 0.125 * noseScale], { seg: 6, caps: true });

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

/** 3-segment articulated cape across cape0 -> cape1 -> cape2. */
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

// Shoulder tops stay legible from the lane camera even when the cape hides
// the belt. Keep the gilt edge separate from the dyed fabric.
function shoulderMantle(arm, x, y, radius, height, trim, seg) {
  const opts={x,y,seg,smooth:false,caps:false};
  arm.at(null).resetStyle().mat(MAT.metal).color(trim);
  lathe(arm,[[radius*.94,-.022],[radius,0],[radius*.96,.014]],opts);
  arm.mat(MAT.cloth).team(.96).color('#f6f0df');
  lathe(arm,[[radius*.96,.014],[radius*.72,height*.76],[radius*.29,height]],opts);
  arm.team(0).mat(MAT.metal).color(trim);
  lathe(arm,[[radius*.31,height-.004],[radius*.22,height+.018]],{...opts,caps:true});
}

// Three curled fingers follow the grip axis, with a thumb across the palm.
// Build in weapon space so wrist rotation keeps the fingers on the grip.
function gripFingers(geo, x, y, side, skin, size, vertical=false) {
  geo.at(M.chain(M.translate(x,y,.04),M.rotX(vertical ? -Math.PI/2 : 0),M.scale(size)))
    .resetStyle().mat(MAT.skin).outline(.4).color(skin);
  for(const z of [-.036,0,.036])
    tube(geo,[[side*.035,-.008,z],[side*.027,-.046,z],[-side*.018,-.052,z],[-side*.036,-.021,z]],
      [.023,.021,.019,.016],{seg:5,caps:false});
  tube(geo,[[-side*.032,.016,.038],[-side*.052,-.018,.026],[-side*.04,-.04,.004]],
    [.024,.023,.016],{seg:5});
  geo.at(null);
}

function finalizeHero(id, g, s, style, team, extras = null) {
  const height = s.headBaseY + s.headH;
  const { worldHeight, worldScale } = computeHeroWorldScale({ id, height, defScale: s.defScale, sizeMult: s.sizeMult }, id);
  const teamBaked = Boolean(team && TEAM_MAIN[team]);
  if (teamBaked) {
    applyTeamChannel(g, team);
    if (extras) applyTeamChannel(extras, team);
  }
  const out = {
    cloth: clothWeights(g, VERTEX_STRIDE, CAPES[id]),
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
  if (extras) out.extras = extras;
  return out;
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
    // The giant’s solid carved fist covers the wrist.
    arm.color(trim).cyl(.12 * k, .12 * k, .075, 8, s * SHOULDER_X * k, .65, 0);
    if (o.shoulder) arm.color(o.shoulder).sphere(.21 * k, .17, .21 * k, s * SHOULDER_X * k, 1.17, 0,
      o.compactShoulder ? 6 : 8, o.compactShoulder ? 4 : 5);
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
/** Build Cheng Yaojin (fighter, orig chijin SU @1144109): Xuan-Tie dark iron cuirass + dual 3D brass round chest mirrors + crimson cape & multi-plate war-skirt + round iron helmet with cheek/neck guards & flexible multi-segment red plume + wide toothy grin & 9-tuft reddish-brown beard/mustache + 1.86m Bagua Xuanhua double-bladed axe with blazing orange edge & flexible red tassel. */
function fighter(team) {
  const s = HERO_SPECS.fighter, g = newHeroGroups(), P = FIGHTER_PALETTE, A = FIGHTER_AXE_SPEC;

  // ---- 1. Sturdy Torso & Ochre-Brown Under-Robe + Xuan-Tie Dark Iron Cuirass (NO golden saint torso!) ----
  g.hips.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.94 }).color(P.robeDark);
  lathe(g.hips, [
    [0.145, 0.132, s.hipY - 0.04],
    [0.242, 0.202, s.hipY + 0.05],
    [0.268, 0.228, s.waistY + 0.06],
  ], { seg: 12, caps: true, c0: P.robeDark, c1: P.robe });

  // Ochre-brown inner robe torso core (y = 0.86..1.44)
  g.torso.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.94 }).color(P.robe);
  lathe(g.torso, [
    [0.264, 0.226, 0.86],
    [0.270, 0.240, 1.02],
    [0.278, 0.226, 1.14],
    [0.292, 0.204, 1.26],
    [0.298, 0.194, 1.35],
    [0.205, 0.155, 1.40],
    [0.115, 0.108, 1.45],
  ], { seg: 12, caps: true, c0: P.robeDark, c1: P.robe });

  // Xuan-Tie heavy dark-iron cuirass (#2c2729 -> #7c767a, MAT.metal) over chest & upper abdomen
  g.torso.style({ mat: MAT.metal, team: 0, line: 1, ao: 0.96 }).color(P.ironDark);
  lathe(g.torso, [
    [0.280, 0.252, 1.02],
    [0.294, 0.260, 1.07],
    [0.298, 0.248, 1.16],
    [0.310, 0.226, 1.27],
    [0.312, 0.214, 1.35],
    [0.225, 0.172, 1.395],
  ], { seg: 12, caps: false, c0: P.ironDark, c1: P.ironLight });
  // Layered Xuan-Tie lamellar rib plates (scallopArmor) for crisp dark-iron depth
  scallopArmor(g.torso, {
    yTop: 1.16, yBot: 1.03, topRx: 0.304, topRz: 0.252, botRx: 0.296, botRz: 0.262,
    n: 10, groove: 0.008, lip: 0.009, scallop: 0.008, cTop: P.ironLight, cBot: P.ironDark,
  });

  // Dual 3D sculpted protruding brass round chest mirrors (胸前两面立体黄铜圆护, orig SU @1144109)
  for (const side of [-1, 1]) {
    const mirrorM = M.chain(M.translate(side * 0.128, 1.248, 0.226), M.rotY(side * 16 * DEG), M.rotX(-6 * DEG));
    g.torso.at(M.chain(mirrorM, M.rotX(90 * DEG)));
    // Raised convex brass dome (protruding +0.044 forward in mirror local +Y)
    g.torso.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass);
    lathe(g.torso, [
      [0.104, 0.000],
      [0.098, 0.018],
      [0.074, 0.033],
      [0.036, 0.042],
      [0.008, 0.046],
    ], { seg: 12, caps: true, c0: P.brassDark, c1: P.brass });
    // Sculpted raised brass bezel ring around each mirror rim
    g.torso.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brassHi);
    lathe(g.torso, [
      [0.092, 0.006],
      [0.108, 0.014],
      [0.110, 0.024],
      [0.096, 0.028],
    ], { seg: 12, caps: false, c0: P.brass, c1: P.brassHi });
    // Central domed stud
    g.torso.at(mirrorM).style({ mat: MAT.metal, team: 0, line: 0, ao: 1.0 }).color(P.brassHi)
      .sphere(0.026, 0.026, 0.018, 0, 0, 0.044, 6, 4);
    g.torso.at(null);
  }

  // Heavy dark leather waist belt + beveled brass beast-face waist plaque (orig SU @1144109)
  g.hips.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.96 }).color(P.leather);
  lathe(g.hips, [
    [0.278, 0.244, 0.895],
    [0.292, 0.258, 0.920],
    [0.292, 0.258, 1.005],
    [0.276, 0.244, 1.022],
  ], { seg: 12, caps: true, c0: P.leatherDark, c1: P.leather });
  const buckleM = M.chain(M.translate(0, 1.04, 0.262), M.rotX(6 * DEG));
  g.torso.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass);
  extrude(g.torso, [
    [-0.098, 0.072], [0, 0.096], [0.098, 0.072], [0.112, 0],
    [0.068, -0.082], [0, -0.105], [-0.068, -0.082], [-0.112, 0],
  ], 0.038, { bevel: 0.014, m: buckleM });
  g.torso.at(buckleM).style({ mat: MAT.metal, team: 0, line: 0, ao: 1.0 }).color(P.brassDark)
    .box(0.064, 0.022, 0.018, -0.044, 0.028, 0.022)
    .box(0.064, 0.022, 0.018, 0.044, 0.028, 0.022)
    .sphere(0.024, 0.038, 0.018, 0, -0.008, 0.024, 6, 4)
    .sphere(0.016, 0.022, 0.012, -0.044, -0.054, 0.020, 5, 3)
    .sphere(0.016, 0.022, 0.012, 0.044, -0.054, 0.020, 5, 3).at(null);

  // ---- 2. Multi-Plate War Skirt (多片战裙: layered Xuan-Tie side tassets + swallowtail crimson front/back panels with team:1 trim + right-hip crimson sash) ----
  // Left & right multi-lamellar Xuan-Tie iron hip tassets (2 overlapping tiers + brass bottom piping)
  for (const side of [-1, 1]) {
    const aMid = side > 0 ? 0 : Math.PI;
    g.hips.style({ mat: MAT.metal, team: 0, line: 1, ao: 0.94 });
    scallopArmor(g.hips, {
      yTop: 0.92, yBot: 0.77, topRx: 0.278, topRz: 0.232, botRx: 0.305, botRz: 0.252,
      n: 4, a0: aMid - 64 * DEG, a1: aMid + 64 * DEG, groove: 0.009, lip: 0.010, scallop: 0.014,
      cTop: P.ironLight, cBot: P.ironDark, doubleSided: true,
    });
    scallopArmor(g.hips, {
      yTop: 0.79, yBot: 0.64, topRx: 0.296, topRz: 0.246, botRx: 0.326, botRz: 0.268,
      n: 4, a0: aMid - 62 * DEG, a1: aMid + 62 * DEG, groove: 0.009, lip: 0.010, scallop: 0.015,
      cTop: P.ironLight, cBot: P.ironDark, doubleSided: true,
    });
    // Brass lower edge trim along each side tasset
    g.hips.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass);
    const rimPts = [];
    for (let k = -3; k <= 3; k++) {
      const a = aMid + (k / 3) * 60 * DEG;
      rimPts.push([Math.cos(a) * 0.328, 0.642, Math.sin(a) * 0.270]);
    }
    tube(g.hips, rimPts, 0.013, { seg: 5, caps: true, c0: P.brassDark, c1: P.brass });
  }
  // Front & back swallowtail crimson war-skirt panels (tab & tail) with localized team:1 trim backing
  const tabStart = g.hips.count;
  const frontTabPts = [[0, 0.90, 0.215], [0, 0.70, 0.245], [0, 0.50, 0.252], [0, 0.34, 0.250]];
  g.hips.style({ mat: MAT.cloth, team: 1.0, line: 1, ao: 1.0 }).color('#ffffff');
  ribbonStrip(g.hips, frontTabPts.map(p => [p[0], p[1], p[2] - 0.008]), [0.168, 0.160, 0.150, 0.140], { thick: 0.013, bowZ: 0.032, swallow: 0.12 });
  g.hips.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.98 });
  ribbonStrip(g.hips, frontTabPts, [0.142, 0.134, 0.124, 0.115], { thick: 0.013, bowZ: 0.035, swallow: 0.095, c0: P.red, c1: P.redDark });
  markCloth(g.hips, tabStart, attachment('hips', frontTabPts, 8,.86,10,50,.8));
  const tailStart = g.hips.count;
  const backTailPts = [[0, 0.90, -0.205], [0, 0.68, -0.242], [0, 0.46, -0.255], [0, 0.30, -0.255]];
  g.hips.style({ mat: MAT.cloth, team: 1.0, line: 1, ao: 1.0 }).color('#ffffff');
  ribbonStrip(g.hips, backTailPts.map(p => [p[0], p[1], p[2] + 0.008]), [0.194, 0.184, 0.172, 0.162], { thick: 0.014, bowZ: -0.032, swallow: 0.13 });
  g.hips.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 });
  ribbonStrip(g.hips, backTailPts, [0.168, 0.158, 0.146, 0.138], { thick: 0.014, bowZ: -0.035, swallow: 0.105, c0: P.red, c1: P.redDark });
  markCloth(g.hips, tailStart, attachment('hips', backTailPts, 6,.88,10,60,1));
  // Right-hip crimson sash knot & pointed trailing ribbon (orig SU sash)
  g.hips.style({ mat: MAT.cloth, team: 0, line: 1, ao: 1.0 }).color(P.redLight)
    .sphere(0.056, 0.048, 0.050, 0.245, 0.955, 0.115, 7, 5);
  g.hips.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.98 });
  const sashStart = g.hips.count;
  const sashPoints = [[0.24, 0.94, 0.11], [0.295, 0.74, 0.12], [0.31, 0.54, 0.10], [0.30, 0.36, 0.09]];
  ribbonStrip(g.hips, sashPoints, [0.052, 0.064, 0.072, 0.030], { thick: 0.012, bowZ: 0.016, c0: P.red, c1: P.redDark });
  markCloth(g.hips, sashStart, attachment('hips', sashPoints, 6,.88,10,60,1));
  // ---- 3. Arms, Layered Xuan-Tie Iron Pauldrons, Crimson Sleeves with team:1 Band & Iron Vambraces ----
  for (const side of [-1, 1]) {
    const arm = side < 0 ? g.armL : g.armR;
    const fore = side < 0 ? g.foreL : g.foreR;
    const ax = side * s.shoulderX;
    const aMid = side > 0 ? 0 : Math.PI;
    // Crimson cloth upper sleeve
    arm.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.95 }).color(P.red);
    lathe(arm, [
      [0.096, s.elbowY - 0.02],
      [0.108, (s.elbowY + s.shoulderY) * 0.5],
      [0.116, s.shoulderY + 0.04],
    ], { seg: 8, x: ax, caps: true, c0: P.redDark, c1: P.red });
    // Localized team:1 upper-arm war band
    arm.style({ mat: MAT.cloth, team: 1.0, line: 1, ao: 1.0 }).color('#ffffff');
    lathe(arm, [
      [0.106, s.elbowY + 0.07],
      [0.115, s.elbowY + 0.09],
      [0.115, s.elbowY + 0.13],
      [0.108, s.elbowY + 0.145],
    ], { seg: 8, x: ax, caps: false });
    // Dual-tier layered Xuan-Tie iron pauldrons + thin brass lower rim (NOT bright gold!)
    arm.style({ mat: MAT.metal, team: 0, line: 1, ao: 0.98 });
    scallopArmor(arm, {
      yTop: s.shoulderY + 0.11, yBot: s.shoulderY - 0.02, topRx: 0.135, topRz: 0.155, botRx: 0.195, botRz: 0.195,
      n: 4, a0: aMid - 108 * DEG, a1: aMid + 108 * DEG, cx: ax - side * 0.015, groove: 0.008, lip: 0.012, scallop: 0.010,
      cTop: P.ironLight, cBot: P.ironDark, doubleSided: true,
    });
    scallopArmor(arm, {
      yTop: s.shoulderY + 0.01, yBot: s.shoulderY - 0.12, topRx: 0.155, topRz: 0.165, botRx: 0.188, botRz: 0.182,
      n: 4, a0: aMid - 96 * DEG, a1: aMid + 96 * DEG, cx: ax, groove: 0.008, lip: 0.011, scallop: 0.012,
      cTop: P.ironLight, cBot: P.ironDark, doubleSided: true,
    });
    // Thin brass pauldron rim accent
    arm.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass);
    const pRim = [];
    for (let k = -3; k <= 3; k++) {
      const a = aMid + (k / 3) * 90 * DEG;
      pRim.push([ax + Math.cos(a) * 0.190, s.shoulderY - 0.118, Math.sin(a) * 0.184]);
    }
    tube(arm, pRim, 0.012, { seg: 4, caps: true, c0: P.brassDark, c1: P.brass });

    // Forearm crimson elbow + Xuan-Tie iron bracer + brass wrist/upper cuffs + sturdy skin fist
    fore.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.95 }).color(P.redDark)
      .sphere(0.098, 0.095, 0.098, ax, s.elbowY, 0, 8, 5);
    lathe(fore, [[0.094, s.handY + 0.17], [0.098, s.elbowY]], { seg: 8, x: ax, caps: false, c0: P.redDark, c1: P.red });
    fore.style({ mat: MAT.metal, team: 0, line: 1, ao: 0.98 }).color(P.ironDark);
    lathe(fore, [
      [0.084, s.handY + 0.01],
      [0.100, s.handY + 0.05],
      [0.108, s.handY + 0.20],
      [0.092, s.handY + 0.22],
    ], { seg: 8, x: ax, caps: true, c0: P.ironDark, c1: P.ironLight });
    fore.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass);
    for (const cy of [s.handY + 0.04, s.handY + 0.185]) {
      lathe(fore, [[0.104, cy], [0.114, cy + 0.014], [0.106, cy + 0.028]], { seg: 8, x: ax, caps: false, c0: P.brassDark, c1: P.brass });
    }
    fore.style({ mat: MAT.skin, team: 0, line: 1, ao: 0.96 }).color(P.skin)
      .sphere(0.076, 0.080, 0.078, ax, s.handY - 0.015, 0.025, 8, 5);
  }

  // ---- 4. Sturdy Legs, Ochre Trousers, Leather War Boots (minY=0.0000), Xuan-Tie Greaves & Brass Knee Guards ----
  for (const side of [-1, 1]) {
    const thigh = side < 0 ? g.thighL : g.thighR;
    const shin = side < 0 ? g.shinL : g.shinR;
    const lx = side * s.hipX;
    thigh.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.92 }).color(P.robeDark);
    lathe(thigh, [
      [0.116, s.kneeY - 0.02],
      [0.138, (s.kneeY + s.hipY) * 0.5],
      [0.152, s.hipY + 0.04],
    ], { seg: 8, x: lx, caps: true, c0: P.robeDark, c1: P.robe });
    // Leather boot shaft & grounded sole (y=0.0000)
    shin.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.92 }).color(P.leatherDark);
    lathe(shin, [
      [0.096, 0.08],
      [0.108, 0.24],
      [0.130, s.kneeY + 0.01],
    ], { seg: 8, x: lx, caps: false, c0: P.leatherDark, c1: P.leather });
    shin.at(M.pivot([lx,0,0],M.rotY((side*17)*DEG)));
    bevel(shin, 0.21, 0.105, 0.30, 0.025, lx, 0, 0.055);
    shin.at(null);
    // Xuan-Tie curved front shin greave + brass knee dome & rim
    shin.style({ mat: MAT.metal, team: 0, line: 1, ao: 0.98 }).color(P.ironDark);
    lathe(shin, [
      [0.112, 0.16],
      [0.128, 0.30],
      [0.142, s.kneeY + 0.02],
    ], { seg: 8, x: lx, a0: 32 * DEG, a1: 148 * DEG, caps: false, c0: P.ironDark, c1: P.ironLight });
    shin.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass);
    lathe(shin, [
      [0.132, s.kneeY - 0.01],
      [0.144, s.kneeY + 0.008],
      [0.132, s.kneeY + 0.026],
    ], { seg: 8, x: lx, caps: false, c0: P.brassDark, c1: P.brass });
    shin.sphere(0.044, 0.048, 0.030, lx, s.kneeY + 0.02, 0.136, 6, 4);
  }

  // ---- 5. Crimson Mantle Collar + 3-Segment Flowing Crimson Cape (with team:1 lower hem band) ----
  g.torso.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 }).color(P.redDark);
  lathe(g.torso, [
    [0.305, 0.218, 1.335],
    [0.272, 0.202, 1.375],
    [0.192, 0.162, 1.425],
    [0.142, 0.136, 1.468],
  ], { seg: 12, caps: false, c0: P.redDark, c1: P.red });
  // Crimson folded neck collar + front tie knot & twin front chest cords
  const colPts = [];
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * TAU;
    colPts.push([Math.cos(a) * 0.148, 1.462 + Math.sin(a) * 0.022, Math.sin(a) * 0.140 + 0.010]);
  }
  g.torso.style({ mat: MAT.cloth, team: 0, line: 1, ao: 1.0 }).color(P.redLight);
  tube(g.torso, colPts, 0.042, { seg: 6, caps: false, c0: P.redLight, c1: P.red });
  g.torso.sphere(0.046, 0.038, 0.034, 0, 1.42, 0.165, 6, 4);
  for (const side of [-1, 1]) {
    tube(g.torso, [
      [side * 0.02, 1.415, 0.172],
      [side * 0.072, 1.335, 0.198],
      [side * 0.082, 1.265, 0.205],
    ], [0.024, 0.026, 0.010], { seg: 4, caps: true, c0: P.redLight, c1: P.red });
  }
  // 3-segment sculpted billowing crimson cape across cape0 / cape1 / cape2
  const capeSegs = [
    { geo: g.cape0, pts: [[0, 1.39, -0.18], [0, 1.16, -0.29], [0, 1.04, -0.33]], w: [0.26, 0.31, 0.33], hem: false },
    { geo: g.cape1, pts: [[0, 1.04, -0.33], [0, 0.86, -0.37], [0, 0.72, -0.39]], w: [0.33, 0.36, 0.37], hem: false },
    { geo: g.cape2, pts: [[0, 0.72, -0.39], [0, 0.54, -0.40], [0, 0.42, -0.40]], w: [0.37, 0.38, 0.39], hem: true },
  ];
  for (const seg of capeSegs) {
    if (!seg.hem) {
      seg.geo.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 });
      ribbonStrip(seg.geo, seg.pts, seg.w, { thick: 0.020, bowZ: -0.075, c0: P.red, c1: P.redDark });
    } else {
      seg.geo.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 });
      ribbonStrip(seg.geo, seg.pts.slice(0, 2), seg.w.slice(0, 2), { thick: 0.020, bowZ: -0.075, c0: P.red, c1: P.redDark });
      // Team-tinted lower cape border band (orig SU @1151680)
      seg.geo.style({ mat: MAT.cloth, team: 1.0, line: 1, ao: 1.0 }).color('#ffffff');
      ribbonStrip(seg.geo, seg.pts.slice(1), seg.w.slice(1), { thick: 0.021, bowZ: -0.075 });
    }
  }

  // ---- 6. Expressive Wide Toothy-Grin Face + 9-Tuft Reddish-Brown Beard & Curled Mustache + Round Iron Helmet (Cheek/Neck Guards) + Flexible Red Plume ----
  buildHead(g.head, s, {
    skin: P.skin, cheek: '#d67e62',
    mouthW: 1.75, smile: 1.0, open: 0.85,
    noseScale: 1.28, browTilt: 5 * DEG, browThick: s.headRx * 0.115,
    eyeW: s.headRx * 0.26, eyeH: s.headH * 0.088,
    iris: '#3a2412', brow: P.beard, lip: '#7c3426',
  });
  // 9 distinct reddish-brown beard tufts wrapping jaw beneath grinning mouth (orig Bx tufts:9 @1152500; NO single brown ellipsoid!)
  g.head.style({ mat: MAT.fur, team: 0, line: 0.85, ao: 0.96 }).color(P.beard);
  for (let i = 0; i < 9; i++) {
    const f = (i / 8) * 2 - 1; // -1..+1 cheek-to-cheek
    const ang = f * 1.24;
    const bx = Math.sin(ang) * (s.headRx * 0.92);
    const bz = Math.cos(ang) * (s.headRz * 0.95);
    const len = 0.145 * (1 - 0.24 * Math.abs(f));
    const spread = 0.045 * Math.sin(ang);
    const startY = s.headBaseY + 0.095 + Math.abs(f) * 0.045;
    tube(g.head, [
      [bx, startY, bz - 0.01],
      [bx + spread * 0.65, startY - len * 0.45, bz + 0.038],
      [bx + spread * 1.15, startY - len, bz + 0.015],
    ], [0.044, 0.036, 0.012], { seg: 5, caps: true, c0: P.beard, c1: P.beardHi });
  }
  // Twin upturned curled reddish-brown handlebar mustache tufts framing the wide grin
  for (const side of [-1, 1]) {
    tube(g.head, [
      [side * 0.022, s.headBaseY + s.headH * 0.31, s.headRz * 0.94],
      [side * 0.095, s.headBaseY + s.headH * 0.30, s.headRz * 0.96],
      [side * 0.165, s.headBaseY + s.headH * 0.28, s.headRz * 0.86],
      [side * 0.205, s.headBaseY + s.headH * 0.34, s.headRz * 0.76],
    ], [0.020, 0.024, 0.020, 0.008], { seg: 5, caps: true, c0: P.beard, c1: P.beardHi });
  }

  // Round Xuan-Tie Iron Helmet dome + brass brow band + frontal boss + top finial socket
  const hy = s.headBaseY;
  g.head.style({ mat: MAT.metal, team: 0, line: 1, ao: 0.98 }).color(P.ironDark);
  lathe(g.head, [
    [s.headRx + 0.046, s.headRz + 0.044, hy + s.headH * 0.61],
    [s.headRx + 0.034, s.headRz + 0.036, hy + s.headH * 0.72],
    [s.headRx + 0.028, s.headRz + 0.030, hy + s.headH * 0.85],
    [s.headRx * 0.78,  s.headRz * 0.80,  hy + s.headH * 0.97],
    [0.128,            0.132,            hy + s.headH + 0.030],
    [0.050,            0.050,            hy + s.headH + 0.056],
  ], { seg: 14, z: -0.012, caps: true, c0: P.ironDark, c1: P.ironLight });
  // Brass brow rim + frontal round boss + top finial tube
  g.head.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass);
  lathe(g.head, [
    [s.headRx + 0.040, s.headRz + 0.040, hy + s.headH * 0.635],
    [s.headRx + 0.052, s.headRz + 0.052, hy + s.headH * 0.670],
    [s.headRx + 0.038, s.headRz + 0.038, hy + s.headH * 0.705],
  ], { seg: 14, z: -0.010, caps: false, c0: P.brassDark, c1: P.brass });
  g.head.sphere(0.042, 0.042, 0.022, 0, hy + s.headH * 0.77, s.headRz + 0.042, 7, 5);
  lathe(g.head, [
    [0.056, hy + s.headH + 0.045],
    [0.042, hy + s.headH + 0.072],
    [0.030, hy + s.headH + 0.092],
  ], { seg: 8, z: -0.015, caps: true, c0: P.brassDark, c1: P.brassHi });

  // Dual sculpted iron cheek guards (双侧护颊板) + rear iron neck guard (脑后护颈板)
  g.head.style({ mat: MAT.metal, team: 0, line: 1, ao: 0.96 }).color(P.ironDark);
  for (const side of [-1, 1]) {
    const cheekM = M.chain(
      M.translate(side * (s.headRx + 0.036), hy + s.headH * 0.50, -0.022),
      M.rotY(side * 96 * DEG),
      M.rotX(-22 * DEG),
    );
    extrude(g.head, [
      [-0.096, 0.088], [0.096, 0.088], [0.106, -0.028],
      [0.040, -0.128], [-0.058, -0.108], [-0.106, -0.012],
    ], 0.022, { bevel: 0.008, m: cheekM });
  }
  const neckGuardM = M.chain(
    M.translate(0, hy + s.headH * 0.44, -(s.headRz + 0.044)),
    M.rotY(180 * DEG),
    M.rotX(-22 * DEG),
  );
  extrude(g.head, [
    [-0.145, 0.098], [0.145, 0.098], [0.165, -0.028],
    [0.080, -0.112], [-0.080, -0.112], [-0.165, -0.028],
  ], 0.022, { bevel: 0.008, m: neckGuardM });

  // Compact plume socket collar in g.head (ZERO rigid red balls — flexible multi-segment red plume is built in extras.plume0/1/2!)
  g.head.style({ mat: MAT.fur, team: 0, line: 1, ao: 1.0 }).color(P.redLight);
  lathe(g.head, [
    [0.032, A.plumePivot[1] - 0.01],
    [0.046, A.plumePivot[1] + 0.025],
    [0.038, A.plumePivot[1] + 0.052],
  ], { seg: 8, z: A.plumePivot[2], caps: true, c0: P.red, c1: P.redLight });

  // ---- 7. 1.86m Bagua Xuanhua Wide Double-Bladed Axe (g.weaponR aligned along local +Y: butt -0.52 .. head +1.00 .. tip +1.34) ----
  const wm = M.translate(s.shoulderX, s.handY, 0.04);
  g.weaponR.at(wm);
  // Deep brown wooden shaft (-0.48 .. +0.84) + dark leather grip wrap (-0.36 .. +0.12)
  g.weaponR.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.96 }).color(P.shaft);
  tube(g.weaponR, [[0, A.buttY + 0.05, 0], [0, 0.25, 0], [0, 0.84, 0]], [0.027, 0.029, 0.031], { seg: 6, caps: true, c0: P.shaft, c1: P.shaftHi });
  g.weaponR.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.94 }).color(P.leatherDark);
  tube(g.weaponR, [[0, -0.36, 0], [0, 0.12, 0]], [0.033, 0.034], { seg: 6, caps: false, c0: P.leatherDark, c1: P.leather });
  // Brass pommel butt cap (-0.52 .. -0.44) & brass axe-head mounting collar (+0.78 .. +1.14)
  g.weaponR.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass);
  lathe(g.weaponR, [[0.008, A.buttY], [0.040, A.buttY + 0.04], [0.034, A.buttY + 0.09]], { seg: 6, caps: true, c0: P.brassDark, c1: P.brass });
  lathe(g.weaponR, [[0.036, 0.78], [0.052, 0.82], [0.052, 1.12], [0.036, 1.15]], { seg: 6, caps: true, c0: P.brassDark, c1: P.brass });
  // Steel top spear tip (+1.14 .. +1.34 -> total axe length = 1.34 - (-0.52) = 1.86!)
  g.weaponR.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.steel);
  lathe(g.weaponR, [[0.024, 1.14], [0.036, 1.19], [0.004, A.tipY]], { seg: 4, scaleZ: 0.45, caps: true, c0: P.steelDark, c1: P.steel });
  // Wide beveled double-sided Xuanhua crescent axe blades (steelDark -> steel)
  const hY = A.headY; // 1.00 -> blade spans 0.64..1.31, width ±0.48
  for (const side of [-1, 1]) {
    const cuttingEdge = [[.37,-.34],[.46,-.25],[.505,-.12],[.51,.025],[.47,.17],[.36,.30]];
    const outline = [[.04,-.14],[.19,-.14],[.28,-.22],...cuttingEdge,[.25,.19],[.16,.13],[.04,.12]];
    g.weaponR.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.steel);
    extrude(g.weaponR, outline.map(([x,y])=>[side*x,hY+y]), .056, { bevel: .016, m: wm });
    // Recessed-looking steel cheeks, leaving a continuous silver cutting bevel.
    for(const face of [-1,1]) {
      g.weaponR.at(wm).color(P.steelDark);
      fieldFacet(g.weaponR,P.ironDark,P.steelDark,[side*.28,hY,.029*face],
        [.163*face,0,0],[side*.066,.21,0],[side*.04,0,.023*face]);
    }
    // Blazing orange glowing cutting edge (#ffb057, glow:0.14, MAT.crystal, line:0) along outer crescent
    g.weaponR.at(wm).style({ mat: MAT.crystal, team: 0, line: 0, ao: 1.0 }).color(P.edge, 0.14);
    tube(g.weaponR, cuttingEdge.map(([x,y])=>[side*x,hY+y,0]), [.008,.016,.018,.018,.015,.008],
      { seg: 4, c0: P.edge, c1: P.edgeHi });
  }
  // Bagua brass medallion & 6 radial trigrams on both faces of the axe head (orig SU @1155050)
  for (const face of [-1, 1]) {
    g.weaponR.at(wm).style({ mat: MAT.metal, team: 0, line: 0, ao: 1.0 }).color(P.brassHi)
      .sphere(0.052, 0.052, 0.016, 0, hY, face * 0.034, 7, 4);
    g.weaponR.style({ mat: MAT.metal, team: 0, line: 0, ao: 1.0 }).color(P.brass);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU;
      g.weaponR.sphere(0.036, 0.036, 0.010, Math.cos(a) * 0.105, hY + Math.sin(a) * 0.105, face * 0.032, 5, 3);
    }
  }
  g.weaponR.at(null);

  // ---- 8. Dynamic Flexible Multi-Segment Helmet Plume (plume0/1/2) & Axe Tassel (tassel0/1) in model.extras ----
  const extras = {
    plume0: new Geo(), plume1: new Geo(), plume2: new Geo(),
    tassel0: new Geo(), tassel1: new Geo(),
  };
  // Flexible red helmet plume chain (built in local space relative to plumePivot [0, 2.09, -0.015]):
  // plume0: upward-sweeping multi-strand burst (0..0.15)
  extras.plume0.style({ mat: MAT.fur, team: 0, line: 1, ao: 1.0 }).color(P.redLight);
  tube(extras.plume0, [[0, 0, 0], [0, 0.08, -0.02], [0, 0.15, -0.06]], [0.044, 0.052, 0.042], { seg: 6, caps: true, c0: P.redLight, c1: P.red });
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * TAU + 0.4;
    const dx = Math.cos(a) * 0.042, dz = Math.sin(a) * 0.042;
    tube(extras.plume0, [
      [dx * 0.4, 0.02, dz * 0.4],
      [dx * 1.25, 0.10, dz * 1.15 - 0.03],
      [dx * 1.45, 0.15, dz * 1.35 - 0.06],
    ], [0.022, 0.024, 0.016], { seg: 4, caps: true, c0: P.redLight, c1: P.red });
  }
  // plume1: mid trailing spray (local origin at end of plume0: [0, 0.15, -0.06])
  extras.plume1.style({ mat: MAT.fur, team: 0, line: 1, ao: 0.98 }).color(P.red);
  tube(extras.plume1, [[0, 0, 0], [0, 0.03, -0.08], [0, -0.02, -0.15]], [0.042, 0.036, 0.028], { seg: 6, caps: true, c0: P.redLight, c1: P.red });
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * TAU + 0.7;
    const dx = Math.cos(a) * 0.055, dy = Math.sin(a) * 0.032;
    tube(extras.plume1, [
      [dx * 0.6, dy * 0.5, 0],
      [dx * 1.1, dy * 0.8 + 0.02, -0.08],
      [dx * 1.2, dy * 0.6 - 0.03, -0.15],
    ], [0.020, 0.018, 0.012], { seg: 4, caps: true, c0: P.redLight, c1: P.redDark });
  }
  // plume2: tapered fluttering tip strands (local origin at end of plume1: [0, -0.02, -0.15])
  extras.plume2.style({ mat: MAT.fur, team: 0, line: 0.85, ao: 0.96 }).color(P.redDark);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + 0.35;
    const dx = Math.cos(a) * 0.048, dy = Math.sin(a) * 0.026;
    tube(extras.plume2, [
      [dx * 0.5, dy * 0.5, 0],
      [dx * 0.9, dy * 0.7 - 0.04, -0.07],
      [dx * 1.1, dy * 0.5 - 0.11, -0.13],
    ], [0.018, 0.014, 0.005], { seg: 4, caps: true, c0: P.red, c1: P.redDark });
  }

  // Flexible red axe tassel (tassel0/1, local space relative to axe collar [s.shoulderX, s.handY + A.tasselY, 0.04])
  extras.tassel0.style({ mat: MAT.metal, team: 0, line: 0.8, ao: 1.0 }).color(P.brass)
    .sphere(0.034, 0.028, 0.034, 0, 0, 0, 6, 4);
  extras.tassel0.style({ mat: MAT.fur, team: 0, line: 1, ao: 1.0 }).color(P.redLight);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + 0.6;
    const dx = Math.cos(a) * 0.028, dz = Math.sin(a) * 0.028;
    tube(extras.tassel0, [
      [dx * 0.5, -0.01, dz * 0.5],
      [dx * 1.2, -0.08, dz * 1.2],
      [dx * 1.4, -0.15, dz * 1.4],
    ], [0.022, 0.024, 0.018], { seg: 4, caps: true, c0: P.redLight, c1: P.red });
  }
  extras.tassel1.style({ mat: MAT.fur, team: 0, line: 0.9, ao: 0.98 }).color(P.red);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + 0.6;
    const dx = Math.cos(a) * 0.036, dz = Math.sin(a) * 0.036;
    tube(extras.tassel1, [
      [dx * 0.8, 0, dz * 0.8],
      [dx * 1.2, -0.08, dz * 1.2],
      [dx * 1.0, -0.16, dz * 1.0],
    ], [0.019, 0.014, 0.005], { seg: 4, caps: true, c0: P.red, c1: P.redDark });
  }

  for(const side of [-1,1])
    shoulderMantle(side<0?g.armL:g.armR,side*.34,1.466,.166,.077,P.brass,8);
  gripFingers(g.weaponR,s.shoulderX,s.handY,1,P.skin,1.48,true);
  return finalizeHero('fighter', g, s, {
    twoHanded: true, attack: 'swing', armBase: -0.18, elbowBase: 0.35,
    armor: 'xuan_tie_dual_brass_mirrors', headgear: 'iron_helmet_cheek_neck_flexible_plume',
    weapon: 'bagua_xuanhua_axe', axeLength: A.length,
  }, team, extras);
}

// ---- r22 sculpting helpers: lamellar scallop plates, plush fur rings, curved cloth ribbons, forearm FK ----
function foreArmFK(spec, armRot, foreRot) {
  const p = heroPivots(spec);
  const mArm = M.pivot(p.armL, Q.toMat4(Q.fromEuler(armRot[0], armRot[1], armRot[2])));
  const mFore = M.pivot(p.foreL, Q.toMat4(Q.fromEuler(foreRot[0], foreRot[1], foreRot[2])));
  return M.mul(mArm, mFore);
}

/** Scalloped lamellar armor band (aligned with original bc @1177770). */
function scallopArmor(geo, {
  yTop, yBot, topRx, topRz, botRx, botRz, n = 8, a0 = 0, a1 = TAU,
  cx = 0, cz = 0, groove = 0.011, lip = 0.013, scallop = 0.013, cTop = null, cBot = null, doubleSided = false,
}) {
  const seg = n * 2;
  const keep = geo.c;
  const ca = cTop ? (typeof cTop === 'string' ? hex(cTop) : cTop) : keep;
  const cb = cBot ? (typeof cBot === 'string' ? hex(cBot) : cBot) : keep;
  const ptAt = (u, v) => {
    const isGroove = (u % 2) === 0;
    const ang = lerp(a0, a1, u / seg);
    const radialOff = (isGroove ? -groove : 0) + (v > 0.4 ? lip * (v > 0.9 ? 1 : 0.7) : 0);
    const rx = lerp(topRx, botRx, v) + radialOff;
    const rz = lerp(topRz, botRz, v) + radialOff;
    const py = lerp(yTop, yBot, v) + (v > 0.9 && isGroove ? scallop : 0);
    return [cx + Math.cos(ang) * rx, py, cz + Math.sin(ang) * rz];
  };
  const vs = [0, 0.55, 1];
  for (let row = 0; row < 2; row++) {
    const v0 = vs[row], v1 = vs[row + 1];
    const col0 = lerpCol(ca, cb, v0), col1 = lerpCol(ca, cb, v1);
    for (let u = 0; u < seg; u++) {
      const p00 = ptAt(u, v0), p10 = ptAt(u + 1, v0), p11 = ptAt(u + 1, v1), p01 = ptAt(u, v1);
      // Outward winding for increasing angle around +Y (CCW viewed from +Y means p00 -> p01 -> p11 -> p10)
      geo.tri(p00, p01, p11, null, null, null, col0, col1, col1);
      geo.tri(p00, p11, p10, null, null, null, col0, col1, col0);
      if (doubleSided) {
        geo.tri(p00, p11, p01, null, null, null, col0, col1, col1);
        geo.tri(p00, p10, p11, null, null, null, col0, col0, col1);
      }
    }
  }
  geo.c = keep;
  return geo;
}

/** Plush multi-lobed snow-white fur collar / hat brim / cuff ring (aligned with original _p @1194459). */
function furRing(geo, {
  rx, rz = rx, rMinor = 0.055, rY = rMinor * 0.92, tufts = 9,
  x = 0, y = 0, z = 0, tiltX = 0, c0 = '#faf7f0', c1 = '#c9cfdd', a0 = 0, a1 = TAU,
}) {
  const prevM = geo.m;
  const baseM = M.chain(M.translate(x, y, z), tiltX ? M.rotX(tiltX) : M.ident());
  geo.at(baseM);
  const full = Math.abs(a1 - a0 - TAU) < 1e-3;
  const count = full ? tufts : tufts + 1;
  for (let i = 0; i < count; i++) {
    const t = full ? i / tufts : i / Math.max(1, count - 1);
    const a = lerp(a0, a1, t);
    const puff = 1 + 0.14 * Math.sin(i * 2.3);
    const px = Math.cos(a) * rx, pz = Math.sin(a) * rz;
    const py = Math.sin(i * 1.9) * rY * 0.14;
    geo.style({ mat: MAT.fur, team: 0, line: 0.85, ao: 1.0 })
      .color(i % 2 === 0 ? c0 : lerpCol(c0, c1, 0.45))
      .sphere(rMinor * 1.15 * puff, rY * puff, rMinor * 1.12 * puff, px, py, pz, 6, 4);
  }
  geo.at(prevM);
  return geo;
}

/** Curved solid cloth tabard / ribbon strip with optional swallowtail notch (aligned with original Js). */
function ribbonStrip(geo, pts, widths, {
  thick = 0.016, bowZ = 0, swallow = 0, c0 = null, c1 = null, m = null,
} = {}) {
  if (!pts || pts.length < 2) return geo;
  const prevM = geo.m, keep = geo.c;
  if (m) geo.at(m);
  const n = pts.length;
  const wAt = i => Array.isArray(widths) ? widths[Math.min(widths.length - 1, i)] : widths;
  const row = (i, sideZ) => {
    const p = pts[i], w = wAt(i);
    const bz = bowZ * (1 - 0.15 * (i / (n - 1)));
    return [
      [p[0] - w, p[1], p[2] + sideZ],
      [p[0],     p[1], p[2] + bz + sideZ],
      [p[0] + w, p[1], p[2] + sideZ],
    ];
  };
  for (let i = 0; i < n - 1; i++) {
    const t0 = i / (n - 1), t1 = (i + 1) / (n - 1);
    const col0 = c0 && c1 ? lerpCol(c0, c1, t0) : keep;
    const col1 = c0 && c1 ? lerpCol(c0, c1, t1) : keep;
    const f0 = row(i, thick * 0.5), f1 = row(i + 1, thick * 0.5);
    const b0 = row(i, -thick * 0.5), b1 = row(i + 1, -thick * 0.5);
    // Front (+Z) and back (-Z) faces across 2 horizontal panels for gentle bow
    for (let k = 0; k < 2; k++) {
      geo.tri(f0[k], f1[k], f1[k + 1], null, null, null, col0, col1, col1);
      geo.tri(f0[k], f1[k + 1], f0[k + 1], null, null, null, col0, col1, col0);
      geo.tri(b0[k], b1[k + 1], b1[k], null, null, null, col0, col1, col1);
      geo.tri(b0[k], b0[k + 1], b1[k + 1], null, null, null, col0, col0, col1);
    }
    // Side walls
    geo.tri(b0[0], f0[0], f1[0], null, null, null, col0, col0, col1);
    geo.tri(b0[0], f1[0], b1[0], null, null, null, col0, col1, col1);
    geo.tri(f0[2], b0[2], b1[2], null, null, null, col0, col0, col1);
    geo.tri(f0[2], b1[2], f1[2], null, null, null, col0, col1, col1);
  }
  if (swallow > 1e-4) {
    const last = pts[n - 1], w = wAt(n - 1);
    const col = c1 ? (typeof c1 === 'string' ? hex(c1) : c1) : keep;
    const f = row(n - 1, thick * 0.5), b = row(n - 1, -thick * 0.5);
    const tipL = [last[0] - w * 0.92, last[1] - swallow, last[2]];
    const tipR = [last[0] + w * 0.92, last[1] - swallow, last[2]];
    const mid = [last[0], last[1] - swallow * 0.25, last[2] + bowZ * 0.85];
    geo.tri(f[0], tipL, mid, null, null, null, col, col, col);
    geo.tri(f[0], mid, f[1], null, null, null, col, col, col);
    geo.tri(f[1], mid, tipR, null, null, null, col, col, col);
    geo.tri(f[1], tipR, f[2], null, null, null, col, col, col);
    geo.tri(b[0], mid, tipL, null, null, null, col, col, col);
    geo.tri(b[0], b[1], mid, null, null, null, col, col, col);
    geo.tri(b[1], tipR, mid, null, null, null, col, col, col);
    geo.tri(b[1], b[2], tipR, null, null, null, col, col, col);
  }
  geo.c = keep;
  if (m) geo.at(prevM);
  return geo;
}

/** Fan Kuai double-curved black-lacquer great shield (1.45m x 0.90m, curvature -0.11; orig zU @1178290). */
function buildTankShield(geo, mountM, pal) {
  const H = 1.45, HW = 0.45;
  const topCurve = [0.15, 0.045, 0.085, 0.10, 0.08, 0.02, -0.13];
  const botCurve = [-0.045, -0.03, -0.012, 0, 0.012, 0.045, 0.14];
  const sample = (arr, t) => {
    const f = clamp(t, 0, 1) * (arr.length - 1);
    const i = Math.min(arr.length - 2, Math.floor(f));
    return lerp(arr[i], arr[i + 1], f - i);
  };
  const yBotBase = -H * 0.5 + 0.05, yTopBase = H * 0.5 - 0.15;
  const surf = (u, v, zOff = 0) => {
    const edge = Math.abs(u * 2 - 1);
    const w = HW * (0.93 + 0.07 * Math.cos(v * TAU));
    const x = (u * 2 - 1) * w;
    const y = lerp(yBotBase + sample(botCurve, edge), yTopBase + sample(topCurve, edge), v);
    const z = -0.11 * (x / HW) * (x / HW) + zOff;
    return [x, y, z];
  };
  const prevM = geo.m;
  geo.at(mountM);
  // Front glossy black lacquer curved surface (+Z outward)
  const nu = 8, nv = 6;
  geo.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 });
  const cLac0 = hex(pal.lacquer), cLac1 = hex(pal.lacquerHi);
  for (let j = 0; j < nv; j++) {
    const v0 = j / nv, v1 = (j + 1) / nv;
    const ca = lerpCol(cLac0, cLac1, v0), cb = lerpCol(cLac0, cLac1, v1);
    for (let i = 0; i < nu; i++) {
      const u0 = i / nu, u1 = (i + 1) / nu;
      const p00 = surf(u0, v0, 0.022), p10 = surf(u1, v0, 0.022), p11 = surf(u1, v1, 0.022), p01 = surf(u0, v1, 0.022);
      geo.tri(p00, p10, p11, null, null, null, ca, ca, cb);
      geo.tri(p00, p11, p01, null, null, null, ca, cb, cb);
    }
  }
  // Back dark leather lining (-Z outward)
  geo.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.85 }).color(pal.leatherDark);
  for (let j = 0; j < 4; j++) {
    const v0 = j / 4, v1 = (j + 1) / 4;
    for (let i = 0; i < 6; i++) {
      const u0 = i / 6, u1 = (i + 1) / 6;
      const p00 = surf(u0, v0, -0.014), p10 = surf(u1, v0, -0.014), p11 = surf(u1, v1, -0.014), p01 = surf(u0, v1, -0.014);
      geo.quad(p00, p01, p11, p10);
    }
  }
  // Crimson lacquer perimeter rim tube
  const rimPts = [];
  for (let i = 0; i < 8; i++) rimPts.push(surf(i / 8, 0, 0.004));
  for (let i = 0; i < 4; i++) rimPts.push(surf(1, i / 4, 0.004));
  for (let i = 0; i < 8; i++) rimPts.push(surf(1 - i / 8, 1, 0.004));
  for (let i = 0; i < 4; i++) rimPts.push(surf(0, 1 - i / 4, 0.004));
  rimPts.push(rimPts[0]);
  geo.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color(pal.red);
  tube(geo, rimPts, 0.028, { seg: 5, caps: false, c0: pal.red, c1: pal.redDark });

  // Bronze corner shoes bridge the lacquer rim and the front panel.
  geo.style({ mat: MAT.metal, team: 0, line: 1 }).color(pal.bronze);
  for (const u of [0,1]) {
    const inner=lerp(u,.5,.27);
    for (const v of [0,1]) {
      const inset=lerp(v,.5,.16);
      tube(geo, [surf(inner,v,.027),surf(u,v,.02),surf(u,inset,.023)], [.014,.043,.016],
        {seg:5,c0:pal.bronzeDark,c1:pal.bronze});
    }
  }

  // Center vertical team-colored stripe (team: 1, line: 0)
  geo.style({ mat: MAT.cloth, team: 1.0, line: 0, ao: 1.0 }).color('#ffffff');
  for (let j = 0; j < 6; j++) {
    const v0 = lerp(0.06, 0.92, j / 6), v1 = lerp(0.06, 0.92, (j + 1) / 6);
    geo.quad(surf(0.41, v0, 0.032), surf(0.59, v0, 0.032), surf(0.59, v1, 0.032), surf(0.41, v1, 0.032));
  }

  // Four curved crimson/gold Han cloud-scroll motifs conforming to shield curvature
  const scrollPts = [[0.20, 0.34], [0.50, 0.35], [0.74, 0.23], [0.76, 0.07], [0.58, 0.0], [0.42, 0.07], [0.44, 0.18], [0.55, 0.20]];
  for (const sx of [-1, 1]) {
    for (const [sy, yOff] of [[1, 0.06], [-1, -0.10]]) {
      const pts3 = scrollPts.map(([ux, uy]) => {
        const lx = sx * ux * HW;
        const ly = yOff + sy * uy;
        const lz = -0.11 * (lx / HW) * (lx / HW) + 0.038;
        return [lx, ly, lz];
      });
      geo.style({ mat: MAT.metal, team: 0, line: 0, ao: 1.0 }).color(pal.bronze);
      tube(geo, pts3, t => lerp(0.022, 0.011, t), { seg: 4, caps: true, c0: pal.red, c1: pal.bronze });
    }
  }

  // Recessed handle behind the boss. Its midpoint meets the palm in stance.
  geo.style({mat:MAT.leather,team:0,line:1}).color(pal.leather);
  tube(geo, [[0,-.13,-.015],[0,-.10,-.15],[0,.18,-.15],[0,.21,-.015]],
    [.04,.032,.032,.04],{seg:6,caps:false});
  // Central bronze/amber glowing shield boss + dark bronze collar ring
  geo.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(pal.amber, 0.14)
    .sphere(0.115, 0.115, 0.075, 0, -0.02, 0.035, 10, 6);
  geo.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(pal.bronzeDark);
  const ringPts = [];
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * TAU;
    ringPts.push([Math.cos(a) * 0.15, -0.02 + Math.sin(a) * 0.15, 0.035]);
  }
  tube(geo, ringPts, 0.022, { seg: 4, caps: false, c0: pal.bronzeDark, c1: pal.bronze });
  geo.at(prevM);
  return geo;
}

function tank(team) { // 樊哙（原版 panyue）: 无盔赤红抹额怒发 + 络腮虬髯 + 玄铁札甲 + 粗布战裙 + 黑漆金纹双弧大盾 + 汉剑
  // Provenance: index.html@1177353 (de palette), @1177707 (DU skeleton), @1178290 (zU modeling)
  const s = HERO_SPECS.tank, g = newHeroGroups(), P = TANK_PALETTE;

  // ---- 1. Broad coarse-cloth under-tunic, legs, boots & forearms ----
  // Hips / pelvis base
  g.hips.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.94 }).color(P.clothDark);
  lathe(g.hips, [
    [0.24, 0.20, 0.64],
    [0.33, 0.26, 0.74],
    [0.345, 0.275, 0.90],
  ], { seg: 12, caps: true, c0: P.clothDark, c1: P.cloth });
  // Thick leather waist belt + bronze beast-head buckle + hanging bronze ring
  g.hips.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color(P.leather);
  lathe(g.hips, [
    [0.365, 0.295, 0.875],
    [0.382, 0.312, 0.89],
    [0.382, 0.312, 0.99],
    [0.365, 0.295, 1.005],
  ], { seg: 12, caps: true, c0: P.leatherDark, c1: P.leather });
  g.hips.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.bronze);
  extrude(g.hips, [[-0.085, 0.07], [0.085, 0.07], [0.10, 0], [0.06, -0.075], [-0.06, -0.075], [-0.10, 0]], 0.04, {
    bevel: 0.014, m: M.translate(0, 0.94, 0.315),
  });
  g.hips.color(P.bronzeDark)
    .box(0.055, 0.022, 0.022, -0.042, 0.955, 0.338)
    .box(0.055, 0.022, 0.022, 0.042, 0.955, 0.338)
    .sphere(0.022, 0.032, 0.018, 0, 0.93, 0.34, 6, 4);
  // Hanging bronze ring beneath buckle
  const bRing = [];
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * TAU; bRing.push([Math.cos(a) * 0.042, 0.855 + Math.sin(a) * 0.042, 0.335]); }
  g.hips.color(P.bronze);
  tube(g.hips, bRing, 0.011, { seg: 4, caps: false });

  // 2-tier lamellar hip tassets on left & right flanks + bronze trim
  for (const side of [-1, 1]) {
    const aMid = side < 0 ? Math.PI : 0;
    g.hips.style({ mat: MAT.metal, team: 0, line: 1, ao: 0.95 });
    scallopArmor(g.hips, {
      yTop: 0.90, yBot: 0.72, topRx: 0.365, topRz: 0.295, botRx: 0.405, botRz: 0.325,
      n: 3, a0: aMid - 62 * DEG, a1: aMid + 62 * DEG, cTop: P.ironDark, cBot: P.ironLight,
    });
    scallopArmor(g.hips, {
      yTop: 0.75, yBot: 0.56, topRx: 0.38, topRz: 0.305, botRx: 0.425, botRz: 0.34,
      n: 3, a0: aMid - 56 * DEG, a1: aMid + 56 * DEG, cTop: P.ironDark, cBot: P.ironLight,
    });
    const rim = [-56, -28, 0, 28, 56].map(d => [Math.cos(aMid + d * DEG) * 0.435, 0.558, Math.sin(aMid + d * DEG) * 0.35]);
    g.hips.color(P.bronze);
    tube(g.hips, rim, 0.015, { seg: 4, caps: true, c0: P.bronze, c1: P.bronzeDark });
  }

  // Front war-skirt swallowtail tabard (coarse red-brown cloth + wider team:1 backing)
  const tabStart = g.hips.count;
  const frontPts = [[0, 0.87, 0.295], [0, 0.65, 0.32], [0, 0.44, 0.325], [0, 0.27, 0.325]];
  g.hips.style({ mat: MAT.cloth, team: 1.0, line: 1, ao: 1.0 }).color('#ffffff');
  ribbonStrip(g.hips, frontPts.map(p => [p[0], p[1], p[2] - 0.008]), [0.185, 0.172, 0.162, 0.155], { thick: 0.014, bowZ: 0.025, swallow: 0.12 });
  g.hips.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.98 }).color(P.skirt);
  ribbonStrip(g.hips, frontPts, [0.15, 0.142, 0.132, 0.125], { thick: 0.014, bowZ: 0.03, swallow: 0.095, c0: P.skirt, c1: P.skirtDark });
  markCloth(g.hips, tabStart, attachment('hips', frontPts, 9,.85,10,45,0));
  // Back war-skirt swallowtail flap split across cape0 -> cape1 -> cape2
  const backSegs = [
    { geo: g.cape0, pts: [[0, 0.88, -0.27], [0, 0.66, -0.31]], w: [0.20, 0.188], sw: 0 },
    { geo: g.cape1, pts: [[0, 0.66, -0.31], [0, 0.44, -0.325]], w: [0.188, 0.176], sw: 0 },
    { geo: g.cape2, pts: [[0, 0.44, -0.325], [0, 0.24, -0.33]], w: [0.176, 0.165], sw: 0.11 },
  ];
  for (const seg of backSegs) {
    seg.geo.style({ mat: MAT.cloth, team: 1.0, line: 1, ao: 0.96 }).color('#ffffff');
    ribbonStrip(seg.geo, seg.pts.map(p => [p[0], p[1], p[2] + 0.008]), seg.w.map(v => v + 0.03), { thick: 0.015, bowZ: -0.026, swallow: seg.sw ? seg.sw + 0.025 : 0 });
    seg.geo.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 }).color(P.skirt);
    ribbonStrip(seg.geo, seg.pts, seg.w, { thick: 0.015, bowZ: -0.03, swallow: seg.sw, c0: P.skirt, c1: P.skirtDark });
  }

  // Torso broad chest + collar + 4-tier Xuan-Tie lamellar cuirass + crimson lacing cords
  const torsoProf = [
    [0.335, 0.272, 0.86],
    [0.340, 0.275, 1.00],
    [0.388, 0.302, 1.15],
    [0.432, 0.328, 1.30],
    [0.415, 0.302, 1.42],
    [0.295, 0.232, 1.50],
    [0.155, 0.145, 1.56],
  ];
  const torsoR = y => {
    for (let i = 1; i < torsoProf.length; i++) {
      if (y <= torsoProf[i][2]) {
        const u = clamp((y - torsoProf[i - 1][2]) / (torsoProf[i][2] - torsoProf[i - 1][2]), 0, 1);
        return [lerp(torsoProf[i - 1][0], torsoProf[i][0], u), lerp(torsoProf[i - 1][1], torsoProf[i][1], u)];
      }
    }
    return [0.16, 0.15];
  };
  g.torso.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 }).color(P.cloth);
  lathe(g.torso, torsoProf, { seg: 12, caps: true, c0: P.clothDark, c1: P.cloth });
  // Coarse cloth collar roll
  g.torso.style({ mat: MAT.cloth, team: 0, line: 1, ao: 1.0 }).color(P.clothLight);
  lathe(g.torso, [[0.18, 0.165, 1.49], [0.215, 0.195, 1.53], [0.165, 0.155, 1.565]], { seg: 10, caps: false });
  // 4 overlapping Xuan-Tie iron lamellar armor bands + crimson cord ties between tiers
  const tiers = [[1.475, 1.30], [1.325, 1.165], [1.185, 1.045], [1.065, 0.94]];
  tiers.forEach(([yT, yB], idx) => {
    const rt = torsoR(yT), rb = torsoR(yB), padT = idx === 0 ? 0.012 : 0.022;
    g.torso.style({ mat: MAT.metal, team: 0, line: 1, ao: 0.95 });
    scallopArmor(g.torso, {
      yTop: yT, yBot: yB, topRx: rt[0] + padT, topRz: rt[1] + padT, botRx: rb[0] + 0.032, botRz: rb[1] + 0.032,
      n: 8, cTop: P.ironDark, cBot: P.ironLight,
    });
    if (idx > 0) {
      const rc = torsoR(yT - 0.012);
      g.torso.style({ mat: MAT.cloth, team: 0, line: 0.6, ao: 1.0 }).color(P.red);
      lathe(g.torso, [[rc[0] + 0.036, rc[1] + 0.036, yT - 0.025], [rc[0] + 0.036, rc[1] + 0.036, yT - 0.004]], { seg: 12, caps: false, c0: P.redDark, c1: P.red });
    }
  });

  // Limbs: heavy cloth sleeves, leather bracers + twin bronze bands, layered square-plate pauldrons + team trim, shin greaves & war boots
  for (const side of [-1, 1]) {
    const arm = side < 0 ? g.armL : g.armR;
    const fore = side < 0 ? g.foreL : g.foreR;
    const thigh = side < 0 ? g.thighL : g.thighR;
    const shin = side < 0 ? g.shinL : g.shinR;
    const ax = side * s.shoulderX, lx = side * s.hipX;

    // Upper arm + layered 3-tier square lamellar pauldron (方片披膊) + bronze rim + team cloth trim
    arm.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.95 }).color(P.cloth);
    lathe(arm, [[0.135, s.elbowY - 0.02], [0.15, lerp(s.elbowY, s.shoulderY, 0.5)], [0.16, s.shoulderY + 0.05]], { seg: 8, x: ax, caps: true, c0: P.clothDark, c1: P.cloth });
    arm.sphere(0.132, 0.132, 0.132, ax, s.elbowY, 0, 7, 5);
    const px = ax + side * 0.01;
    const aMid = side < 0 ? Math.PI : 0;
    // Top iron shoulder dome
    arm.style({ mat: MAT.metal, team: 0, line: 1, ao: 0.96 }).color(P.ironLight);
    lathe(arm, [[0.20, 0.21, 1.545], [0.15, 0.16, 1.605], [0.03, 0.03, 1.635]], { seg: 8, x: px - side * 0.025, caps: true, c0: P.ironDark, c1: P.ironLight });
    // 3 scalloped iron pauldron tiers
    scallopArmor(arm, { yTop: 1.585, yBot: 1.455, topRx: 0.16, topRz: 0.20, botRx: 0.255, botRz: 0.265, n: 3, a0: aMid - 108 * DEG, a1: aMid + 108 * DEG, cx: px, lip: 0.017, cTop: P.ironDark, cBot: P.ironLight });
    scallopArmor(arm, { yTop: 1.485, yBot: 1.345, topRx: 0.225, topRz: 0.245, botRx: 0.295, botRz: 0.29, n: 3, a0: aMid - 104 * DEG, a1: aMid + 104 * DEG, cx: px, lip: 0.017, cTop: P.ironDark, cBot: P.ironLight });
    scallopArmor(arm, { yTop: 1.375, yBot: 1.225, topRx: 0.25, topRz: 0.26, botRx: 0.315, botRz: 0.30, n: 3, a0: aMid - 98 * DEG, a1: aMid + 98 * DEG, cx: px, lip: 0.018, cTop: P.ironDark, cBot: P.ironLight });
    // Bronze bottom rim on pauldron
    const pRim = [-98, -49, 0, 49, 98].map(d => [px + Math.cos(aMid + d * DEG) * 0.33, 1.222, Math.sin(aMid + d * DEG) * 0.315]);
    arm.color(P.bronze);
    tube(arm, pRim, 0.016, { seg: 4, caps: true, c0: P.bronze, c1: P.bronzeDark });
    // Team-colored scalloped cloth skirt beneath pauldron
    arm.style({ mat: MAT.cloth, team: 1.0, line: 1, ao: 1.0 }).color('#ffffff');
    scallopArmor(arm, { yTop: 1.215, yBot: 1.125, topRx: 0.315, topRz: 0.30, botRx: 0.335, botRz: 0.315, n: 3, a0: aMid - 92 * DEG, a1: aMid + 92 * DEG, cx: px, groove: 0.005, lip: 0.005, scallop: -0.015 });

    // Forearm: cloth upper cuff + strapped leather bracer + twin bronze rings + bare bronze fist
    fore.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 }).color(P.clothDark);
    lathe(fore, [[0.145, s.handY + 0.18], [0.148, s.handY + 0.22], [0.136, s.elbowY + 0.04]], { seg: 8, x: ax, caps: true, c0: P.clothDark, c1: P.cloth });
    fore.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.98 }).color(P.leather);
    lathe(fore, [[0.106, s.handY + 0.02], [0.124, s.handY + 0.06], [0.135, s.handY + 0.20]], { seg: 8, x: ax, caps: true, c0: P.leatherDark, c1: P.leather });
    fore.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.bronze);
    for (const ry of [s.handY + 0.045, s.handY + 0.165]) {
      lathe(fore, [[0.132, ry], [0.142, ry + 0.015], [0.136, ry + 0.03]], { seg: 8, x: ax, caps: false });
    }
    fore.style({ mat: MAT.skin, team: 0, line: 1, ao: 1.0 }).color(P.skin)
      .sphere(0.095, 0.105, 0.098, ax, s.handY, 0.02, 8, 5);

    // Thigh (coarse cloth trousers)
    thigh.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.94 }).color(P.clothDark);
    lathe(thigh, [[0.15, s.kneeY - 0.01], [0.172, lerp(s.kneeY, s.hipY, 0.52)], [0.19, s.hipY + 0.05]], { seg: 8, x: lx, caps: true, c0: P.clothDark, c1: P.cloth });
    thigh.sphere(0.148, 0.148, 0.148, lx, s.kneeY, 0, 7, 5);

    // Shin (leather greaves + cloth leg wraps + bronze knee boss + sturdy war boot at y=0)
    shin.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.95 }).color(P.leatherDark);
    lathe(shin, [[0.13, 0.10], [0.155, 0.22], [0.158, 0.43], [0.125, 0.46]], { seg: 8, x: lx, caps: true, c0: P.leatherDark, c1: P.leather });
    shin.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.98 }).color(P.clothLight);
    for (const wy of [0.17, 0.29]) lathe(shin, [[0.162, wy], [0.166, wy + 0.036]], { seg: 8, x: lx, caps: false });
    shin.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.bronze)
      .sphere(0.048, 0.052, 0.035, lx, s.kneeY + 0.01, 0.15, 6, 4);
    shin.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.92 }).color('#1d1612');
    shin.at(M.pivot([lx,0,0],M.rotY((side*23)*DEG)));
    bevel(shin, 0.26, 0.125, 0.36, 0.03, lx, 0, 0.06);
    shin.at(null);
  }

  // ---- 2. Bareheaded Roaring Head: NO helmet/horns, crimson headband + 6 bristling mane spikes + 7-tuft beard & handlebar mustache ----
  buildHead(g.head, s, {
    skin: P.skin, noseScale: 1.25, smile: -0.7, open: 0.5, browTilt: 22 * DEG,
    browThick: s.headRx * 0.145, eyeW: s.headRx * 0.25, eyeH: s.headH * 0.085,
    mouthW: 1.25, iris: '#2e1d12', brow: P.hair, lip: '#6c3226',
  });
  const hy = s.headBaseY + s.headH * 0.52;
  // Dark hair cap (no helmet!)
  g.head.style({ mat: MAT.fur, team: 0, line: 1, ao: 0.96 }).color(P.hair)
    .sphere(s.headRx + 0.028, s.headH * 0.52, s.headRz + 0.028, 0, hy + 0.02, -0.022, 12, 6, 0, 0.52);

  // 7-tuft bristling full beard wrapping jaw + curled handlebar mustache (orig Bx @1178290)
  g.head.style({ mat: MAT.fur, team: 0, line: 0.85, ao: 0.96 }).color(P.hair);
  for (let i = 0; i < 7; i++) {
    const f = (i / 6) * 2 - 1; // -1..+1 ear-to-ear
    const ang = f * 1.15;
    const bx = Math.sin(ang) * (s.headRx * 0.92);
    const bz = Math.cos(ang) * (s.headRz * 0.96);
    const len = 0.21 * (1 - 0.28 * Math.abs(f));
    const spread = 0.06 * Math.sin(ang);
    tube(g.head, [
      [bx, s.headBaseY + 0.12 - Math.abs(f) * 0.01, bz - 0.01],
      [bx + spread * 0.6, s.headBaseY + 0.01 - len * 0.35, bz + 0.045],
      [bx + spread, s.headBaseY - len * 0.72, bz + 0.025],
    ], [0.056, 0.048, 0.014], { seg: 5, caps: true, c0: P.hair, c1: P.hairHi });
  }
  // Twin thick curled handlebar mustache tufts
  for (const side of [-1, 1]) {
    tube(g.head, [
      [side * 0.025, s.headBaseY + s.headH * 0.30, s.headRz * 0.95],
      [side * 0.11,  s.headBaseY + s.headH * 0.27, s.headRz * 0.96],
      [side * 0.185, s.headBaseY + s.headH * 0.24, s.headRz * 0.85],
      [side * 0.22,  s.headBaseY + s.headH * 0.29, s.headRz * 0.76],
    ], [0.026, 0.030, 0.024, 0.010], { seg: 5, caps: true, c0: P.hair, c1: P.hairHi });
  }

  // Crimson headband (赤红抹额) + back knot + twin fluttering back tie-ribbons
  const hbY = s.headBaseY + s.headH * 0.72;
  const hbPts = [];
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * TAU;
    hbPts.push([Math.cos(a) * (s.headRx + 0.032), hbY + Math.sin(a) * 0.022, Math.sin(a) * (s.headRz + 0.032) - 0.008]);
  }
  g.head.style({ mat: MAT.cloth, team: 0, line: 1, ao: 1.0 }).color(P.red);
  tube(g.head, hbPts, 0.024, { seg: 5, caps: false, c0: P.red, c1: P.redDark });
  // Headband back knot + twin trailing red ribbons
  g.head.color(P.red).sphere(0.042, 0.038, 0.034, 0, hbY + 0.015, -(s.headRz + 0.048), 7, 5);
  for (const [sx, dx, dy, dz] of [[1, 0.08, -0.22, -0.10], [-1, -0.10, -0.18, -0.12]]) {
    const tie = [
      [sx * 0.03, hbY + 0.005, -(s.headRz + 0.052)],
      [sx * 0.065, hbY + dy * 0.5, -(s.headRz + 0.09)],
      [dx, hbY + dy, -(s.headRz + 0.05 + Math.abs(dz))],
    ];
    const tieStart = g.head.count;
    tube(g.head, tie, [0.024, 0.026, 0.010], { seg: 4, caps: true, c0: P.red, c1: P.redDark });
    markCloth(g.head, tieStart, attachment('head', tie, 12,.84,5,35,.8));
  }

  // 6 upward-bristling mane spikes (6 束上冲戟张怒发, orig zU k array @1178290) + hair bun base
  const topY = s.headBaseY + s.headH - 0.02;
  g.head.style({ mat: MAT.fur, team: 0, line: 1, ao: 0.98 }).color(P.hair);
  lathe(g.head, [[0.145, 0.135, topY - 0.05], [0.115, 0.105, topY + 0.03], [0.03, 0.03, topY + 0.08]], { seg: 8, z: -0.05, caps: true });
  const maneRig = attachment('head', [[0,topY,-.08],[0,topY+.18,-.23],[0,topY+.30,-.48]], 16,.8,3,26,.8);
  const maneSpecs = [
    [0,   0.75, 0.44, 0.105],
    [24,  0.30, 0.38, 0.092],
    [-24, 0.30, 0.38, 0.092],
    [52,  0.60, 0.30, 0.082],
    [-52, 0.60, 0.30, 0.082],
    [0,   1.60, 0.32, 0.090],
  ];
  for (const [deg, back, len, rad] of maneSpecs) {
    const sn = Math.sin(deg * DEG), cs = Math.cos(deg * DEG);
    const dLen = Math.hypot(sn, cs, back) || 1;
    const dx = sn / dLen, dy = cs / dLen, dz = -back / dLen;
    const p0 = [sn * 0.09, topY + 0.01 - Math.abs(sn) * 0.04, -0.05 - back * 0.025];
    const p1 = [p0[0] + dx * len * 0.5 + sn * 0.05, p0[1] + dy * len * 0.5, p0[2] + dz * len * 0.5 - 0.06];
    const p2 = [p0[0] + dx * len + sn * 0.12, p0[1] + dy * len - 0.04, p0[2] + dz * len - 0.22];
    const maneStart = g.head.count;
    tube(g.head, [p0, p1, p2], [rad, rad * 0.65, rad * 0.14], { seg: 5, scaleZ: 0.65, caps: true, c0: P.hair, c1: P.hairHi });
    markCloth(g.head, maneStart, maneRig);
  }

  // ---- 3. Left Arm: Black-Lacquer Gold-Trimmed Double-Curved Great Shield (1.45 x 0.90, curvature -0.11) ----
  const invForeL = M.invert(foreArmFK(s, TANK_STANCE_ARM_L.armL, TANK_STANCE_ARM_L.foreL));
  const shieldWorldInStance = M.chain(M.translate(-0.54, 0.98, 0.56), M.rotY(-24 * DEG), M.rotX(-6 * DEG));
  buildTankShield(g.weaponL, M.mul(invForeL, shieldWorldInStance), P);

  // ---- 4. Right Hand: Han Straight Sword (汉剑, total length 1.185: -0.165 pommel to +1.02 blade tip) ----
  const swM = M.translate(s.shoulderX, s.handY, 0.04);
  g.weaponR.at(swM);
  // Leather/crimson wrapped grip (-0.15..+0.07)
  g.weaponR.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color(P.leatherDark);
  tube(g.weaponR, [[0, 0, -0.15], [0, 0, 0.07]], [0.028, 0.032], { seg: 6, caps: true, c0: P.leatherDark, c1: P.redDark });
  // Bronze pommel disc (-0.165)
  g.weaponR.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.bronze)
    .at(M.chain(swM, M.translate(0, 0, -0.165), M.rotX(Math.PI / 2)))
    .cyl(0.052, 0.032, 0.032, 6, 0, -0.016, 0);
  // Bronze Han diamond crossguard (青铜格首 at z = +0.085)
  g.weaponR.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.bronze);
  extrude(g.weaponR, [[0, 0.115], [0.038, 0.016], [0.038, -0.016], [0, -0.115], [-0.038, -0.016], [-0.038, 0.016]], 0.046, {
    bevel: 0.012, m: M.chain(swM, M.translate(0, 0, 0.085)),
  });
  // The flared bronze throat bridges the crossguard and the first blade facet.
  g.weaponR.at(swM).color(P.bronzeDark);
  tube(g.weaponR, [[0,0,.098],[0,0,.17],[0,0,.205]], [.057,.051,.032],
    {seg:4,scaleX:.37,c0:P.bronze,c1:P.bronzeDark});

  // Straight diamond-section Han steel blade (+0.10..+1.02 -> length 0.92, total sword 1.185)
  g.weaponR.at(swM).style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.steel);
  tube(g.weaponR, [
    [0, 0, 0.10],
    [0, 0, 0.26],
    [0, 0, 0.75],
    [0, 0, 0.92],
    [0, 0, 1.02],
  ], [0.050, 0.069, 0.054, 0.032, 0.002], { seg: 4, scaleX: 0.28, scaleY: 1.0, caps: true, c0: P.steelDark, c1: P.steel });
  g.weaponR.at(null);

  for(const side of [-1,1])
    shoulderMantle(side<0?g.armL:g.armR,side*.51,1.57,.213,.105,P.bronze,6);
  gripFingers(g.weaponR,s.shoulderX,s.handY,1,P.skin,1.76);
  return finalizeHero('tank', g, s, {
    attack: 'swing', armBase: -0.18, armLBase: TANK_STANCE_ARM_L.armL[0], elbowBase: 0.46, shield: true,
    weapon: 'han_sword', offhand: 'double_curved_shield',
  }, team);
}

function mage(team) { // 王昭君（原版 xingli）: 出塞绛红斗篷 + 雪白毛领毛帽箍 + 月白曲裾深衣 + 花钿金步摇 + 胸前斜抱四弦琵琶
  // Provenance: index.html@1194048 (ie palette), @1194390 (OU skeleton), @1194459 (BU modeling)
  const s = HERO_SPECS.mage, g = newHeroGroups(), P = MAGE_PALETTE;

  // ---- 1. Flowing Moon-White Quju Long Skirt (月白曲裾深衣 + 藕粉裙边 + 青黛镶边) + Twin Waist Ribbons ----
  // Delicate crimson shoes grounded cleanly at y = 0 + slim shins/thighs
  for (const side of [-1, 1]) {
    const thigh = side < 0 ? g.thighL : g.thighR;
    const shin = side < 0 ? g.shinL : g.shinR;
    const lx = side * s.hipX;
    thigh.style({ mat: MAT.cloth, team: 0, line: 0.8, ao: 0.95 }).color(P.robeShade);
    lathe(thigh, [[0.068, s.kneeY], [0.082, s.hipY + 0.02]], { seg: 7, x: lx, caps: true });
    shin.style({ mat: MAT.cloth, team: 0, line: 0.8, ao: 0.95 }).color(P.robeShade);
    lathe(shin, [[0.052, 0.10], [0.068, s.kneeY + 0.01]], { seg: 7, x: lx, caps: true });
    shin.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.95 }).color(P.cloakDark);
    bevel(shin, 0.11, 0.085, 0.24, 0.022, lx, 0, 0.055);
  }

  // Fluted Quju skirt on hips (lotus-pink hem -> moon-white robe)
  g.hips.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.98 });
  lathe(g.hips, [
    [0.44, 0.44, 0.06],
    [0.43, 0.43, 0.11],
    [0.36, 0.36, 0.32],
    [0.275, 0.265, 0.56],
    [0.21, 0.18, 0.80],
    [0.185, 0.15, 0.93],
    [0.155, 0.125, 0.99],
  ], { seg: 16, caps: false, c0: P.hem, c1: P.robe });
  // Indigo-teal bottom hem border band (青黛镶边)
  g.hips.style({ mat: MAT.cloth, team: 0, line: 1, ao: 1.0 });
  lathe(g.hips, [
    [0.455, 0.455, 0.052],
    [0.462, 0.462, 0.068],
    [0.442, 0.442, 0.118],
    [0.425, 0.425, 0.125],
  ], { seg: 16, caps: false, c0: P.trimDark, c1: P.trim });
  // Diagonal Quju wrap-over lapel band spiraling down front of skirt
  const wrapPts = [];
  for (let i = 0; i <= 7; i++) {
    const u = i / 7;
    const py = lerp(0.95, 0.14, u);
    const ang = lerp(52, 165, u) * DEG;
    const r = lerp(0.175, 0.43, u) + 0.012;
    wrapPts.push([Math.cos(ang) * r, py, Math.sin(ang) * r * (py > 0.7 ? 0.88 : 1.0)]);
  }
  g.hips.style({ mat: MAT.cloth, team: 0, line: 0, ao: 1.0 }).color(P.trim);
  tube(g.hips, wrapPts, 0.024, { seg: 4, caps: true, c0: P.trim, c1: P.trimDark });

  // Twin graceful front waist ribbons (长绶带, team: 1.0 swallowtail)
  for (const side of [-1, 1]) {
    const ribbonStart = g.hips.count;
    const rPts = [
      [side * 0.095, 0.96, 0.15],
      [side * 0.145, 0.75, 0.215],
      [side * 0.170, 0.52, 0.27],
      [side * 0.185, 0.30, 0.32],
    ];
    g.hips.style({ mat: MAT.cloth, team: 1.0, line: 1, ao: 1.0 }).color('#ffffff');
    ribbonStrip(g.hips, rPts, [0.036, 0.044, 0.052, 0.058], { thick: 0.012, bowZ: 0.01, swallow: 0.085 });
    markCloth(g.hips, ribbonStart, attachment('hips', rPts, 4,.92,7,70,2.2));
  }

  // ---- 2. Slender Moon-White Bodice, Indigo Crossed Collar, Crimson Shoulder Mantle & Snow-White Fur Collar ----
  g.torso.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.98 });
  lathe(g.torso, [
    [0.182, 0.148, 0.87],
    [0.172, 0.138, 0.95],
    [0.146, 0.115, 1.02],
    [0.165, 0.132, 1.13],
    [0.198, 0.154, 1.23],
    [0.205, 0.142, 1.32],
    [0.132, 0.106, 1.39],
    [0.072, 0.068, 1.43],
  ], { seg: 12, caps: true, c0: P.robeShade, c1: P.robe });
  // Indigo-teal crossed Han collar (交领)
  g.torso.style({ mat: MAT.cloth, team: 0, line: 0.7, ao: 1.0 }).color(P.trim);
  tube(g.torso, [[-0.075, 1.41, 0.055], [-0.045, 1.33, 0.132], [0.03, 1.23, 0.156], [0.105, 1.11, 0.132]], 0.020, { seg: 4, caps: true, c0: P.trim, c1: P.trimDark });
  tube(g.torso, [[0.075, 1.41, 0.055], [0.045, 1.34, 0.125], [0, 1.29, 0.145]], 0.019, { seg: 4, caps: true, c0: P.trim, c1: P.trimDark });
  // Indigo waist sash + gold diamond jade-clasp
  lathe(g.torso, [[0.186, 0.152, 0.96], [0.172, 0.138, 0.985], [0.156, 0.124, 1.055], [0.150, 0.120, 1.072]], { seg: 12, caps: false, c0: P.trimDark, c1: P.trim });
  g.torso.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.gold);
  extrude(g.torso, [[0, 0.042], [0.036, 0], [0, -0.042], [-0.036, 0]], 0.020, { bevel: 0.006, m: M.translate(0, 1.015, 0.138) });

  // Crimson Cloak Shoulder Mantle (open in front, wrapping shoulders & back)
  g.torso.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.95 });
  const mRings = [[1.445, 0.11, 0.10], [1.385, 0.285, 0.20], [1.295, 0.37, 0.265], [1.165, 0.40, 0.29]];
  const cCl0 = hex(P.cloakLight), cCl1 = hex(P.cloakDark);
  for (let r = 0; r < mRings.length - 1; r++) {
    const r0 = mRings[r], r1 = mRings[r + 1];
    const ca = lerpCol(cCl0, cCl1, r / 3), cb = lerpCol(cCl0, cCl1, (r + 1) / 3);
    for (let i = 0; i < 12; i++) {
      const u0 = i / 12, u1 = (i + 1) / 12;
      const a0 = lerp(142, 398, u0) * DEG, a1 = lerp(142, 398, u1) * DEG;
      const p00 = [Math.cos(a0) * r0[1], r0[0], Math.sin(a0) * r0[2] - 0.015];
      const p10 = [Math.cos(a1) * r0[1], r0[0], Math.sin(a1) * r0[2] - 0.015];
      const p11 = [Math.cos(a1) * r1[1], r1[0], Math.sin(a1) * r1[2] - 0.015];
      const p01 = [Math.cos(a0) * r1[1], r1[0], Math.sin(a0) * r1[2] - 0.015];
      geoDoubleQuad(g.torso, p00, p01, p11, p10, ca, cb);
    }
  }
  // Plush 9-lobe Snow-White Fur Collar (雪白毛领, tilted 15° forward around neck)
  furRing(g.torso, { rx: 0.215, rz: 0.195, rMinor: 0.088, rY: 0.076, tufts: 9, y: 1.395, tiltX: 15 * DEG, c0: P.fur, c1: P.furShade });

  // ---- 3. 3-Segment Crimson Long Cloak (绛红长斗篷 across cape0 -> cape1 -> cape2 + team lining + snow-white fur hem) ----
  const cYs = [1.31, 0.96, 0.61, 0.27];
  const cZs = [-0.14, -0.22, -0.28, -0.32];
  const cWs = [0.31, 0.37, 0.42, 0.45];
  const cSegs = [g.cape0, g.cape1, g.cape2];
  for (let i = 0; i < 3; i++) {
    const geo = cSegs[i];
    const pts = [[0, cYs[i], cZs[i]], [0, cYs[i + 1], cZs[i + 1]]];
    // Outer crimson cloak panel
    geo.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 - i * 0.03 }).color(P.cloak);
    ribbonStrip(geo, pts, [cWs[i], cWs[i + 1]], { thick: 0.022, bowZ: -0.15, c0: P.cloak, c1: P.cloakDark });
    // Inner team-colored trim band near lower cloak lining (team: 1.0)
    if (i >= 1) {
      geo.style({ mat: MAT.cloth, team: 1.0, line: 0.7, ao: 0.98 }).color('#ffffff');
      ribbonStrip(geo, [[0, lerp(cYs[i], cYs[i + 1], 0.45), cZs[i] + 0.016], [0, cYs[i + 1] + 0.02, cZs[i + 1] + 0.016]], [cWs[i] * 0.88, cWs[i + 1] * 0.92], { thick: 0.010, bowZ: -0.12 });
    }
    // Fluffy snow-white fur trim along bottom edge of cape2
    if (i === 2) {
      for (let k = 0; k <= 7; k++) {
        const u = (k / 7) * 2 - 1;
        const fx = u * cWs[3] * 0.96;
        const fz = cZs[3] - 0.15 * (1 - u * u);
        geo.style({ mat: MAT.fur, team: 0, line: 0.85, ao: 1.0 }).color(k % 2 === 0 ? P.fur : P.furShade)
          .sphere(0.056, 0.044, 0.050, fx, cYs[3] - 0.01, fz, 6, 4);
      }
    }
  }
  const hairStart = g.cape0.count;
  // Crimson hair-tie ribbon at back of cloak top + long flowing black hair tress on cape0
  g.cape0.style({ mat: MAT.fur, team: 0, line: 1, ao: 0.96 }).color(P.hair);
  tube(g.cape0, [[0, 1.38, -0.28], [0, 1.18, -0.35], [0, 0.96, -0.37], [0, 0.80, -0.38]], [0.072, 0.060, 0.042, 0.010], { seg: 6, scaleZ: 0.65, caps: true, c0: P.hair, c1: P.hairHi });
  g.cape0.style({ mat: MAT.cloth, team: 0, line: 0.8, ao: 1.0 }).color(P.cloakLight);
  lathe(g.cape0, [[0.068, 0.048, 1.14], [0.070, 0.050, 1.20]], { seg: 7, z: -0.355, caps: false });
  markCloth(g.cape0, hairStart, attachment('head', [[0,1.38,-.28],[0,1.18,-.35],[0,.96,-.37],[0,.80,-.38]], 7,.88,10,50,1.2, [['torso',0,1.2,-.04,.27]]));


  // ---- 4. Arms: Crimson Cloak Sleeves + White Fur Elbow Puffs + Wide Moon-White Han Cuffs + White Fur Wrist Puffs ----
  for (const side of [-1, 1]) {
    const arm = side < 0 ? g.armL : g.armR;
    const fore = side < 0 ? g.foreL : g.foreR;
    const ax = side * s.shoulderX;

    // Crimson upper arm sleeve + snow-white fur elbow ring
    arm.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 }).color(P.cloak);
    lathe(arm, [[0.098, s.elbowY + 0.02], [0.095, lerp(s.elbowY, s.shoulderY, 0.5)], [0.096, s.shoulderY + 0.03]], { seg: 8, x: ax, caps: true, c0: P.cloak, c1: P.cloakLight });
    arm.sphere(0.088, 0.088, 0.088, ax, s.elbowY, 0, 7, 5);
    furRing(arm, { rx: 0.098, rz: 0.098, rMinor: 0.028, rY: 0.025, tufts: 6, x: ax, y: s.elbowY + 0.025, c0: P.fur, c1: P.furShade });

    // Wide moon-white silk forearm sleeve + team inner lining + indigo cuff trim + snow-white fur wrist puff + warm ivory hand
    fore.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.98 }).color(P.robe);
    lathe(fore, [[0.106, s.handY + 0.01], [0.102, s.handY + 0.06], [0.082, s.handY + 0.16], [0.066, s.elbowY + 0.02]], { seg: 9, x: ax, caps: true, c0: P.robeShade, c1: P.robe });
    fore.style({ mat: MAT.cloth, team: 1.0, line: 0, ao: 0.92 }).color('#ffffff');
    lathe(fore, [[0.062, s.handY + 0.04], [0.098, s.handY + 0.012]], { seg: 8, x: ax, caps: false });
    fore.style({ mat: MAT.cloth, team: 0, line: 1, ao: 1.0 }).color(P.trim);
    lathe(fore, [[0.108, s.handY + 0.04], [0.102, s.handY + 0.075]], { seg: 9, x: ax, caps: false, c0: P.trimDark, c1: P.trim });
    furRing(fore, { rx: 0.105, rz: 0.105, rMinor: 0.028, rY: 0.025, tufts: 6, x: ax, y: s.handY + 0.012, c0: P.fur, c1: P.furShade });
    fore.style({ mat: MAT.skin, team: 0, line: 1, ao: 1.0 }).color(P.skin)
      .sphere(0.048, 0.054, 0.048, ax, s.handY - 0.01, 0.02, 7, 5);
  }

  // ---- 5. Head: Serene Han Noblewoman — NO ice crystals! Snow-white fur hat brim, double black chignon, gold buyao + dangling pearls, forehead huadian ----
  buildHead(g.head, s, {
    skin: P.skin, noseScale: 0.58, cheek: '#f0a8a4', smile: 0.35, open: 0,
    browTilt: 4 * DEG, browThick: s.headRx * 0.058, eyeW: s.headRx * 0.26, eyeH: s.headH * 0.088,
    slant: 5 * DEG, lashFlip: 0.65, iris: '#4a2c26', brow: P.hair, lip: P.lip, mouthW: 0.85,
  });
  const hy = s.headBaseY + s.headH * 0.52;
  // Forehead crimson floral Huadian (眉心朱红花钿, line: 0)
  g.head.style({ mat: MAT.cloth, team: 0, line: 0, ao: 1.0 }).color(P.lip, 0.14);
  extrude(g.head, [[0, 0.022], [0.013, 0.005], [0.008, -0.016], [-0.008, -0.016], [-0.013, 0.005]], 0.006, {
    m: M.chain(M.translate(0, hy + s.headH * 0.18, s.headRz * 0.96), M.rotX(-12 * DEG)),
  });
  // Jet-black hair cap + double-tiered high chignon + twin long front side-locks + back upper hair
  g.head.style({ mat: MAT.fur, team: 0, line: 1, ao: 0.98 }).color(P.hair)
    .sphere(s.headRx + 0.028, s.headH * 0.52, s.headRz + 0.028, 0, hy + 0.015, -0.022, 12, 6, 0, 0.46)
    .sphere(0.112, 0.098, 0.112, 0, s.headBaseY + s.headH + 0.03, -0.04, 9, 6)
    .sphere(0.074, 0.064, 0.074, 0, s.headBaseY + s.headH + 0.125, -0.058, 8, 5);
  // Twin cascading black side-locks framing cheeks
  for (const side of [-1, 1]) {
    tube(g.head, [
      [side * 0.188, hy + 0.06, 0.075],
      [side * 0.215, hy - 0.09, 0.085],
      [side * 0.205, hy - 0.27, 0.11],
      [side * 0.192, hy - 0.40, 0.125],
    ], [0.032, 0.034, 0.026, 0.008], { seg: 5, caps: true, c0: P.hair, c1: P.hairHi });
  }
  // Upper back hair bridge connecting to cape0 hair tress
  tube(g.head, [[0, hy - 0.04, -0.19], [0, hy - 0.22, -0.26]], [0.088, 0.078], { seg: 6, scaleZ: 0.65, caps: true, c0: P.hair, c1: P.hairHi });

  // Plush Snow-White Fur Hat Brim / Headband (雪白毛帽箍, 9 tufts circling forehead/crown)
  furRing(g.head, {
    rx: s.headRx + 0.032, rz: s.headRz + 0.032, rMinor: 0.048, rY: 0.044,
    tufts: 9, y: s.headBaseY + s.headH * 0.80, z: -0.012, tiltX: -9 * DEG, c0: P.fur, c1: P.furShade,
  });

  // Gold chignon ring (金箍) + Gold Buyao floral hairpin (金步摇钗) + Twin dangling gold pearls (双垂金珠)
  const gRing = [];
  const bunY = s.headBaseY + s.headH + 0.082;
  for (let i = 0; i <= 10; i++) { const a = (i / 10) * TAU; gRing.push([Math.cos(a) * 0.078, bunY, -0.05 + Math.sin(a) * 0.078]); }
  g.head.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.gold);
  tube(g.head, gRing, 0.013, { seg: 4, caps: false, c0: P.gold, c1: P.goldDark });
  // Hairpin shaft + floral ornament + 2 dangling gold pearls
  tube(g.head, [[-0.03, bunY - 0.02, -0.02], [-0.20, bunY + 0.055, 0.06]], 0.007, { seg: 4, caps: true, c0: P.goldDark, c1: P.gold });
  extrude(g.head, [[0, 0.05], [0.03, 0.01], [0.018, -0.03], [-0.018, -0.03], [-0.03, 0.01]], 0.009, {
    m: M.chain(M.translate(-0.20, bunY + 0.062, 0.065), M.rotY(-28 * DEG), M.rotZ(28 * DEG)),
  });
  for (const [x,y,z] of [[-.203,bunY-.032,.084],[-.253,bunY-.063,.066]]) {
    g.head.color(P.gold);
    tube(g.head,[[-.203,bunY+.056,.064],[(x-.21)*.5,y+.042,z], [x,y+.012,z]],.006,
      {seg:4,caps:false,c0:P.goldDark,c1:P.gold});
    g.head.color('#ffea98',.16).crystal(.018,.047,5,x,y-.023,z,.55);
  }

  // ---- 6. Pear-Shaped Four-String Pipa (weaponL, exact inverse FK mount so cradle pose locks hands to neck & strings) ----
  const invForeL = M.invert(foreArmFK(s, MAGE_CRADLE_POSE.armL, MAGE_CRADLE_POSE.foreL));
  // Chest-cradled pipa transform: center at (+0.07, 1.02, 0.30), tilted (-14°, -8°, +52°) so neck reaches left hand (-X, +Y)
  const pipaChestM = M.chain(M.translate(0.07, 1.02, 0.30), M.rotY(-8 * DEG), M.rotX(-14 * DEG), M.rotZ(52 * DEG), M.scale(1.12));
  const pm = M.mul(invForeL, pipaChestM);

  g.weaponL.at(pm);
  // Pear-shaped soundbox back shell (warm deep wood)
  g.weaponL.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.96 });
  lathe(g.weaponL, [
    [0.030, 0.020, -0.27],
    [0.115, 0.045, -0.235],
    [0.165, 0.056, -0.14],
    [0.172, 0.056, -0.03],
    [0.130, 0.048, 0.08],
    [0.066, 0.036, 0.18],
    [0.034, 0.028, 0.25],
  ], { seg: 10, z: -0.012, caps: true, c0: P.woodDeep, c1: P.woodDark });
  // Slender neck + curved scroll pegbox
  tube(g.weaponL, [[0, 0.23, 0], [0, 0.50, 0.004]], [0.029, 0.023], { seg: 6, caps: true, c0: P.woodDeep, c1: P.woodDark });
  tube(g.weaponL, [[0, 0.49, 0.004], [0, 0.56, -0.03], [0, 0.63, -0.10], [0, 0.645, -0.15], [0, 0.61, -0.17]], [0.025, 0.026, 0.024, 0.018, 0.008], { seg: 5, caps: true, c0: P.woodDeep, c1: P.woodDark });
  // 4 alternating wooden tuning pegs (琴轸)
  g.weaponL.color(P.wood);
  for (const [py, pz, ps] of [[0.55, -0.025, 1], [0.59, -0.062, -1], [0.615, -0.092, 1], [0.635, -0.125, -1]]) {
    tube(g.weaponL, [[ps * 0.02, py, pz], [ps * 0.085, py + 0.006, pz], [ps * 0.10, py + 0.008, pz]], [0.012, 0.016, 0.010], { seg: 4, caps: true, c0: P.woodShade, c1: P.wood });
  }
  // Warm light-wood front soundboard plate
  const sbProf = [[-0.262, 0.03], [-0.228, 0.108], [-0.14, 0.157], [-0.03, 0.164], [0.08, 0.122], [0.18, 0.06], [0.245, 0.03]];
  const sbPoly = [];
  for (const [py, px] of sbProf) sbPoly.push([px, py]);
  for (let i = sbProf.length - 1; i >= 0; i--) sbPoly.push([-sbProf[i][1], sbProf[i][0]]);
  g.weaponL.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color(P.wood);
  extrude(g.weaponL, sbPoly, 0.024, { bevel: 0.006, m: M.chain(pm, M.translate(0, 0, 0.030)), sideColor: P.woodShade, capColor: P.wood });
  // A dark binding and lighter rim frame the pear-shaped soundboard.
  g.weaponL.at(pm).color(P.woodDark);
  const boardRim=sbPoly.map(([x,y])=>[x*1.02,y,.030]);
  tube(g.weaponL,[...boardRim,boardRim[0]],.011,{seg:4,caps:false,c0:P.woodDeep,c1:P.woodDark});
  // Crimson guard-plate + gold crescent inlay + dark bridge + 5 frets (品柱)
  g.weaponL.style({ mat: MAT.leather, team: 0, line: 0, ao: 1.0 }).color(P.cloak);
  extrude(g.weaponL, [[-0.085, 0.05], [0.085, 0.05], [0.10, -0.03], [0.06, -0.06], [-0.06, -0.06], [-0.10, -0.03]], 0.007, { m: M.chain(pm, M.translate(0, -0.06, 0.044)) });
  g.weaponL.style({ mat: MAT.metal, team: 0, line: 0, ao: 1.0 }).color(P.gold, 0.22);
  const cres = [];
  for (let i = 0; i <= 6; i++) { const a = Math.PI * (0.15 + 0.7 * i / 6); cres.push([Math.cos(a) * 0.05, -Math.sin(a) * 0.05 + 0.03]); }
  for (let i = 6; i >= 0; i--) { const a = Math.PI * (0.15 + 0.7 * i / 6); cres.push([Math.cos(a) * 0.05, -Math.sin(a) * 0.026 + 0.036]); }
  extrude(g.weaponL, cres, 0.005, { m: M.chain(pm, M.translate(0, -0.075, 0.050)) });
  g.weaponL.at(pm).style({ mat: MAT.leather, team: 0, line: 0, ao: 1.0 }).color(P.woodDeep)
    .box(0.10, 0.022, 0.018, 0, -0.17, 0.05);
  g.weaponL.color(P.wood);
  for (const fy of [0.12, 0.20, 0.28, 0.36, 0.44]) {
    g.weaponL.box(fy < 0.22 ? 0.07 : 0.05, 0.012, 0.012, 0, fy, fy < 0.22 ? 0.046 : 0.030);
  }
  // 4 glowing bright-gold pipa strings (MAT.crystal, line: 0)
  g.weaponL.style({ mat: MAT.crystal, team: 0, line: 0, ao: 1.0 }).color(P.string, 0.42);
  for (const sx of [-0.027, -0.009, 0.009, 0.027]) {
    tube(g.weaponL, [[sx, -0.17, 0.062], [sx * 0.9, 0.10, 0.056], [sx * 0.7, 0.49, 0.036]], 0.0052, { seg: 3, caps: true });
  }
  g.weaponL.at(null);

  for(const side of [-1,1])
    shoulderMantle(side<0?g.armL:g.armR,side*s.shoulderX,1.377,.121,.071,P.gold,10);
  return finalizeHero('mage', g, s, {
    attack: 'pipa', armBase: MAGE_CRADLE_POSE.armR[0], armLBase: MAGE_CRADLE_POSE.armL[0], elbowBase: 0.62,
    weapon: 'pipa', cradlePipa: true,
  }, team);
}

function geoDoubleQuad(geo, a, b, c, d, ca, cb) {
  geo.tri(a, b, c, null, null, null, ca, cb, cb);
  geo.tri(a, c, d, null, null, null, ca, cb, ca);
  geo.tri(a, c, b, null, null, null, ca, cb, cb);
  geo.tri(a, d, c, null, null, null, ca, ca, cb);
}

/** Closed elliptical torus band helper (for hair ties, jade thumb ring, scarf collar, dagger pommel ring). */
function torusBand(geo, rx, rz, rMinor, { seg = 10, tubeSeg = 5, m = null, c0 = null, c1 = null } = {}) {
  const prevM = geo.m;
  if (m) geo.at(m);
  const pts = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * TAU;
    pts.push([Math.cos(a) * rx, 0, Math.sin(a) * rz]);
  }
  tube(geo, pts, rMinor, { seg: tubeSeg, caps: false, c0, c1 });
  if (m) geo.at(prevM);
  return geo;
}

/** Build Li Guang (marksman, orig fengling CU @1161820): Han black-lacquer cap + dual striped pheasant feathers + ape-arms + left lamellar/iron pauldron + right-hip quiver + jade thumb ring + black-lacquer recurve horn bow & dynamic bow limbs/string/arrow. */
function marksman(team) {
  const s = HERO_SPECS.marksman, g = newHeroGroups(), P = MARKSMAN_PALETTE;
  const B = MARKSMAN_BOW_SPEC;
  const wristY = s.wristY ?? 0.76;

  // ---- 1. Legs: slate-grey trousers + dark leather frontier boots grounded at y=0 + beige cloth leg wraps ----
  for (const side of [-1, 1]) {
    const x = side * s.hipX;
    const thigh = side < 0 ? g.thighL : g.thighR;
    const shin = side < 0 ? g.shinL : g.shinR;
    thigh.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.92 }).color(P.pants);
    lathe(thigh, [
      [0.084, s.kneeY - 0.01], [0.095, s.kneeY + 0.10],
      [0.108, s.hipY - 0.12], [0.112, s.hipY + 0.04],
    ], { seg: 10, x, caps: true, c0: P.pantsDark, c1: P.pants });

    // Grounded leather frontier boot (y = 0 .. 0.30) + beige puttee leg wrap (y = 0.28 .. 0.46)
    shin.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.94 }).color(P.leatherDark);
    lathe(shin, [
      [0.072, 0.00], [0.078, 0.05], [0.074, 0.13], [0.082, 0.23], [0.088, 0.30],
    ], { seg: 9, x, caps: true, c0: P.leatherDark, c1: P.leather });
    // Boot toe box sitting cleanly on y = 0
    shin.at(M.pivot([x,0,0],M.rotY((side<0 ? -6 : 27)*DEG)));
    bevel(shin, 0.138, 0.075, 0.21, 0.022, x, 0.00, 0.065);
    shin.at(null);
    // Beige cloth calf wrap (原版 wrap #b9ae92 / wrapDark #857b62) + leather tie strap
    shin.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.98 }).color(P.wrap);
    lathe(shin, [
      [0.084, 0.28], [0.089, 0.34], [0.091, 0.42], [0.085, 0.46],
    ], { seg: 10, x, caps: true, c0: P.wrapDark, c1: P.wrap });
    shin.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color(P.leatherDark);
    torusBand(shin, 0.093, 0.093, 0.009, { seg: 9, tubeSeg: 4, m: M.chain(M.translate(x, 0.37, 0), M.rotX(12 * DEG)) });
  }

  // ---- 2. Hips: teal-cyan Han military tunic skirt + right-back leather quiver (7 white-fletched arrows) + left-hip ring-pommel Han knife ----
  g.hips.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.92 }).color(P.robe);
  lathe(g.hips, [
    [0.20, 0.19, 0.50], [0.196, 0.182, 0.62], [0.182, 0.162, 0.78], [0.172, 0.142, 0.92],
  ], { seg: 14, caps: true, c0: P.robeDark, c1: P.robe });
  g.hips.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 }).color(P.robeDark);
  lathe(g.hips, [
    [0.206, 0.196, 0.49], [0.210, 0.200, 0.525], [0.202, 0.190, 0.56],
  ], { seg: 14, caps: false, c0: P.pantsDark, c1: P.robeDark });

  // Right-back hip leather quiver (右腰后皮箭箙, +X = right in local space; orig CU @1161820)
  const qm = M.chain(M.translate(0.245, 0.86, -0.10), M.rotX(-32 * DEG), M.rotZ(-26 * DEG));
  g.hips.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.96 }).color(P.leather).at(qm);
  lathe(g.hips, [
    [0.035, 0.030, -0.34], [0.060, 0.050, -0.28], [0.078, 0.060, 0.12], [0.086, 0.066, 0.20],
  ], { seg: 9, caps: true, c0: P.leatherDark, c1: P.leather });
  g.hips.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass);
  torusBand(g.hips, 0.088, 0.068, 0.011, { seg: 9, tubeSeg: 4, m: M.mul(qm, M.translate(0, 0.19, 0)) });
  torusBand(g.hips, 0.072, 0.058, 0.009, { seg: 9, tubeSeg: 4, m: M.mul(qm, M.translate(0, -0.20, 0)) });
  // 7 white-fletched arrows with localized team bands protruding from quiver
  for (let i = 0; i < 7; i++) {
    const ax = lerp(-0.052, 0.052, i / 6), az = (i % 2) ? 0.018 : -0.016, topY = 0.43 + (i % 3) * 0.024;
    g.hips.at(qm).style({ mat: MAT.leather, team: 0, line: 0.7, ao: 1.0 }).color(P.shaft);
    tube(g.hips, [[ax, 0.10, az], [ax * 1.18, topY, az]], 0.007, { seg: 4, caps: true });
    g.hips.style({ mat: MAT.cloth, team: 0.95, line: 0.7, ao: 1.0 }).color('#ffffff');
    tube(g.hips, [[ax * 1.16, topY - 0.20, az], [ax * 1.18, topY - 0.155, az]], 0.012, { seg: 5, caps: false });
    g.hips.style({ mat: MAT.fur, team: 0, line: 0, ao: 1.0 }).color(P.feather);
    const fm = M.mul(qm, M.chain(M.translate(ax * 1.18, topY - 0.07, az), M.rotY((60 + i * 24) * DEG)));
    extrude(g.hips, [[-0.036, -0.085], [0.036, -0.085], [0.040, 0.06], [0, 0.09], [-0.040, 0.06]], 0.006, { m: fm });
  }
  g.hips.at(null);

  // Left-hip Han ring-pommel waist knife (左腰佩环首刀, -X = left)
  const km = M.chain(M.translate(-0.20, 0.90, 0.02), M.rotX(64 * DEG), M.rotZ(14 * DEG));
  g.hips.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.96 }).color(P.lacquer).at(km);
  tube(g.hips, [[0, 0, -0.04], [0, 0, 0.42], [0, -0.01, 0.48]], [0.022, 0.024, 0.011], { seg: 5, scaleY: 0.55, caps: true, c0: P.lacquerDark, c1: P.lacquer });
  g.hips.color(P.leatherDark);
  tube(g.hips, [[0, 0, -0.05], [0, 0, -0.20]], 0.016, { seg: 5, caps: true });
  g.hips.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.iron);
  torusBand(g.hips, 0.034, 0.034, 0.009, { seg: 7, tubeSeg: 4, m: M.mul(km, M.chain(M.translate(0, 0, -0.235), M.rotX(90 * DEG))) });
  g.hips.at(null);

  // ---- 3. Torso: teal-cyan Han robe + tanned-leather lamellar cuirass + dark-iron scale breastplate + crossed straps + brass buckle ----
  g.torso.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.92 }).color(P.robe);
  lathe(g.torso, [
    [0.172, 0.140, 0.84], [0.174, 0.138, 0.92], [0.154, 0.120, 1.00],
    [0.175, 0.132, 1.10], [0.218, 0.154, 1.21], [0.222, 0.144, 1.32],
    [0.142, 0.110, 1.385], [0.076, 0.070, 1.43],
  ], { seg: 14, caps: true, c0: P.robeDark, c1: P.robe });
  // Crossed dark robe lapel collar
  g.torso.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 }).color(P.robeDark);
  tube(g.torso, [[-0.07, 1.44, 0.05], [-0.04, 1.385, 0.118], [0.02, 1.325, 0.138]], 0.022, { seg: 5, scaleY: 0.45, caps: true });
  tube(g.torso, [[0.07, 1.44, 0.05], [0.045, 1.395, 0.112]], 0.020, { seg: 5, scaleY: 0.45, caps: true });
  // Layered tanned-leather light lamellar cuirass (复用 r22 scallopArmor 原语!)
  g.torso.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.95 });
  scallopArmor(g.torso, { yTop: 1.34, yBot: 1.19, topRx: 0.236, topRz: 0.168, botRx: 0.214, botRz: 0.158, n: 10, groove: 0.008, lip: 0.008, scallop: 0.009, cTop: P.leatherLight, cBot: P.leatherDark });
  scallopArmor(g.torso, { yTop: 1.20, yBot: 1.04, topRx: 0.208, topRz: 0.154, botRx: 0.184, botRz: 0.142, n: 10, groove: 0.008, lip: 0.008, scallop: 0.009, cTop: P.leather, cBot: P.leatherDark });
  // Dark iron scale front chest plate (暗铁鳞片护心甲, MAT.metal)
  g.torso.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 });
  scallopArmor(g.torso, { yTop: 1.31, yBot: 1.16, topRx: 0.238, topRz: 0.180, botRx: 0.215, botRz: 0.172, n: 5, a0: 55 * DEG, a1: 125 * DEG, groove: 0.008, lip: 0.010, scallop: 0.011, cTop: P.ironLight, cBot: P.iron });
  // Crossed leather chest straps + central brass boss
  g.torso.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color(P.leatherDark);
  for (const side of [-1, 1]) {
    tube(g.torso, [
      [side * 0.20, 1.37, 0.07], [side * 0.08, 1.26, 0.176],
      [-side * 0.08, 1.12, 0.170], [-side * 0.18, 1.04, 0.08],
    ], 0.022, { seg: 5, scaleY: 0.48, caps: true, c0: P.leatherDark, c1: P.leather });
  }
  g.torso.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass)
    .sphere(0.034, 0.034, 0.018, 0, 1.19, 0.186, 8, 5);
  // Leather waist belt + brass buckle
  g.torso.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.96 }).color(P.leatherDark);
  lathe(g.torso, [
    [0.180, 0.148, 0.93], [0.188, 0.154, 0.945], [0.170, 0.138, 1.00], [0.162, 0.132, 1.015],
  ], { seg: 14, caps: true, c0: P.leatherDark, c1: P.leather });
  g.torso.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass);
  extrude(g.torso, [[-0.052, 0.014], [0.032, 0.024], [0.058, 0], [0.032, -0.024], [-0.052, -0.014]], 0.020, { bevel: 0.005, m: M.translate(0, 0.97, 0.152) });
  // Subtle light fur/lining collar edge around back-neck (复用 r22 furRing 原语, MAT.fur)
  furRing(g.torso, { rx: 0.135, rz: 0.125, rMinor: 0.028, rY: 0.025, tufts: 8, x: 0, y: 1.43, z: -0.02, tiltX: 10 * DEG, c0: P.lining, c1: P.liningShade, a0: Math.PI * 0.95, a1: Math.PI * 2.05 });

  // ---- 4. Ape-Arms (+0.08 reach: shoulderY 1.37 -> elbowY 1.05 -> wristY 0.76 -> handY 0.67) + ASYMMETRIC LEFT PAULDRON + RIGHT JADE THUMB RING ----
  // Asymmetric LEFT shoulder layered leather + iron scale pauldron ONLY on armL (-X = left!)
  const pLTopM = M.chain(M.translate(-s.shoulderX - 0.02, s.shoulderY + 0.04, 0), M.rotZ(22 * DEG));
  g.armL.at(pLTopM).style({ mat: MAT.leather, team: 0, line: 1, ao: 0.96 });
  scallopArmor(g.armL, { yTop: 0.075, yBot: -0.065, topRx: 0.105, topRz: 0.11, botRx: 0.150, botRz: 0.152, n: 6, a0: Math.PI * 0.45, a1: Math.PI * 1.65, groove: 0.008, lip: 0.009, scallop: 0.010, cTop: P.leatherLight, cBot: P.leatherDark, doubleSided: true });
  const pLMidM = M.chain(M.translate(-s.shoulderX - 0.055, s.shoulderY - 0.07, 0), M.rotZ(40 * DEG));
  g.armL.at(pLMidM).style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 });
  scallopArmor(g.armL, { yTop: 0.058, yBot: -0.055, topRx: 0.092, topRz: 0.098, botRx: 0.124, botRz: 0.128, n: 6, a0: Math.PI * 0.45, a1: Math.PI * 1.65, groove: 0.007, lip: 0.008, scallop: 0.009, cTop: P.ironLight, cBot: P.iron, doubleSided: true });
  g.armL.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass);
  torusBand(g.armL, 0.124, 0.128, 0.010, { seg: 9, tubeSeg: 4, m: M.mul(pLMidM, M.translate(0, -0.02, 0)) });
  g.armL.at(null);

  for (const side of [-1, 1]) {
    const x = side * s.shoulderX;
    const arm = side < 0 ? g.armL : g.armR;
    const fore = side < 0 ? g.foreL : g.foreR;
    // Upper arm sleeve (teal-cyan) + localized team armband
    arm.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.94 }).color(P.robe)
      .sphere(0.082, 0.080, 0.082, x, s.shoulderY, 0, 8, 5);
    lathe(arm, [
      [0.064, s.elbowY], [0.071, (s.elbowY + s.shoulderY) * 0.5], [0.077, s.shoulderY],
    ], { seg: 9, x, caps: true, c0: P.robeDark, c1: P.robe });
    arm.style({ mat: MAT.cloth, team: 0.95, line: 1, ao: 1.0 }).color('#ffffff');
    lathe(arm, [
      [0.072, s.elbowY + 0.075], [0.077, s.elbowY + 0.10], [0.072, s.elbowY + 0.125],
    ], { seg: 9, x, caps: false });

    // Forearm sleeve + asymmetric archer bracer (left bow-arm tall 0.24 vs right draw-arm short 0.10)
    fore.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.94 }).color(P.robe)
      .sphere(0.064, 0.064, 0.064, x, s.elbowY, 0, 8, 5);
    lathe(fore, [
      [0.052, wristY], [0.056, (wristY + s.elbowY) * 0.5], [0.061, s.elbowY],
    ], { seg: 9, x, caps: true, c0: P.robeDark, c1: P.robe });
    const bracerH = side < 0 ? 0.24 : 0.10;
    fore.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.96 }).color(P.leather);
    lathe(fore, [
      [0.058, wristY - 0.01], [0.070, wristY + 0.02], [0.074, wristY + bracerH], [0.062, wristY + bracerH + 0.014],
    ], { seg: 9, x, caps: true, c0: P.leatherDark, c1: P.leather });
    if (side < 0) {
      fore.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass);
      torusBand(fore, 0.076, 0.076, 0.008, { seg: 9, tubeSeg: 4, m: M.translate(x, wristY + 0.12, 0) });
    }
    // Sculpted skin hand at s.handY (0.67)
    fore.style({ mat: MAT.skin, team: 0, line: 1, ao: 0.96 }).color(P.skin)
      .sphere(0.052, 0.058, 0.050, x, s.handY, 0.02, 7, 5);
  }
  // Right-hand thumb white jade archer's ring (右手拇指白玉扳指, MAT.crystal #e6efe0)
  g.foreR.style({ mat: MAT.crystal, team: 0, line: 0.7, ao: 1.0 }).color(P.jade, 0.14);
  torusBand(g.foreR, 0.020, 0.020, 0.009, {
    seg: 8, tubeSeg: 4,
    m: M.chain(M.translate(s.shoulderX - 0.015, s.handY + 0.018, 0.052), M.rotX(70 * DEG), M.rotZ(20 * DEG)),
  });

  // ---- 5. Head: weathered frontier general with frosted sideburns + goatee/mustache + black-lacquer Han cap + dual tiger-striped 0.60 pheasant feathers (NO bun, NO single white feather, NO bright gold headband!) ----
  buildHead(g.head, s, {
    skin: P.skin, jawTaper: 1.04, noseScale: 1.0,
    eyeW: s.headRx * 0.27, eyeH: 0.034, slant: 6 * DEG, browTilt: 14 * DEG,
    iris: '#2a1c14', brow: P.hair, lip: '#9a5b48', mouthW: 0.95, smile: -0.15, open: 0,
  });
  const hy = s.headBaseY + s.headH * 0.52;
  // Dark iron-grey hair cap (MAT.fur)
  g.head.style({ mat: MAT.fur, team: 0, line: 1, ao: 0.96 }).color(P.hair)
    .sphere(s.headRx + 0.022, s.headH * 0.51, s.headRz + 0.022, 0, hy + 0.022, -0.022, 12, 6, 0, 0.44);
  // Frosted grey sideburns on both temples (鬓角微霜: hairHi #6a6a70 -> hair #2a2a2e)
  g.head.style({ mat: MAT.fur, team: 0, line: 0.7, ao: 1.0 }).color(P.hairHi);
  for (const side of [-1, 1]) {
    tube(g.head, [
      [side * s.headRx * 0.93, hy + 0.075, s.headRz * 0.22],
      [side * s.headRx * 0.97, hy + 0.005, s.headRz * 0.26],
      [side * s.headRx * 0.91, hy - 0.065, s.headRz * 0.31],
    ], [0.022, 0.020, 0.008], { seg: 5, scaleX: 0.52, caps: true, c0: P.hairHi, c1: P.hair });
  }
  // Short chin goatee + small curled mustache (短颌须与小八字胡)
  g.head.style({ mat: MAT.fur, team: 0, line: 0.7, ao: 0.98 }).color(P.hair);
  tube(g.head, [
    [0, s.headBaseY + 0.055, s.headRz * 0.86],
    [0, s.headBaseY + 0.005, s.headRz * 0.88],
    [0, s.headBaseY - 0.042, s.headRz * 0.84],
  ], [0.032, 0.026, 0.008], { seg: 5, caps: true, c0: P.hair, c1: P.hairHi });
  for (const side of [-1, 1]) {
    tube(g.head, [
      [0, s.headBaseY + s.headH * 0.285, s.headRz * 0.93],
      [side * 0.042, s.headBaseY + s.headH * 0.275, s.headRz * 0.90],
      [side * 0.076, s.headBaseY + s.headH * 0.245, s.headRz * 0.80],
    ], [0.013, 0.011, 0.006], { seg: 4, caps: true, c0: P.hair, c1: P.hairHi });
  }
  // Han black-lacquer military cap (汉代漆黑武冠: brow band + angled crown + twin brass rivets)
  g.head.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.96 }).color(P.cap);
  lathe(g.head, [
    [s.headRx + 0.014, s.headRz + 0.016, hy + 0.115],
    [s.headRx + 0.020, s.headRz + 0.022, hy + 0.145],
    [s.headRx + 0.016, s.headRz + 0.018, hy + 0.175],
  ], { seg: 14, caps: false, c0: P.cap, c1: P.capHi });
  const capM = M.chain(M.translate(0, hy + 0.18, -0.095), M.rotX(-24 * DEG));
  g.head.at(capM).style({ mat: MAT.leather, team: 0, line: 1, ao: 0.98 }).color(P.cap);
  lathe(g.head, [
    [0.108, 0.108, -0.055], [0.105, 0.108, 0.04], [0.084, 0.094, 0.105],
    [0.050, 0.058, 0.148], [0.020, 0.020, 0.162],
  ], { seg: 10, caps: true, c0: P.cap, c1: P.capHi });
  g.head.at(null).style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass);
  for (const side of [-1, 1]) {
    g.head.sphere(0.022, 0.022, 0.014, side * 0.128, hy + 0.21, -0.058, 6, 4);
  }
  // Dual 0.60-long tiger-striped pheasant tail feathers (双根 0.60 长虎斑鹖尾羽: #a07242 / #2a1c12 striped gradient!)
  for (const side of [-1, 1]) {
    const fPt = u => {
      const u2 = u * u;
      return [
        side * (0.075 + 0.60 * (0.20 * u + 0.10 * u2)),
        hy + 0.245 + 0.60 * (0.64 * u - 0.34 * u2),
        -0.125 - 0.60 * (0.50 * u + 0.46 * u2),
      ];
    };
    const fRad = u => 0.012 + 0.038 * Math.pow(Math.sin(Math.PI * 0.86 * Math.pow(Math.max(0, u), 0.7)), 0.8) * (1 - 0.3 * u);
    // Brass socket at crown base
    g.head.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass);
    tube(g.head, [fPt(-0.05), fPt(0.08)], [0.020, 0.016], { seg: 5, caps: true });
    const featherStart = g.head.count;
    // Tiger-striped vane built in 8 alternating ochre / dark-brown bar segments
    const steps = 8;
    for (let k = 0; k < steps; k++) {
      const u0 = k / steps, u1 = (k + 1) / steps;
      const stripe0 = Math.min(1, (k % 2 === 1 ? 0.72 : 0) + Math.max(0, u0 - 0.66) * 2.5);
      const stripe1 = Math.min(1, ((k + 1) % 2 === 1 ? 0.72 : 0) + Math.max(0, u1 - 0.66) * 2.5);
      g.head.style({ mat: MAT.fur, team: 0, line: 0.85, ao: 1.0 });
      tube(g.head, [fPt(u0), fPt((u0 + u1) * 0.5), fPt(u1)], [
        fRad(u0), fRad((u0 + u1) * 0.5), k === steps - 1 ? 0.005 : fRad(u1),
      ], {
        seg: 5, scaleY: 0.28, caps: k === steps - 1,
        c0: lerpCol(P.pheasant, P.pheasantTip, stripe0),
        c1: lerpCol(P.pheasant, P.pheasantTip, stripe1),
      });
    }
    // Fine bone-white central quill (line: 0)
    const quillPts = [];
    for (let k = 0; k <= 7; k++) quillPts.push(fPt(k / 8));
    g.head.style({ mat: MAT.fur, team: 0, line: 0, ao: 1.0 }).color(P.bone);
    tube(g.head, quillPts, t => 0.006 * (1 - t * 0.6), { seg: 4, caps: false, c0: P.bone, c1: P.pheasant });
    markCloth(g.head, featherStart, attachment('head', [fPt(0),fPt(.5),fPt(1)], 16,.8,3,26,.8));
  }

  // ---- 6. Split short frontier cloak across cape0 / cape1 / cape2 (双分短披风: teal-cyan outer + cream lining + team hem, 复用 ribbonStrip) ----
  const cloakPath = side => [
    [side * 0.13, 1.36, -0.19],
    [side * 0.185, 1.14, -0.27],
    [side * 0.215, 0.92, -0.32],
    [side * 0.235, 0.70, -0.35],
  ];
  const capeSegs = [g.cape0, g.cape1, g.cape2];
  for (const side of [-1, 1]) {
    const pts = cloakPath(side);
    const right = attachment('torso', pts, 4,.91,8,70,2.4,CAPES.marksman.spheres);
    for (let k = 0; k < 3; k++) {
      const p0 = pts[k], p1 = pts[k + 1];
      const mid = [lerp(p0[0], p1[0], 0.5), lerp(p0[1], p1[1], 0.5), lerp(p0[2], p1[2], 0.5)];
      const w0 = lerp(0.13, 0.17, k / 3), w1 = lerp(0.13, 0.17, (k + 1) / 3);
      const geo = capeSegs[k];
      const panelStart = geo.count;
      // Outer teal-cyan cloak face
      geo.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.94 });
      ribbonStrip(geo, [
        [p0[0], p0[1], p0[2] - 0.008], [mid[0], mid[1], mid[2] - 0.008], [p1[0], p1[1], p1[2] - 0.008],
      ], [w0, (w0 + w1) * 0.5, w1], { thick: 0.012, bowZ: -0.028, c0: P.robe, c1: P.robeDark });
      // Cream-beige inner lining (plus team accent hem on cape2)
      if (k < 2) {
        geo.style({ mat: MAT.cloth, team: 0, line: 0.7, ao: 0.96 });
        ribbonStrip(geo, [
          [p0[0], p0[1], p0[2] + 0.006], [p1[0], p1[1], p1[2] + 0.006],
        ], [w0 * 0.94, w1 * 0.94], { thick: 0.008, bowZ: -0.022, c0: P.lining, c1: P.liningShade });
      } else {
        const splitPt = [lerp(p0[0], p1[0], 0.60), lerp(p0[1], p1[1], 0.60), lerp(p0[2], p1[2], 0.60) + 0.006];
        geo.style({ mat: MAT.cloth, team: 0, line: 0.7, ao: 0.96 });
        ribbonStrip(geo, [[p0[0], p0[1], p0[2] + 0.006], splitPt], [w0 * 0.94, lerp(w0, w1, 0.60) * 0.94], { thick: 0.008, bowZ: -0.022, c0: P.lining, c1: P.liningShade });
        geo.style({ mat: MAT.cloth, team: 0.95, line: 0.9, ao: 1.0 }).color('#ffffff');
        ribbonStrip(geo, [splitPt, [p1[0], p1[1], p1[2] + 0.006]], [lerp(w0, w1, 0.60), w1], { thick: 0.014, bowZ: -0.025 });
      }
      if (side > 0) markCloth(geo, panelStart, right);
    }
  }

  // ---- 7. Black-Lacquer Recurve Horn Bow (黑漆反曲角弓: vermilion silk grip in weaponL + dynamic limbs/string/arrow in extras) ----
  const bx = -s.shoulderX, by = s.handY, bz = 0.04;
  // Vermilion silk-wrapped grip in g.weaponL (aligned with orig CU @1161820)
  const bowBaseM = M.translate(bx, by, bz);
  g.weaponL.at(bowBaseM).style({ mat: MAT.cloth, team: 0, line: 1, ao: 1.0 }).color(P.silk);
  tube(g.weaponL, [[0, -0.04, -0.12], [0, -0.045, 0], [0, -0.04, 0.12]], [0.026, 0.032, 0.026], { seg: 6, caps: true, c0: P.silk, c1: '#6a1b14' });
  // Small brass grip end collars on weaponL
  g.weaponL.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.brass);
  for (const sgn of [-1, 1]) {
    tube(g.weaponL, [[0, -0.04, sgn * 0.105], [0, -0.04, sgn * 0.128]], 0.028, { seg: 6, caps: true });
  }
  g.weaponL.at(null);

  // Dynamic recurve bow limbs (bowUp / bowDn), split bowstring halves (bowStrUp / bowStrDn), and nocked arrow (arrow) in model.extras
  const extras = {
    bowUp: new Geo(),
    bowDn: new Geo(),
    bowStrUp: new Geo(),
    bowStrDn: new Geo(),
    arrow: new Geo(),
  };
  const curveY = u => -0.04 - .075*Math.sin(Math.PI*u)**2 + (B.string + 0.04) * (u * u * 0.7 + 0.3 * Math.pow(u, 4));
  for (const sgn of [1, -1]) {
    const limbGeo = sgn > 0 ? extras.bowUp : extras.bowDn;
    const limbPts = [], limbRads = [];
    for (let k = 0; k <= 6; k++) {
      const u = k / 6;
      const z = sgn * (0.06 + u * (B.tip - 0.06));
      limbPts.push([0, curveY(u), z]);
      limbRads.push(lerp(.037,.021,u)+.017*Math.sin(Math.PI*u)**2);
    }
    limbGeo.at(bowBaseM).style({ mat: MAT.leather, team: 0, line: 1, ao: 0.96 });
    tube(limbGeo, limbPts, limbRads, { seg: 6, scaleX: 0.78, caps: true, c0: P.lacquer, c1: P.lacquerDark });
    // Ivory bone horn belly inlay (line: 0)
    const bellyPts = [];
    for (let k = 0; k <= 4; k++) {
      const u = lerp(0.24, 0.58, k / 4);
      bellyPts.push([0, curveY(u) + .035, sgn * (0.06 + u * (B.tip - 0.06))]);
    }
    limbGeo.style({ mat: MAT.crystal, team: 0, line: 0, ao: 1.0 }).color(P.bone);
    tube(limbGeo, bellyPts, [0.012, 0.014, 0.014, 0.012, 0.010], { seg: 4, scaleX: 0.62, caps: true, c0: P.bone, c1: '#a8946c' });
    // A brass nock collar travels with the articulated outer limb.
    limbGeo.style({mat:MAT.metal,team:0,line:1}).color(P.brass);
    tube(limbGeo,[.86,.94].map(u=>[0,curveY(u),sgn*lerp(.06,B.tip,u)]),[.03,.026],
      {seg:6,scaleX:.82,c0:P.brassDark,c1:P.brass});
    // Recurved ivory bone siyah tip (象牙骨梢 #e8dcc0, MAT.crystal)
    const tipZ = sgn * B.tip;
    limbGeo.style({ mat: MAT.crystal, team: 0, line: 1, ao: 1.0 }).color(P.bone);
    tube(limbGeo, [
      [0, B.string, tipZ - sgn * 0.03],
      [0, B.string - 0.018, tipZ + sgn * 0.055],
      [0, B.string - 0.075, tipZ + sgn * 0.125],
    ], [0.018, 0.015, 0.009], { seg: 5, scaleX: 0.78, caps: true, c0: P.bone, c1: '#bfb090' });
    limbGeo.at(null);
  }
  // Unit bowstring halves: local unit cylinder from (0,0,0) to (0,1,0) transformed per-frame from bent tip to pulled nock (zero VBO upload!)
  for (const strGeo of [extras.bowStrUp, extras.bowStrDn]) {
    strGeo.style({ mat: MAT.cloth, team: 0, line: 0, ao: 1.0 }).color('#f2ead6');
    tube(strGeo, [[0, 0, 0], [0, 1, 0]], 0.0065, { seg: 4, caps: true });
  }
  // Nocked white-fletched arrow in bow local space (shaft along -Y from nock y=B.string to tip y=-0.78)
  extras.arrow.at(bowBaseM).style({ mat: MAT.leather, team: 0, line: 0.8, ao: 1.0 }).color(P.shaft);
  tube(extras.arrow, [[0, B.string, 0], [0, -0.78, 0]], 0.0095, { seg: 5, caps: true, c0: P.shaft, c1: '#9a7e50' });
  // Steel broadhead arrowhead (emissive glint)
  extras.arrow.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.head, 0.18);
  lathe(extras.arrow, [[0.006, -0.76], [0.030, -0.80], [0.016, -0.86], [0.002, -0.92]], { seg: 4, caps: true, c0: P.head, c1: '#b8d4dc' });
  // Localized team collar on arrow shaft
  extras.arrow.style({ mat: MAT.cloth, team: 0.95, line: 0.7, ao: 1.0 }).color('#ffffff');
  tube(extras.arrow, [[0, 0.04, 0], [0, -0.02, 0]], 0.013, { seg: 5, caps: false });
  // 3 white fletching feathers (line: 0)
  extras.arrow.style({ mat: MAT.fur, team: 0, line: 0, ao: 1.0 }).color(P.feather);
  for (let f = 0; f < 3; f++) {
    const fm = M.mul(bowBaseM, M.chain(M.translate(0, 0.11, 0), M.rotY(f * 120 * DEG)));
    extrude(extras.arrow, [[0, -0.075], [0.042, -0.042], [0.042, 0.052], [0, 0.072]], 0.006, { m: fm });
  }
  extras.arrow.at(null);

  shoulderMantle(g.armL,-.35,1.433,.15,.077,P.brass,7);
  gripFingers(g.weaponL,-s.shoulderX,s.handY-.043,-1,P.skin,1.06);
  return finalizeHero('marksman', g, s, {
    attack: 'shoot', weapon: 'recurve_horn_bow', headgear: 'han_pheasant_cap', quiver: 'right_hip',
    armBase: 0.22, armLBase: -0.10, elbowBase: 0.42,
  }, team, extras);
}

/** Build Jing Ke (assassin, orig yeque VU @1209654): bareheaded topknot + white hair tie & 4 loose hair locks (NO hood/mask!) + lean ink-purple Warring States tunic + diagonal Dukang map scroll tube + unrolling silk map extras + long white-to-ink scarf + asymmetric poisoned cyan-steel reverse-grip main dagger & short plain-steel offhand dagger. */
function assassin(team) {
  const s = HERO_SPECS.assassin, g = newHeroGroups(), P = ASSASSIN_PALETTE;
  const wristY = s.wristY ?? 0.79;

  // ---- 1. Lean Legs: ink-purple fitted trousers + dark leather boots grounded at y=0 + 3 calf wrap bands ----
  for (const side of [-1, 1]) {
    const x = side * s.hipX;
    const thigh = side < 0 ? g.thighL : g.thighR;
    const shin = side < 0 ? g.shinL : g.shinR;
    thigh.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.92 }).color(P.suit);
    lathe(thigh, [
      [0.080, s.kneeY - 0.01], [0.090, s.kneeY + 0.10],
      [0.102, s.hipY - 0.12], [0.106, s.hipY + 0.04],
    ], { seg: 9, x, caps: true, c0: P.suitDark, c1: P.suit });

    shin.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.94 }).color(P.suitDark);
    lathe(shin, [
      [0.064, 0.00], [0.070, 0.05], [0.066, 0.13], [0.076, 0.24], [0.082, 0.32],
    ], { seg: 9, x, caps: true, c0: P.suitDark, c1: P.leather });
    shin.at(M.pivot([x,0,0],M.rotY((side<0 ? -4 : 14)*DEG)));
    bevel(shin, 0.124, 0.068, 0.20, 0.020, x, 0.00, 0.06);
    shin.at(null);
    shin.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 }).color(P.suitHi);
    lathe(shin, [[0.078, 0.31], [0.082, 0.44]], { seg: 9, x, caps: true, c0: P.suit, c1: P.suitHi });
    for (const wy of [0.32, 0.38, 0.43]) {
      torusBand(shin, 0.084, 0.084, 0.009, { seg: 9, tubeSeg: 4, m: M.chain(M.translate(x, wy, 0), M.rotX(14 * DEG)) });
    }
  }

  // ---- 2. Hips: lean tunic skirt + waist sash swallowtail + 3 hidden back-hip throwing knives ----
  g.hips.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.92 }).color(P.suit);
  lathe(g.hips, [
    [0.188, 0.168, 0.62], [0.184, 0.160, 0.72], [0.174, 0.144, 0.84], [0.168, 0.136, 0.94],
  ], { seg: 12, caps: true, c0: P.suitDark, c1: P.suit });
  g.hips.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 }).color(P.suitHi);
  lathe(g.hips, [[0.192, 0.172, 0.61], [0.196, 0.176, 0.635], [0.190, 0.170, 0.66]], { seg: 12, caps: false, c0: P.suit, c1: P.suitHi });
  // Hanging purple waist sash tail on right-back hip (sash #4a3a78 -> sashDark #2c2248, 复用 ribbonStrip)
  g.hips.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.95 });
  const sashStart = g.hips.count;
  const sashPoints = [
    [0.165, 0.93, -0.06], [0.225, 0.72, -0.12], [0.255, 0.50, -0.16], [0.265, 0.32, -0.18],
  ];
  ribbonStrip(g.hips, sashPoints, [0.048, 0.056, 0.064, 0.070], { thick: 0.012, bowZ: -0.014, swallow: 0.095, c0: P.sash, c1: P.sashDark });
  markCloth(g.hips, sashStart, attachment('hips', sashPoints, 5,.9,9,65,1.4));
  // 3 small hidden throwing knives tucked at back waist (z = -0.16)
  for (let i = 0; i < 3; i++) {
    const km = M.chain(M.translate(-0.06 + i * 0.06, 0.96, -0.158), M.rotZ((180 + (i - 1) * 14) * DEG));
    g.hips.at(km).style({ mat: MAT.leather, team: 0, line: 0.7, ao: 1.0 }).color(P.leather);
    tube(g.hips, [[0, -0.02, 0], [0, 0.06, 0]], 0.012, { seg: 4, caps: true });
    g.hips.style({ mat: MAT.metal, team: 0, line: 0.7, ao: 1.0 }).color(P.plain);
    tube(g.hips, [[0, 0.06, 0], [0, 0.11, 0], [0, 0.17, 0]], [0.018, 0.016, 0.004], { seg: 4, scaleX: 0.3, caps: true, c0: P.plain, c1: P.steelDark });
  }
  g.hips.at(null);

  // ---- 3. Torso: lean Warring States tunic + leather strap & bronze buckle + purple team waist sash + white neck scarf collar + DIAGONAL DUKANG MAP SCROLL TUBE ----
  g.torso.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.92 }).color(P.suit);
  lathe(g.torso, [
    [0.172, 0.138, 0.86], [0.168, 0.132, 0.94], [0.145, 0.112, 1.00],
    [0.165, 0.126, 1.10], [0.205, 0.146, 1.21], [0.214, 0.140, 1.33],
    [0.140, 0.108, 1.39], [0.072, 0.068, 1.43],
  ], { seg: 12, caps: true, c0: P.suit, c1: P.suitHi });
  // Crossed lapel collar
  g.torso.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 }).color(P.suitHi);
  tube(g.torso, [[-0.07, 1.435, 0.05], [-0.04, 1.365, 0.12], [0.04, 1.26, 0.144], [0.11, 1.12, 0.124]], 0.022, { seg: 5, scaleY: 0.45, caps: true });
  tube(g.torso, [[0.07, 1.435, 0.05], [0.045, 1.375, 0.114], [0, 1.315, 0.132]], 0.020, { seg: 5, scaleY: 0.45, caps: true });
  // Diagonal leather scroll-carrier chest strap + bronze buckle
  g.torso.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 }).color(P.leather);
  tube(g.torso, [
    [0.185, 1.385, 0.06], [0.07, 1.27, 0.154], [-0.08, 1.12, 0.144], [-0.16, 1.03, 0.07], [-0.17, 1.00, -0.06],
  ], 0.024, { seg: 5, scaleY: 0.46, caps: true, c0: P.leather, c1: P.leatherLight });
  g.torso.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 }).color(P.bronze)
    .at(M.chain(M.translate(0.07, 1.27, 0.162), M.rotZ(-40 * DEG)))
    .box(0.044, 0.032, 0.016, 0, 0, 0).at(null);
  // Dark-purple waist sash + localized team accent stripe (腰带 team:1)
  g.torso.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 }).color(P.sash);
  lathe(g.torso, [
    [0.180, 0.146, 0.90], [0.186, 0.150, 0.92], [0.158, 0.124, 1.02], [0.150, 0.118, 1.04],
  ], { seg: 12, caps: true, c0: P.sashDark, c1: P.sash });
  g.torso.style({ mat: MAT.cloth, team: 0.95, line: 1, ao: 1.0 }).color('#ffffff');
  lathe(g.torso, [
    [0.184, 0.149, 0.952], [0.188, 0.153, 0.968], [0.173, 0.140, 0.990],
  ], { seg: 12, caps: false });
  // Coiled white neck scarf collar (素白颈巾领圈 #ece8de)
  g.torso.style({ mat: MAT.cloth, team: 0, line: 1, ao: 1.0 }).color(P.scarf);
  torusBand(g.torso, 0.130, 0.120, 0.046, {
    seg: 12, tubeSeg: 6,
    m: M.chain(M.translate(0, 1.445, 0), M.rotX(8 * DEG)),
    c0: P.scarf, c1: P.scarfShade,
  });

  // Back-slung Dukang Map Scroll Tube (背后 -52° 斜挎督亢图卷筒: vermilion-brown lacquer + dual bronze caps + team rings)
  const tubeM = M.chain(M.translate(0, 1.18, -0.23), M.rotZ(-52 * DEG));
  g.torso.at(tubeM).style({ mat: MAT.leather, team: 0, line: 1, ao: 0.98 });
  tube(g.torso, [[0, -0.34, 0], [0, 0.34, 0]], 0.050, { seg: 10, caps: true, c0: P.tube, c1: P.tubeDark });
  g.torso.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 });
  for (const ty of [-0.34, 0.34]) {
    tube(g.torso, [[0, ty - 0.032, 0], [0, ty + 0.032, 0]], 0.057, { seg: 10, caps: true, c0: P.bronze, c1: P.bronzeDark });
  }
  tube(g.torso, [[0, 0.37, 0], [0, 0.405, 0]], [0.030, 0.012], { seg: 7, caps: true, c0: P.bronze, c1: P.bronzeDark });
  g.torso.style({ mat: MAT.cloth, team: 0.95, line: 1, ao: 1.0 }).color('#ffffff');
  for (const ty of [-0.14, 0.14]) {
    tube(g.torso, [[0, ty - 0.016, 0], [0, ty + 0.016, 0]], 0.055, { seg: 10, caps: false });
  }
  g.torso.at(null);

  // ---- 4. Lean Arms + Deep-Brown Leather Bracers (team:1 bands) + Skin Hands ----
  for (const side of [-1, 1]) {
    const x = side * s.shoulderX;
    const arm = side < 0 ? g.armL : g.armR;
    const fore = side < 0 ? g.foreL : g.foreR;
    arm.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.94 }).color(P.suit)
      .sphere(0.076, 0.076, 0.076, x, s.shoulderY, 0, 8, 5);
    lathe(arm, [
      [0.058, s.elbowY], [0.066, (s.elbowY + s.shoulderY) * 0.5], [0.072, s.shoulderY],
    ], { seg: 9, x, caps: true, c0: P.suit, c1: P.suitHi });

    fore.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.94 }).color(P.suit)
      .sphere(0.060, 0.060, 0.060, x, s.elbowY, 0, 8, 5);
    lathe(fore, [
      [0.050, wristY], [0.055, (wristY + s.elbowY) * 0.5], [0.058, s.elbowY],
    ], { seg: 9, x, caps: true, c0: P.suit, c1: P.suitHi });
    // Deep-brown leather bracer (#3e2e26 / #6a5040) + localized team band
    fore.style({ mat: MAT.leather, team: 0, line: 1, ao: 0.96 }).color(P.leather);
    lathe(fore, [
      [0.058, wristY - 0.01], [0.066, wristY + 0.02], [0.070, wristY + 0.16], [0.060, wristY + 0.175],
    ], { seg: 9, x, caps: true, c0: P.leather, c1: P.leatherLight });
    fore.style({ mat: MAT.cloth, team: 0.95, line: 1, ao: 1.0 }).color('#ffffff');
    lathe(fore, [
      [0.071, wristY + 0.072], [0.074, wristY + 0.090], [0.071, wristY + 0.108],
    ], { seg: 9, x, caps: false });
    // Sculpted skin hand at s.handY (0.72)
    fore.style({ mat: MAT.skin, team: 0, line: 1, ao: 0.96 }).color(P.skin)
      .sphere(0.050, 0.055, 0.048, x, s.handY, 0.02, 7, 5);
  }

  // ---- 5. Bareheaded Open Face (NO purple hood! NO black face mask!) + Topknot + White Cloth Hair-Tie & Ribbons + 4 Forehead Loose Locks ----
  buildHead(g.head, s, {
    skin: P.skin, jawTaper: 0.98, noseScale: 0.85,
    eyeW: s.headRx * 0.27, eyeH: 0.034, slant: 8 * DEG, browTilt: 16 * DEG,
    iris: '#1e1612', brow: P.hair, lip: '#9a5f50', mouthW: 0.80, smile: -0.20, open: 0,
  });
  const hy = s.headBaseY + s.headH * 0.52;
  // 原版 VU @1209654：荆轲为发髻和额前碎发，不是樊哙 zU 的六束怒发；发套前移盖住发际线。
  g.head.style({ mat: MAT.fur, team: 0, line: 1, ao: 0.96 }).color(P.hair)
    .sphere(s.headRx + 0.030, s.headH * 0.50, s.headRz + 0.035, 0, hy + 0.033, 0.018, 16, 8, 0, 0.45);
  // Sculpted back-top tied hair bun (发髻)
  g.head.style({ mat: MAT.fur, team: 0, line: 1, ao: 0.98 }).color(P.hair)
    .sphere(0.080, 0.075, 0.080, 0, hy + 0.195, -0.165, 8, 5)
    .color(P.hairHi).sphere(0.055, 0.050, 0.055, 0, hy + 0.245, -0.205, 7, 4);
  // 原版 VU @1209654：保留四缕额前/鬓角碎发，加厚根部与前额发量，内侧发梢保持在眼睛上方。
  g.head.style({ mat: MAT.fur, team: 0, line: 0.7, ao: 1.0 }).color(P.hair);
  for (const [lx, len, curlX] of [[-0.105, 0.11, -0.025], [0.115, 0.10, 0.025], [-0.175, 0.19, -0.01], [0.175, 0.17, 0.01]]) {
    const lz = Math.sqrt(Math.max(0.004, s.headRz * s.headRz * (1 - (lx / (s.headRx * 1.15)) ** 2)));
    tube(g.head, [
      [lx, hy + 0.17, lz + 0.012],
      [lx + curlX * 0.6, hy + 0.17 - len * 0.52, lz + 0.035],
      [lx + curlX, hy + 0.17 - len, lz + 0.020],
    ], [0.034, 0.023, 0.008], { seg: 5, scaleX: 0.72, caps: true, c0: P.hair, c1: P.hairHi });
  }
  // White cloth hair-tie ring + twin trailing white hair-tie ribbons (白布束顶发髻)
  g.head.style({ mat: MAT.cloth, team: 0, line: 1, ao: 1.0 }).color(P.scarf);
  torusBand(g.head, 0.074, 0.074, 0.017, {
    seg: 10, tubeSeg: 4,
    m: M.chain(M.translate(0, hy + 0.195, -0.148), M.rotX(50 * DEG)),
    c0: P.scarf, c1: P.scarfShade,
  });
  const tie0 = [[-0.02, hy + 0.185, -0.235], [-0.05, hy + 0.08, -0.285], [-0.08, hy - 0.04, -0.295]];
  const tieStart0 = g.head.count;
  tube(g.head, tie0, [0.022, 0.028, 0.030], { seg: 4, scaleY: 0.28, caps: true, c0: P.scarf, c1: P.scarfShade });
  markCloth(g.head, tieStart0, attachment('head', tie0, 12,.84,5,35,.8));
  const tie1 = [[0.02, hy + 0.185, -0.235], [0.06, hy + 0.10, -0.295], [0.11, hy + 0.01, -0.305]];
  const tieStart1 = g.head.count;
  tube(g.head, tie1, [0.022, 0.028, 0.030], { seg: 4, scaleY: 0.28, caps: true, c0: P.scarf, c1: P.scarfShade });
  markCloth(g.head, tieStart1, attachment('head', tie1, 12,.84,5,35,.8));

  // ---- 6. Asymmetric Long White-to-Ink Scarf across cape0 / cape1 / cape2 (素白渐变蘸墨长巾: 主尾 z=-0.90 + 副尾 z=-0.56, 复用 ribbonStrip) ----
  const cMid1 = lerpCol(P.scarf, P.ink, 0.22);
  const cMid2 = lerpCol(P.scarf, P.ink, 0.65);
  // Main 5-segment long tail (sweeping back to z = -0.90!)
  g.cape0.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.98 });
  ribbonStrip(g.cape0, [[-0.05, 1.42, -0.16], [-0.10, 1.32, -0.42], [-0.12, 1.10, -0.64]], [0.100, 0.138, 0.148], { thick: 0.016, bowZ: -0.024, c0: P.scarf, c1: cMid1 });
  g.cape1.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.96 });
  ribbonStrip(g.cape1, [[-0.12, 1.10, -0.64], [-0.12, 0.84, -0.78], [-0.10, 0.56, -0.86]], [0.148, 0.135, 0.114], { thick: 0.015, bowZ: -0.022, c0: cMid1, c1: cMid2 });
  g.cape2.style({ mat: MAT.cloth, team: 0, line: 1, ao: 0.94 });
  ribbonStrip(g.cape2, [[-0.10, 0.56, -0.86], [-0.08, 0.28, -0.90]], [0.114, 0.088], { thick: 0.014, bowZ: -0.018, swallow: 0.22, c0: cMid2, c1: P.ink });
  // Secondary shorter asymmetric tail on opposite side (white -> ink, z = -0.15..-0.56)
  const secondary = attachment('torso', [[.07,1.42,-.15],[.17,1.06,-.50],[.18,.82,-.56]], 3.4,.92,6,80,3,CAPES.assassin.spheres);
  const start0 = g.cape0.count, start1 = g.cape1.count;
  ribbonStrip(g.cape0, [[0.07, 1.42, -0.15], [0.14, 1.28, -0.36], [0.17, 1.06, -0.50]], [0.080, 0.070, 0.058], { thick: 0.013, bowZ: -0.016, c0: P.scarf, c1: cMid2 });
  ribbonStrip(g.cape1, [[0.17, 1.06, -0.50], [0.18, 0.82, -0.56]], [0.058, 0.048], { thick: 0.012, bowZ: -0.014, swallow: 0.16, c0: cMid2, c1: P.ink });
  markCloth(g.cape0, start0, secondary);
  markCloth(g.cape1, start1, secondary);

  // ---- 7. Asymmetric Twin Daggers: Right Reverse-Grip Poisoned Cyan-Steel Long Main Dagger vs Left Short Plain-Steel Offhand Dagger (NO glowing purple symmetrical twin daggers!) ----
  const buildDagger = (wp, px, bladeLen, bladeW, isMain) => {
    const dm = M.translate(px, s.handY, 0.04);
    wp.at(dm).style({ mat: MAT.leather, team: 0, line: 1, ao: 0.98 });
    tube(wp, [[0, 0, -0.06], [0, 0, 0.10]], [0.020, 0.019], { seg: 6, caps: true, c0: P.leather, c1: P.suitDark });
    // Bronze crossguard
    wp.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 });
    tube(wp, [[0, 0, -0.058], [0, 0, -0.082]], 0.036, { seg: 6, scaleX: 0.62, scaleY: 1.35, caps: true, c0: P.bronze, c1: P.bronzeDark });
    // Main dagger: swept quillons and open ring pommel.
    if (isMain) {
      wp.color(P.bronze);
      tube(wp,[[0,-.079,-.105],[0,-.049,-.074],[0,0,-.065],[0,.045,-.071],[0,.075,-.094]],
        [.008,.014,.022,.014,.008],{seg:5,c0:P.bronzeDark,c1:P.bronze});
      tube(wp,[[0,0,.088],[0,0,.111]], [.022,.018],{seg:5});

      torusBand(wp, 0.036, 0.036, 0.009, { seg: 8, tubeSeg: 4, m: M.mul(dm, M.chain(M.translate(0, 0, 0.138), M.rotZ(90 * DEG))), c0: P.bronze, c1: P.bronzeDark });
    } else {
      wp.color(P.bronze).sphere(0.022, 0.022, 0.024, 0, 0, 0.115, 6, 4);
    }
    // Reverse-grip tapered blade extending backward along -Z (z = -0.08 .. -0.08 - bladeLen)
    const bPts = [], bRads = [];
    for (let k = 0; k <= 6; k++) {
      const u = k / 6;
      const halfH = Math.max(0.005, bladeW * 0.5 * Math.pow(Math.sin(Math.PI * (0.22 + u * 0.78)), 0.7));
      // Splay the two tips away from the thighs while preserving the grip.
      bPts.push([Math.sign(px)*u*u*bladeLen*.28, -.025*u*u, -0.08 - u * bladeLen]);
      bRads.push(halfH);
    }
    wp.style({ mat: MAT.metal, team: 0, line: 1, ao: 1.0 });
    tube(wp, bPts, bRads, { seg: 4, scaleX: 0.26, caps: true, c0: isMain ? P.steel : P.plain, c1: P.steelDark });
    if (isMain) {
      // Cold-white poisoned bright cutting edge (#d8f4f2, glow 0.25, MAT.crystal, line: 0)
      const ePts = bPts.slice(1).map((p, idx) => [p[0], p[1] - bRads[idx + 1] * 0.92, p[2]]);
      wp.style({ mat: MAT.crystal, team: 0, line: 0, ao: 1.0 }).color(P.edge, 0.25);
      tube(wp, ePts, 0.0055, { seg: 3, caps: true });
    }
    wp.at(null);
  };
  // Right hand: broad poisoned cyan-steel blade, with the original reverse-grip reach.
  buildDagger(g.weaponR, s.shoulderX, 0.42, 0.12, true);
  // Left hand: short plain-steel offhand dagger (blade 0.28, width 0.06)
  buildDagger(g.weaponL, -s.shoulderX, 0.28, 0.06, false);

  // ---- 8. Dynamic Unrolling Dukang Map Scroll (extras: furlTop + 5 progressive silk furlRow0..4 + furlBot, orig VU @1209654) ----
  const { rows: FURL_ROWS, span: FURL_SPAN } = ASSASSIN_SCROLL_SPEC;
  const scrollPt = (u, v, dz = 0) => [
    lerp(-0.20, 0.20, u),
    -v * FURL_SPAN,
    0.05 + 0.30 * Math.sin(v * Math.PI * 0.55) + dz,
  ];
  const extras = { furlTop: new Geo(), furlBot: new Geo() };
  // Top lacquer roller bar
  extras.furlTop.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 });
  tube(extras.furlTop, [[-0.22, 0, 0.03], [0.22, 0, 0.03]], 0.020, { seg: 6, caps: true, c0: P.tube, c1: P.tubeDark });
  // 5 progressive unrolling ancient silk map panels with ink mountain/river map strokes
  const cSilk0 = hex(P.silk), cSilk1 = hex(P.silkShade);
  for (let r = 0; r < FURL_ROWS; r++) {
    const geo = new Geo();
    const v0 = r / FURL_ROWS, v1 = (r + 1) / FURL_ROWS;
    const pTop = scrollPt(0.5, v0), pBot = scrollPt(0.5, v1);
    const col0 = lerpCol(cSilk0, cSilk1, v0), col1 = lerpCol(cSilk0, cSilk1, v1);
    geo.style({ mat: MAT.cloth, team: 0, line: 0.85, ao: 1.0 });
    // Local panel relative to row anchor pBot so row collapse cleanly stacks along the scroll curve
    const rel = p => [p[0] - pBot[0], p[1] - pBot[1], p[2] - pBot[2]];
    for (let u = 0; u < 2; u++) {
      const a0 = rel(scrollPt(u / 2, v0)), a1 = rel(scrollPt((u + 1) / 2, v0));
      const b0 = rel(scrollPt(u / 2, v1)), b1 = rel(scrollPt((u + 1) / 2, v1));
      geoDoubleQuad(geo, a0, b0, b1, a1, col0, col1);
    }
    // Ink map contours drawn on rows 1 & 2 (古绢图卷绘墨线 #1a1626)
    if (r === 1 || r === 2) {
      const vBase = r === 1 ? 0.30 : 0.52, amp = r === 1 ? 0.055 : 0.038;
      const inkPts = [];
      for (let k = 0; k <= 6; k++) {
        const u = 0.10 + (k / 6) * 0.80;
        const vv = clamp(vBase - amp * Math.abs(Math.sin(k * 1.7)), v0 + 0.01, v1 - 0.01);
        inkPts.push(rel(scrollPt(u, vv, 0.008)));
      }
      geo.style({ mat: MAT.cloth, team: 0, line: 0, ao: 1.0 }).color(P.ink);
      tube(geo, inkPts, 0.0055, { seg: 3, caps: true });
    }
    extras[`furlRow${r}`] = geo;
  }
  // Bottom lacquer roller + rolled silk bundle
  extras.furlBot.style({ mat: MAT.leather, team: 0, line: 1, ao: 1.0 });
  tube(extras.furlBot, [[-0.21, 0, 0], [0.21, 0, 0]], 0.024, { seg: 6, caps: true, c0: P.tube, c1: P.tubeDark });
  extras.furlBot.style({ mat: MAT.cloth, team: 0, line: 1, ao: 1.0 });
  tube(extras.furlBot, [[-0.19, 0, 0], [0.19, 0, 0]], 0.034, { seg: 7, caps: true, c0: P.silkShade, c1: P.silk });

  for(const side of [-1,1]) {
    const x=side*s.shoulderX;
    shoulderMantle(side<0?g.armL:g.armR,x,1.376,.098,.059,P.bronze,6);
    gripFingers(side<0?g.weaponL:g.weaponR,x,s.handY,side,P.skin,.96);
  }
  return finalizeHero('assassin', g, s, {
    attack: 'stab', weapon: 'asymmetric_daggers', offhand: 'plain_dagger',
    headgear: 'bare_topknot', scrollTube: 'dukang_map', reverseGrip: true, dual: true,
    armBase: -0.10, armLBase: -0.24, elbowBase: 0.70,
  }, team, extras);
}
export const HERO_BUILDERS = { fighter, tank, mage, marksman, assassin };

// ---- minions ---------------------------------------------------------------
// Each flag has two articulated strips. Both views drive them with the R26 solver.
const standardRigs = [-1,1].map(side => clothRig(
  [[.29*side,2.44,-.28],[.56*side,2.49,-.40],[.84*side,2.46,-.56]],
  10,.88,4,60,4));
const flagPart = (side, link) => 'flag' + (side < 0 ? 'L' : 'R') + link;

const standardMotion = new WeakMap();
export function standardPose(states, dt, time, move) {
  const sample=standardMotion.get(states);
  if(sample?.t===time) move=sample.move;
  const transforms = {};
  standardRigs.forEach((rig, index) => {
    const mats = solveCloth(states[index] ??= {},rig,STANDARD_FRAME,dt,time,0,move,1,[],index);
    mats.forEach((matrix, link) => { transforms[flagPart(index ? 1 : -1,link)] = matrix; });
  });
  return transforms;
}
const STANDARD_FRAME = M.ident();

// Four facets share a raised ridge. The two half-axes set the footprint,
// their cross product faces out. Sink the perimeter into the supporting mesh.
function fieldFacet(g, base, highlight, center, u, v, rise) {
  const offset=(axis,k)=>center.map((c,i)=>c+axis[i]*k);
  const rim=[offset(u,1),offset(v,1),offset(u,-1),offset(v,-1)];
  const peak=offset(rise,1), low=hex(base), high=hex(highlight);
  for(let i=0;i<4;i++)
    g.tri(rim[i],rim[(i+1)%4],peak,null,null,null,low,low,high);
}

function backStandards(g, tc) {
  standardRigs.forEach((rig,index) => {
    const side=index ? 1 : -1, root=rig.points[0];
    tube(g.body.color('#c9a45a'), [[side*.22,.84,-.26],root], [.046,.032], {seg:6});
    for (let i=0;i<2;i++) {
      const a=rig.points[i], b=rig.points[i+1], cloth=g[flagPart(side,i)]=new Geo();
      const hem=(point,drop) => [point[0],point[1]-drop,point[2]-.05];
      cloth.color(tc).quad(a,b,hem(b,i ? .42 : .32),hem(a,i ? .32 : .29));
      const bottom=hem(b,i ? .42 : .32);
      cloth.color('#e2b64e').tri(hem(a,.22),hem(b,.18),bottom);
      if(i) cloth.color(tc).tri(hem(a,.31),bottom,[b[0],bottom[1]-.15,bottom[2]-.08]);
      tube(cloth.color('#e2b64e'),[a,b],[.031,.024],{seg:4});
    }
  });
}

export function minion(variant, team) {
  const g=newGroups(), pivots={...PIVOTS}, tc=TEAM[team] || TEAM.neutral;
  const armor=team==='blue' ? '#e0edff' : '#ab202e', dark='#37394b';
  const lacquer=team==='blue' ? '#205fe0' : '#dc2330';
  const ranged=variant==='ranged', big=variant==='super';
  const chest=big ? .62 : ranged ? .27 : .42, shoulder=ranged ? .30 : big ? .59 : .47;
  lathe(g.body.color(lacquer),[[chest*.80,.51],[chest*.65,.68],[chest,.89],
    [chest*1.08,1.09],[chest*.76,1.19]],{seg:8,smooth:false});
  lathe(g.body.color(armor),[[chest*.82,.54],[chest*.89,.63],[chest*.71,.68]],{seg:8,caps:false});
  g.body.color(dark).cyl(.14,.13,.22,6,0,1.14,0,{caps:false});
  const helm=ranged ? .28 : big ? .43 : .38;
  // One closed helmet shell, rather than two overlapping capped lathes.
  lathe(g.head.color(tc),[[helm*.77,1.32],[helm,1.46],[helm*1.06,1.62],
    [helm*1.03,1.67],[helm*.80,1.87],[helm*.42,1.97]],{seg:8,smooth:false});
  g.head.color(dark).box(helm*1.4,.09,.06,0,1.52,helm*.965);
  // Recess the eye slit between a projecting brow and tapered cheek plates.
  for(const side of [-1,1]) {
    fieldFacet(g.head,dark,'#ffdf82',[side*helm*.36,1.52,helm*1.032],
      [helm*.22,.014*side,0],[0,.036,0],[0,0,.032]);
    fieldFacet(g.head,armor,tc,[side*helm*.62,1.43,helm*.74],
      [helm*.31,0,-side*helm*.23],[0,.095,0],[side*.021,-.105,.059]);
  }
  fieldFacet(g.head,armor,'#e2b64e',[0,1.57,helm*1.025],
    [.055,0,0],[0,.128,0],[0,-.04,.065]);
  // Stagger the breast scales across the curved cuirass.
  const columns=big ? 7 : ranged ? 3 : 5;
  for(let i=0;i<columns;i++) {
    const angle=(i-(columns-1)/2)*.43, sn=Math.sin(angle), cs=Math.cos(angle);
    const r=chest*1.025;
    fieldFacet(g.body,armor,i===(columns>>1)?'#e2b64e':tc,
      [r*sn,1.02,r*cs],[r*.23*cs,0,-r*.23*sn],[0,.15,0],[sn*.07,.045,cs*.07]);
  }
  for(const side of [-1,1]) {
    fieldFacet(g.head,armor,'#e2b64e',[side*helm*.51,1.62,helm*.89],
      [helm*.53,side*.06,-side*helm*.25],[0,.069,0],[0,0,.058]);
    fieldFacet(g.head,tc,armor,[side*helm,1.52,0],
      [0,0,-side*.15],[0,.19,0],[side*.064,-.04,0]);
  }
  fieldFacet(g.body,dark,'#e2b64e',[0,.62,chest*.88],
    [.12,0,0],[0,.063,0],[0,.02,.055]);
  // The short split pennant uses the existing cape pivot/stride animation.
  // Both faces are painted; no additional draw part or cloth solver is needed.
  if (!big) for (const side of [-1,1]) {
    const a=[0,1.17,-.27], b=[side*chest*.74,1.17,-.30],
      c=[side*chest*.88,.75,-.46], d=[side*.045,.87,-.42];
    geoDoubleQuad(g.cape,a,b,c,d,hex(lacquer),hex(tc));
  }
  if (ranged) {
    pivots.flame=[0,1.89,0];
    g.flame=new Geo();
    tube(g.flame.color(tc,.78),[[0,1.89,0],[-.04,2.11,0],[.07,2.29,-.04],[.02,2.54,-.12]],
      [.12,.21,.11,.005],{seg:7,caps:true});
    tube(g.flame.color(team==='blue' ? '#b2ffff' : '#ffbf53',.86),
      [[0,2.04,.14],[-.04,2.19,.16],[.09,2.39,.02],[.04,2.59,-.12]],
      [.09,.14,.085,.008],{seg:5});
    for(const side of [-1,1])
      fieldFacet(g.flame,tc,team==='blue'?'#b2ffff':'#ffbf53',
        [side*.13,2.12,0],[0,0,-side*.09],[0,.13,0],[side*.15,.23,-.09]);
    for (const z of [-.25,.25])
      plate(g.body.color(tc),[[-.17,.91],[.17,.91],[.14,.42],[0,.23],[-.14,.42]],.035,M.translate(0,0,z));
  } else {
    g.head.color(tc).crystal(.13,.30,5,0,1.85,-.05);
  }
  for (const side of [-1,1]) {
    const name=side<0 ? 'armL' : 'armR', arm=g[name], leg=side<0 ? g.legL : g.legR;
    const x=shoulder*side;
    pivots[name]=[x,SHOULDER_Y,0];
    arm.color(dark).cyl(.105,.125,.53,5,x,.60,0,{caps:false});
    const fist=big?.156:ranged?.103:.126;
    arm.color(dark).box(fist*1.8,fist*1.68,fist*1.85,x,.60-fist*.84,.04);
    arm.color(tc).cyl(.134,.127,.095,6,x,.706,0,{caps:false});
    const cap=big ? .32 : ranged ? .13 : .23;
    lathe(arm.color(armor),[[cap*.83,1.02],[cap,1.10],[cap*.89,1.21],[cap*.50,1.30]],{seg:6,x});
    arm.color(lacquer).cyl(cap*.86,cap,.075,6,x,1.03,0,{caps:false});
    if(big) for(let k=0;k<3;k++)
      fieldFacet(arm,armor,'#e2b64e',[x+side*.18,1.23,(k-1)*.14],
        [.17,0,0],[0,0,-.11],[side*.12,.13-.03*Math.abs(k-1),0]);
    leg.color(dark).cyl(.12,.14,.40,6,side*.17,.12,0,{caps:false})
      .color('#434755').box(.25,.16,.34,side*.17,0,.04);
    lathe(leg.color(armor),[[.13,.12],[.16,.28],[.14,.39]],{seg:6,x:side*.17,caps:false});
    fieldFacet(leg,dark,armor,[side*.17,.27,.133],
      [.104,0,0],[0,.11,0],[0,.026,.052]);
    fieldFacet(arm,dark,'#e2b64e',[x,.79,.107],
      [.081,0,0],[0,.113,0],[0,.028,.045]);
    fieldFacet(arm,tc,armor,[x,1.17,cap*.79],
      [cap*.58,0,0],[0,.072,0],[0,.042,cap*.27]);
  }
  const m=M.chain(M.translate(shoulder,.60,.04),M.rotY(big ? .12 : ranged ? .08 : .38),M.rotX(ranged ? 1.65 : big ? 1.64 : 1.49));
  if (ranged) {
    const staff=g.armR.color('#7a5a36').at(m);
    staff.cyl(.04,.04,1.5,5,0,-.5,0);
    tube(staff.color('#dfe6ee'),[[0,.94,0],[0,1.08,0],[0,1.30,0]],
      [.065,.105,.004],{seg:4,caps:false,c0:'#8999b5',c1:'#ffffff'});
    staff.at(null);
  } else if (big) {
    g.armR.color('#5a4632').at(m).cyl(.07,.07,1.24,6,0,-.25,0)
      .color(armor).box(.73,.42,.46,0,.82,0).color(tc).box(.27,.46,.50,0,.80,0).at(null);
    backStandards(g,tc);
  } else {
    g.armR.color('#5a4632').at(m).cyl(.045,.045,.34,6,0,-.17,0).color('#e2b64e').box(.32,.05,.09,0,.145,0).at(null);
    tube(g.armR.color('#dfe6ee').at(m),[[0,.16,0],[0,.83,0],[0,1.04,0]],
      [.093,.07,.003],{seg:4,caps:false,scaleX:.42,scaleY:1,c0:'#8999b5',c1:'#ffffff'});
    g.armR.at(null);
    const shield=M.translate(-.48,.86,.29);
    const outline=[[-.32,.34],[.32,.34],[.29,-.14],[0,-.44],[-.29,-.14]];
    plate(g.armL.color(dark),outline,.07,shield);
    plate(g.armL.color(tc),outline,.04,M.chain(shield,M.translate(0,0,.065),M.scale(.88,.88,1)));
    for(const side of [-1,1]) for(const row of [0,1])
      fieldFacet(g.armL,armor,'#e2b64e',[-.48+side*.157,.85+.14*row,.38],
        [.115,.083*side,0],[0,.051,0],[0,0,.037]);
    g.armL.color('#e2b64e').at(M.chain(shield,M.translate(0,0,.09),M.rotX(Math.PI/2)))
      .cyl(.146,.045,.09,4).at(null);
  }
  return {groups:g,pivots,height:ranged || big ? 2.56 : 2.15,variant};
}

export function siegeCart(team) {
  const body=new Geo(), slide=new Geo(), groups={body,slide}, pivots={body:[0,0,0],slide:[0,1.1,0]};
  const tc=TEAM[team] || TEAM.neutral;
  const armor=team==='blue' ? '#e0edff' : '#ab202e';
  lathe(body.color(tc),[[.48,.43,.55],[.60,.55,.70],[.52,.51,.82]],{seg:8,smooth:false});
  body.color('#39394c').box(.31,.18,1.62,0,.80,0);
  for (const side of [-1,1]) {
    // Raised longitudinal rails share the faction paint but taper into bronze.
    fieldFacet(body,tc,'#e2b64e',[side*.18,.99,0],
      [.062,0,0],[0,0,-.78],[0,.10,0]);
    tube(body.color(tc),[[0,1,.54],[side*.53,1.17,.40],[side*.89,1.13,-.17]],[.145,.12,.057],{seg:6});
    for(let k=0;k<4;k++) {
      const f=k/4;
      fieldFacet(body,armor,k%2?tc:'#e2b64e',[side*(.15+.65*f),1.14+.10*Math.sin(f*Math.PI),.51-.48*f],
        [.12,0,-side*.08],[0,0,-.14],[0,.107,0]);
    }
    fieldFacet(slide,tc,armor,[side*.07,1.12,-.56],[.09,0,0],[0,0,-.20],[side*.055,.11,-.08]);
    // Split recoil-mounted pennants, each with a contrasting raised hem.
    geoDoubleQuad(slide,[side*.09,1.19,-.60],[side*.38,1.23,-.63],
      [side*.33,.98,-.78],[side*.12,1.06,-.70],hex('#39394c'),hex(tc));
    fieldFacet(slide,tc,'#e2b64e',[side*.23,1.12,-.69],
      [.09,0,0],[0,.066,0],[0,0,-.032]);
    tube(body.color('#e2d5ad'),[[side*.89,1.13,-.17],[0,1.10,-.52]],.025,{seg:4,caps:false});
    fieldFacet(body,armor,'#e2b64e',[side*.35,.82,0],
      [.18,0,0],[0,0,-.47],[side*.12,.17,-.19]);
    for (const front of [true,false]) {
      const x=side*.44,z=front ? .46 : -.46;
      const name=(front?'legF':'legB')+(side<0?'L':'R');
      pivots[name]=[x,.68,z];
      const leg=groups[name]=new Geo();
      lathe(leg.color('#555361'),[[.16,0],[.18,.09],[.11,.17],[.105,.39],[.19,.52],[.15,.69]],
        {seg:6,x,z,smooth:false});
      fieldFacet(leg,armor,'#e2b64e',[x+side*.155,.51,z],
        [0,0,-side*.14],[0,.19,0],[side*.089,.04,0]);
      leg.color(tc).cyl(.17,.19,.14,6,x,.39,z,{caps:false});
    }
  }
  tube(slide.color('#ecd1a6'),[[0,1.12,-.72],[0,1.12,.91]],.052);
  tube(slide.color('#aabbd4'),[[0,1.12,.83],[0,1.12,1.27]],[.145,.008],{seg:4});
  return {groups,pivots,height:1.32,variant:'siege'};
}

// ---- jungle monsters ---------------------------------------------------------
// Body proportions and silhouettes are authored for the battlefield camera.
const QUADRUPEDS = {
  mossback:    { width:.50, length:.73, depth:.36, hip:.39, neck:.13, paw:.16, torso:[1.18,.82,1.08], knee:[1,.48], fur:'#54402f', dark:'#382f29', mantle:'#769049', light:'#ded3ab' },
  frost_golem: { width:.47, length:.88, depth:.40, hip:1.02, neck:.73, paw:.11, torso:[.79,.86,.94], knee:[.62,.64], fur:'#36508e', dark:'#333c68', mantle:'#829fcb', light:'#a9f1ff' },
  ember_golem: { width:.76, length:1.0, depth:.55, hip:.65, neck:.24, paw:.24, torso:[1.09,1.03,.90], knee:[1.12,.55], fur:'#7a3a2a', dark:'#482b2d', mantle:'#53383a', light:'#ffb34e' },
  abyss_drake: { width:.65, length:1.30, depth:.49, hip:.71, neck:.84, paw:.19, torso:[.90,.85,1.04], knee:[.86,.40], fur:'#456780', dark:'#2b405a', mantle:'#4c989c', light:'#c0e9db' }
};
function quadruped(variant) {
  const {width:w,length:l,depth:d,hip,neck,paw,torso,knee,fur,dark,mantle,light} = QUADRUPEDS[variant];
  const body = new Geo(), head = new Geo(), groups = {body,head}, pivots = {body:[0,0,0]};
  const drake=variant==='abyss_drake', bear=variant==='ember_golem', stag=variant==='frost_golem';
  const bodyW=w*torso[0], bodyD=d*torso[1], bodyL=l*torso[2];
  const shoulder=hip+d*.47, hy=shoulder+neck*(drake?1.65:1), hz=l*(drake?1.37:1.13);
  body.color(fur).sphere(bodyW,bodyD,bodyL,0,shoulder,0,drake?10:12,drake?6:7)
    .color(mantle).sphere(bodyW*.94,bodyD*.77,bodyL*.88,0,shoulder+bodyD*.45,-bodyL*.1,drake?9:10,drake?5:6);
  if (drake) {
    tube(body.color(fur),[[0,shoulder,l*.45],[0,shoulder+.25,l*.88],[0,hy-.49,hz-.02],
      [0,hy-.21,hz-.13],[0,hy,hz]],[.51,.39,.29,.24,.22],
      {seg:7,c0:dark,c1:fur});
  } else {
    const neckRadii=stag?[w*.57,w*.36,w*.30]:[w*.78,w*.56,w*.41];
    tube(body.color(fur), [[0,shoulder,l*.45],[0,shoulder+neck*.48,l*(stag?.73:.83)],[0,hy,hz]],neckRadii);
  }
  pivots.head = [0,hy,hz-.1];
  head.color(fur).sphere(w*.67,d*.71,w*.78,0,hy,hz,10,6)
    .color(dark).sphere(w*(drake?.38:stag?.32:.47),d*.31,w*(drake?.78:.59),0,hy-d*.18,hz+w*.55,8,5);
  fieldFacet(head,dark,fur,[0,hy-d*.087,hz+w*(drake?1.26:1.08)],
    [w*.22,0,0],[0,d*.155,0],[0,d*.025,w*.115]);
  for (const side of [-1,1]) {
    // Set the sockets into the skull and keep the glint above the cheek fans.
    const eye=[side*w*.435,hy+d*.21,hz+w*.508];
    fieldFacet(head,dark,dark,eye,[w*.19,side*.028,-side*w*.18],[0,d*.19,0],[side*.04,0,.046]);
    head.color(light,.55).sphere(w*.092,d*.095,.044,
      eye[0]+side*.030,eye[1],eye[2]+.038,6,3);
    fieldFacet(head,mantle,light,[side*w*.41,hy+d*.405,hz+w*.45],
      [w*.30,side*d*.10,-side*w*.20],[0,d*.14,0],[side*w*.1,d*.15,w*.19]);
    head.color(dark).sphere(w*.22,d*.33,.09,side*w*.49,hy+d*.54,hz-.09,6,4);
    for (const front of [true,false]) {
      const x=side*w*.65, z=l*(front?.56:-.56);
      const name=(front?'legF':'legB')+(side<0?'L':'R'), leg=groups[name]=new Geo();
      pivots[name]=[x,hip,z];
      const [kneeWidth,kneeY]=knee;
      const bend=stag?(front?-.104:.21):(front?-.09:.13);
      tube(leg.color(fur), [[x,hip+.05,z],[x,hip*kneeY,z+bend],[x,.10,z]],
        [paw*(stag?.96:1.24),paw*kneeWidth,paw*.65],{seg:6,caps:false});
      leg.color(dark).cyl(paw,paw*.85,.12,7,x,0,z+.035);
      if (bear) for(const toe of [-1,0,1])
        leg.color(light).sphere(.032,.032,.082,x+toe*.085,.041,z+paw*.90,5,3);
      if (drake) for(const toe of [-1,1])
        fieldFacet(leg,dark,light,[x+toe*.075,.092,z+.095],
          [.043,0,0],[0,.052,0],[0,.018,.085]);
    }
    // Swept cheek fur and overlapping rows following the mantle ellipse.
    const rows=drake?7:bear?5:4;
    for(let row=0;row<rows;row++) {
      const f=row/(rows-1), z=bodyL*(.48-1.15*f);
      for(let band=0;band<2;band++) {
        const u=.39+.29*band, h=Math.sqrt(Math.max(.04,1-u*u-(z/bodyL)**2));
        const tip=drake?'#84daca':bear?(row%2?'#ce5735':'#a74631'):stag?light:'#abc763';
        fieldFacet(body,band?fur:mantle,tip,
          [side*bodyW*u,shoulder+bodyD*(h+.11),z],[bodyW*.23,-side*bodyD*.15,0],[0,0,-bodyL*.19],
          [side*bodyW*.16,bodyD*(bear?.45:.26),-bodyL*(drake?.21:.13)]);
      }
    }
    for(let k=0;k<3;k++)
      fieldFacet(head,fur,drake?mantle:light,[side*w*.55,hy+d*(.32-k*.25),hz+w*.22],
        [0,0,-side*w*.32],[0,d*.19,0],[side*w*(.24-.035*k),-d*.24,-w*.29]);
    if (variant==='frost_golem') {
      const base=[side*.16,hy+.18,hz], fork=[side*.41,hy+.48,hz-.09];
      tube(head.color(light,.35),[base,fork,[side*.60,hy+.78,hz-.25]], [.084,.059,.012],{seg:5});
      for(let k=0;k<3;k++) {
        const x=side*(.22+.095*k);
        tube(head.color('#659ada'),[[x,hy+.27+.11*k,hz-.035*k],
          [x-side*.06,hy+.48+.15*k,hz-.16-.07*k]],[.047,.004],
          {seg:4,caps:false,c0:hex('#659ada'),c1:hex(light)});
      }
      const tine=[side*.53,hy+.64,hz-.18];
      tube(head,[tine,[side*.77,hy+.88,hz-.11]],[.055,.008],{seg:5});
      tube(head,[fork,[side*.48,hy+.71,hz+.18]], [.054,.008],{seg:5});
    } else if (variant==='mossback') {
      tube(head.color(light),[[side*.12,hy+.19,hz-.09],[side*.29,hy+.11,hz+.07],
        [side*.26,hy+.04,hz+.27],[side*.19,hy-.03,hz+.47]],[.06,.078,.075,.025],{seg:6});
      for (let i=0;i<3;i++) {
        const shellX=side*(.28+.033*i);
        body.color(i%2?'#8da155':'#627e46').sphere(.29,.14,.28,shellX,shoulder+d*.86,-.40+i*.28,6,3);
        const z=-.40+i*.28;
        for(let k=0;k<3;k++)
          fieldFacet(body,'#527137','#c3d66b',[shellX,shoulder+d*1.19,z],
            [.068,0,0],[0,0,-.085],[side*(.13-.08*k),.12+.055*k,(k-1)*.17]);
      }
    } else if (variant==='abyss_drake') {
      tube(head.color(light), [[side*.2,hy+.16,hz],[side*.39,hy+.47,hz-.31]], [.11,.008],{seg:5});
      tube(head.color(light),[[side*.28,hy+.10,hz],[side*.76,hy+.34,hz-.48]],[.065,.013],{seg:5});
      geoDoubleQuad(head,[side*.28,hy+.10,hz],[side*.76,hy+.34,hz-.48],
        [side*.48,hy-.06,hz-.38],[side*.31,hy-.15,hz-.19],hex(dark),hex(light));
      for(let tooth=0;tooth<2;tooth++)
        fieldFacet(head,dark,'#e9f0cd',[side*w*.24,hy-d*.35,hz+w*(.70+.26*tooth)],
          [.046,0,0],[0,0,-.075],[side*.031,-.084,.045]);
      const key=side<0?'wingL':'wingR', wing=groups[key]=new Geo();
      const root=pivots[key]=[side*.35,shoulder+.26,.2];
      let tip=[side*1.99,shoulder+.73,.13];
      for (const [x,y,z] of [[1.63,.30,-.55],[1.21,.13,-.94],[.62,.18,-1.02]]) {
        const edge=[side*x,shoulder+y,z];
        const scallop=[lerp(tip[0],edge[0],.57)-side*.13,lerp(tip[1],edge[1],.52)+.05,
          lerp(tip[2],edge[2],.57)+.13];
        const near=hex(dark), far=hex(mantle);
        geoDoubleQuad(wing,root,tip,scallop,edge,near,far);
        const ridge=root.map((v,i)=>lerp(v,(tip[i]+edge[i])*.5,.55));
        fieldFacet(wing,dark,'#84daca',ridge,
          [.09,0,0],[0,0,-.16],[side*.035,.062,.045]);
        tube(wing.color(light),[root,tip],[.042,.013],{seg:4,caps:false});
        tube(wing.color(dark),[tip,scallop,edge],[.047,.018,.020],{seg:4,caps:false});
        tip=edge;
      }
    }
  }
  if (bear) {
    for (const side of [-1,1]) {
      body.color(mantle).sphere(.47,.51,.52,side*.55,shoulder+.10,.46,8,5);
      for(let k=0;k<6;k++) {
        const angle=k*.54;
        fieldFacet(body,dark,k%2?'#f86c32':light,[side*.69,shoulder+.10+.36*Math.sin(angle),.46+.37*Math.cos(angle)],
          [0,0,-side*.15],[0,.16,0],[side*.25,.12,-.13]);
      }
      for (let i=0;i<3;i++) body.color(dark).crystal(.12,.33,5,side*(.19+.06*i),shoulder+d*.90,.4-.20*i);
    }
    body.color(dark).cyl(.40,.33,.21,9,0,shoulder+d*.85,.18)
      .color('#f86c32',.65).cyl(.29,.25,.065,9,0,shoulder+d*.85+.20,.18);
    for(const x of [-.14,.04,.18]) body.color(light,.72).crystal(.093,.29-Math.abs(x)*.5,5,x,shoulder+d*.85+.25,.18);
  }
  if (variant==='abyss_drake') {
    const tail=[[0,shoulder,-.87],[.07,.65,-1.55],[.27,.45,-2.16],[.61,.46,-2.62],[.79,.56,-3.00],[.81,.69,-3.37]], radii=[.31,.22,.16,.11,.06,.012];
    const tailGeo=groups.tail=new Geo();
    pivots.tail=tail[0];
    tube(tailGeo.color(fur),tail,radii);
    for(let i=1;i<tail.length-1;i++) {
      const [x,y,z]=tail[i], r=radii[i];
      for(const side of [-1,1])
        fieldFacet(tailGeo,mantle,light,[x+side*r*.59,y+r*.62,z],
          [r*.72,0,0],[0,0,-r*1.25],[side*r,.17,-.28]);
    }
    // Thin, two-sided tail vane follows the same joint as its segmented ridge.
    geoDoubleQuad(tailGeo,[.61,.46,-2.62],[.79,.86,-3.00],
      [.81,.69,-3.37],[.79,.56,-3.00],hex(dark),hex(light));
    for(let i=0;i<5;i++) body.color(light).crystal(.11,.33-i*.03,5,0,shoulder+d*(1.1-i*.09),.55-i*.30);
  } else {
    body.color(dark).sphere(.15,.14,.22,0,shoulder,-l,7,4);
  }
  return {groups,pivots,variant,height:Math.max(hy+(stag?.78:d), shoulder+d*.85+(bear?.54:0))};
}

function moth() {
  const body=new Geo(), head=new Geo(), groups={body,head}, y=.85;
  const pivots={body:[0,0,0],head:[0,y,.23]};
  body.color('#e8e0c8').sphere(.18,.17,.27,0,y,.07,9,5);
  for(let i=0;i<3;i++) body.color(i%2?'#7e627c':'#baa5b0').sphere(.15-i*.026,.14-i*.018,.17,0,y-i*.038,-.18-i*.17,7,4);
  head.color('#f6edd7').sphere(.155,.15,.15,0,y+.05,.30,8,5);
  for(const side of [-1,1]) {
    head.color('#365164').sphere(.054,.069,.052,side*.115,y+.07,.39,7,4);
    tube(head.color('#796781'), [[side*.08,y+.16,.33],[side*.19,y+.33,.46],[side*.28,y+.37,.53]], [.028,.021,.007],{seg:5});
    for(const hind of [false,true]) {
      const key=(hind?'hind':'wing')+(side<0?'L':'R'), wing=groups[key]=new Geo();
      const z=hind?-.18:.13, span=hind?.73:.92, base=pivots[key]=[side*.11,y,z];
      const tip=[side*span,y+.26,z+(hind?-.50:.47)];
      const corner=[side*span*(hind?.81:.59),y+.17,z+(hind?.015:-.43)];
      if (hind) {
        tube(wing.color('#9981ab'),[tip,[side*.79,y+.17,-.97],[side*.69,y+.11,-1.20]],
          [.09,.065,.008],{seg:5});
      }
      // Scalloped trailing edge and veins share the same attachment point.
      const root=hex('#766183'), rim=hex(hind?'#baa5cf':'#ffe3cc');
      let prev=tip;
      for(let k=1;k<=6;k++) {
        const edge=tip.map((v,i)=>v+(corner[i]-v)*k/6);
        if(k%2) edge[0]+=side*.105;
        const vein=edge.map((v,i)=>v+.16*(prev[i]-v));
        wing.tri(base,prev,vein,null,null,null,root,rim,rim);
        wing.color('#766183').tri(base,vein,edge);
        prev=edge;
      }
      tube(wing.color('#766183'),[base,tip,corner],[.029,.023,.012],{seg:5});
      const alongWing=f=>base.map((v,i)=>v+f*((tip[i]+corner[i])*.5-v));
      for(let k=0;k<3;k++)
        fieldFacet(wing,'#5b4974','#93eada',alongWing(.32+.15*k),
          [.057,0,0],[0,0,-.064],[0,.043,0]);
      const [cx,cy,cz]=alongWing(.80);
      wing.color('#443862').sphere(.126,.032,.093,cx,cy,cz,7,3)
        .color('#93eada',.55).sphere(.081,.029,.057,cx,cy+.023,cz,6,3);
      fieldFacet(wing,'#93eada','#fff4cf',[cx,cy+.048,cz],
        [.045,0,0],[0,0,-.038],[0,.017,0]);
    }
  }
  return {groups,pivots,variant:'glimwing',height:1.25};
}

function colossus() {
  const g=newGroups(), stone='#5c5174', edge='#9a86a8', gold='#ffd76a';
  body(g,{torso:stone,torso2:'#423b58',chest:edge,arm:'#493e5c',leg:stone,boot:edge,
    shoulder:edge,bulk:1.35,compactShoulder:true});
  g.body.color(gold,.8).crystal(.19,.42,6,0,.80,.40);
  g.body.color('#be9657').at(M.chain(M.translate(0,1.04,.46),M.rotX(Math.PI*.43))).ring(.23,.28,10).at(null);
  g.body.color(gold,.50).at(M.chain(M.translate(0,1.04,.46),M.rotY(.77),M.rotX(1.05)))
    .ring(.25,.29,10).at(null);
  g.head.color(stone).crystal(.36,.57,6,0,1.32,0).color(gold,.65).box(.26,.06,.06,0,1.62,.27);
  g.head.color(gold,.45).at(M.chain(M.translate(0,1.90,-.22),M.rotX(1.12))).ring(.34,.39,12).at(null);
  for(const side of [-1,1]) {
    const arm=side<0?g.armL:g.armR;
    fieldFacet(g.head,stone,gold,[side*.14,1.69,.204],
      [.15,.045*side,-side*.092],[0,.117,0],[side*.024,.015,.122]);
    tube(g.head.color(edge),[[side*.21,1.57,.015],[side*.37,1.88,-.035],[side*.32,2.08,-.08]],
      [.124,.083,.005],{seg:5,caps:false,c0:stone,c1:gold});
    for (const z of [-.22,.19])
      g.body.color(edge).crystal(.15,.27,5,side*.40,.34,z);
    for(let k=0;k<3;k++) {
      fieldFacet(arm,stone,k===1?gold:edge,[side*(.51+.12*k),1.28-.065*k,0],
        [.16,0,0],[0,0,-.23],[side*.105,.19,-.05]);
      fieldFacet(arm,'#423b58',edge,[side*.63+.155*(k-1),.57,.293],
        [.092,0,0],[0,.185,0],[0,.025,.095]);
    }
    // A broad raised shoulder crystal replaces the overlapping solid spike.
    fieldFacet(arm,stone,edge,[side*.66,1.24,0],
      [.25,0,0],[0,0,-.20],[side*.09,.19,0]);
    fieldFacet(arm,edge,gold,[side*.68,.86,.31],
      [.12,0,0],[0,.095,0],[0,.035,.075]);
    lathe(arm.color(stone),[[.19,.20,.38],[.32,.30,.48],[.31,.29,.70],[.19,.21,.79]],
      {x:side*.68,z:.045,seg:6,smooth:false,c0:stone,c1:edge});
    fieldFacet(arm,edge,gold,[side*.95,.59,.05],[0,0,-side*.175],[0,.16,0],[side*.095,0,0]);
    const leg=side<0?g.legL:g.legR;
    fieldFacet(leg,stone,gold,[side*.17,.31,.19],
      [.097,0,0],[0,.095,0],[0,.025,.046]);
    // Twin floating stone plates use the existing animated back joint.
    const a=[side*.12,1.21,-.39], b=[side*.48,1.24,-.37],
      c=[side*.58,.78,-.59], d=[side*.16,.60,-.54];
    geoDoubleQuad(g.cape,a,b,c,d,hex('#423b58'),hex(edge));
    fieldFacet(g.cape,stone,gold,[side*.33,.95,-.50],
      [.13,0,0],[0,-.18,0],[0,0,-.058]);
  }
  return {groups:g,pivots:PIVOTS,height:2.28,variant:'star_colossus'};
}
export const MONSTER_BUILDERS = {
  mossback:()=>quadruped('mossback'), glimwing:moth, frost_golem:()=>quadruped('frost_golem'),
  ember_golem:()=>quadruped('ember_golem'), abyss_drake:()=>quadruped('abyss_drake'), star_colossus:colossus
};
// world-space scale so small camps are ~half a hero and the bosses tower over one
export const MONSTER_SCALE = { mossback: 1.781, glimwing: 1.526, frost_golem: 1.697, ember_golem: 1.798, abyss_drake: 2.031, star_colossus: 3.585 };

const MINION_SCALES = { melee:.806, ranged:.79, super:1.08, siege:1.24 };
export function fieldUnitScale(type, variant) {
  return type === 'monster' ? MONSTER_SCALE[variant] || 1 : MINION_SCALES[variant] || MINION_SCALES.melee;
}
export function buildFieldUnit(type, variant, team) {
  if (type === 'monster') return (MONSTER_BUILDERS[variant] || MONSTER_BUILDERS.mossback)();
  return variant === 'siege' ? siegeCart(team) : minion(variant || 'melee', team);
}

// Opposite legs swing symmetrically. Follow the lowest toe so their rigid soles
// remain in contact at full stride, including the long-legged stag.
function groundLift(angle, hip, toe) {
  return toe * Math.abs(Math.sin(angle)) - hip * (1 - Math.cos(angle));
}

// Joint angles in radians. Both renderers rotate the same mesh around the same pivot.
const BEAST_GAIT = {
  mossback:    { stride:.38, reach:.16, nod:.28, pitch:.14, sway:.09, rate:4.8 },
  frost_golem: { stride:.54, reach:.28, nod:.48, pitch:-.12, sway:.042, rate:1.65 },
  ember_golem: { stride:.32, reach:.38, nod:.56, pitch:0, sway:.065, rate:1.34 },
  abyss_drake: { stride:.25, reach:.23, nod:.34, pitch:-.08, sway:.065, rate:1.08 },
  glimwing:    { stride:0,   reach:.16, nod:.15, pitch:0, sway:.085, rate:5 }
};
// World units per second at full stride (sim.js MINIONS / MONSTERS).
const FIELD_SPEED = {melee:4, ranged:4, super:4, siege:3.8, mossback:4.6, glimwing:4.8,
  frost_golem:4.4, ember_golem:4.4, abyss_drake:4, star_colossus:3.8};
const walkSamples = new WeakMap();
function fieldMotion(variant, {speed, walk=0, t=0, blendState, move}) {
  const nominal=FIELD_SPEED[variant] ?? 4;
  if(Number.isFinite(speed)) return clamp(speed/nominal,0,1);
  // Canvas supplies pre-sampled sprite frames without a persistent entity.
  if(!blendState) return clamp(move ?? 0,0,1);
  // Renderer3D._state integrates distance * 1.75 into unwrapped walk.
  // Its per-entity blendState survives fresh pose inputs and repeated passes.
  let sample=walkSamples.get(blendState);
  if(!sample) {
    walkSamples.set(blendState,{walk,t,amount:0});
    return 0;
  }
  if(t===sample.t) return sample.amount;
  const dt=t-sample.t;
  sample.amount=dt>0 ? clamp((walk-sample.walk)/(1.75*dt*nominal),0,1) : 0;
  sample.t=t;
  sample.walk=walk;
  return sample.amount;
}

// tools/blender/gen_ranged_minion.py builds each boot from four six-sided
// rings. Split whole triangles once, keeping the robe and staff on the body.
const bootPivots = {legL:[-.171,.41,.0516], legR:[.095,.41,-.0484]};
// The export is offset on X. The right boot crosses zero at the sole.
const bootMidX = (bootPivots.legL[0]+bootPivots.legR[0])/2;
function rangedMeshes(gl, data) {
  const parts = {body:[], legL:[], legR:[]};
  const triangle = 3 * VERTEX_STRIDE;
  if (!(data instanceof Float32Array) || data.length % triangle) return null;
  for (let i=0; i<data.length; i+=triangle) {
    let boot = true;
    for (let j=i; j<i+triangle; j+=VERTEX_STRIDE) {
      const y=data[j+1];
      if (![0,.105,.19,.41].some(h=>Math.abs(y-h)<.0001)) boot=false;
    }
    const name = boot ? (data[i]<bootMidX ? 'legL' : 'legR') : 'body';
    parts[name].push(...data.subarray(i,i+triangle));
  }
  // A changed export should fall back to the procedural soldier.
  if (!parts.body.length || parts.legL.length!==44*triangle || parts.legR.length!==44*triangle) return null;
  return Object.fromEntries(Object.entries(parts).map(([name, vertices]) =>
    [name, mesh(gl, new Float32Array(vertices))]));
}

// An anticipation gesture inside the first quarter of the existing attack
// clip, with zero value and slope at both ends. Don't retime strike or gait.
function fieldAttackLoad(atk) {
  if (!(atk > 0 && atk < .25)) return 0;
  const wave = Math.sin(Math.PI * atk * 4);
  return wave * wave;
}

function drawRanged(renderer, model, root, st, material) {
  const move=fieldMotion('ranged',st);
  // Two cycles per 2π of accumulated walk for the short baked legs.
  const phase=(st.walk || 0)*2;
  const angle=.58*Math.sin(phase)*move;
  const strike=st.atk>=0 ? Math.sin(Math.PI*clamp(st.atk,0,1)) : 0;
  const part=renderer.partMatrix;
  const body=M.mul(root,M.translate(0,0,.035*strike,part),renderer.bodyMatrix);
  if (strike) M.mul(body,M.rotX(-.11*strike,part),body);
  // The packed staff is fused to the robe. Turn that mesh only; the
  // original leg transforms still use the unmodified body matrix.
  const load = fieldAttackLoad(st.atk);
  renderer._draw(model.meshes.body,load ? M.mul(body,M.rotY(-.18*load,part),part) : body,...material);
  for (const name of ['legL','legR']) {
    const side=name==='legL' ? 1 : -1;
    const a=side*angle;
    M.pivot(bootPivots[name],M.rotX(a,part),part);
    // The hexagonal soles extend .04 farther forward than their ankles.
    // Plant the low edge of the supporting foot and lift only the swing foot.
    part[13]+=groundLift(a,.41,.155*Math.sin(TAU/6))+.04*Math.sin(a)
      +.085*move*Math.max(0,-side*Math.cos(phase));
    renderer._draw(model.meshes[name],M.mul(body,part,part),...material);
  }
  return 3;
}

// Opt in once at renderer construction. Keep the original model cache,
// shadow passes, attack poses and procedural fallback on the same instance.
const animatedRenderers = new WeakSet();
export function enableBattleAnimations(renderer) {
  if (animatedRenderers.has(renderer)) return;
  animatedRenderers.add(renderer);
  renderer._rangedMinionAsset = function(team) {
    const faction=team==='red' ? 'red' : 'blue';
    const key='minion:ranged:boots:'+faction;
    if (!this.models.has(key)) {
      let data;
      try { data=globalThis.BlenderAssetsExtra?.load('rangedMinion'+(faction==='red'?'Red':'Blue')); }
      catch { data=null; }
      const meshes=data && rangedMeshes(this.gl,data);
      this.models.set(key, meshes ? {rig:'ranged-boots',variant:'ranged',team:faction,teamBaked:true,meshes,drawCalls:3} : null);
    }
    return this.models.get(key);
  };
  const draw=renderer._drawModel;
  renderer._drawModel = function(model,root,st,...material) {
    if (model.rig==='ranged-boots') return drawRanged(this,model,root,st,material.slice(0,5));
    // applyFighterPose labels move <= .12 idle, but only engages the
    // diagonal two-hand IK at <= .005. Close that gap during deceleration.
    if (model.id==='fighter' && st.move>.005 && st.move<=.12 && st.atk<0 &&
        !st.skill && !st.action && !st.dead && !st.stunned && !st.airborne) {
      st={...st,move:0};
    }
    return draw.call(this,model,root,st,...material);
  };
}

// Three distance-driven strides per field walk turn. During stance the
// angular curve yields a linear backwards foot sweep instead of a sine.
function heavyStep(walk, move, scale, lever, spatial) {
  const sweep = -Math.asin(Math.sin(3 * walk)) / (3 * 1.75 * scale);
  return Math.asin(sweep / lever) * (spatial ? clamp(move * 5, 0, 1) : move);
}

export function fieldUnitPose(variant, input) {
  const {walk=0, atk=-1, t=0, standards}=input;
  const move=fieldMotion(variant,input);
  if(standards) {
    let sample=standardMotion.get(standards);
    if(!sample) standardMotion.set(standards,sample={});
    sample.t=t;
    sample.move=move;
  }
  const step = Math.sin(walk) * move, strike = atk >= 0 ? Math.sin(Math.PI * atk) : 0;
  if (variant === 'siege') {
    const stride=heavyStep(walk,move,MINION_SCALES.siege,.68,input.blendState);
    return {swing: .075 * Math.cos(3 * walk) * move, slide:-.30*strike-.12*fieldAttackLoad(atk),lift:groundLift(stride,.68,.16*Math.sin(TAU/6)),
      legFL:stride,legBR:stride,legFR:-stride,legBL:-stride};
  }
  const rest=(1-move)*(1-strike);
  const gait = BEAST_GAIT[variant];
  if (gait) {
    const moth = variant === 'glimwing', stride = step*gait.stride;
    const flap = moth ? .18 + (.56+.10*move)*Math.sin(t*16) : .12 + (.21+.06*move)*Math.sin(t*3);
    const hind = .12 + (.40+.08*move)*Math.sin(t*16-.43);
    const beast = QUADRUPEDS[variant];
    const lift = moth ? .07*Math.sin(t*4) : groundLift(stride, beast.hip, .035 + beast.paw*Math.sin(2*TAU/7));
    const look=gait.pitch+gait.sway*Math.sin(t*gait.rate);
    return { lift, reach:gait.reach*strike,
      head:gait.nod*strike + rest*look + .035*Math.sin(t*2), legFL:stride, legBR:stride,
      legFR:-stride, legBL:-stride, wingL:-flap, wingR:flap, hindL:-hind, hindR:hind,
      ...(variant==='abyss_drake' ? {tail:.10*Math.sin(t*3)+.07*step+.18*strike} : {}) };
  }
  const heavy = variant === 'star_colossus' || variant === 'super';
  const stride = step*(heavy ? .35 : variant === 'ranged' ? .52 : .67);
  const windup = atk >= 0 ? Math.sin(Math.PI*Math.min(1,atk/.38)) : 0;
  const ready=variant==='ranged' ? -.26+.055*Math.sin(t*2.8)
    : variant==='super' ? .17+.026*Math.sin(t*1.7)
    : variant==='star_colossus' ? -.21+.065*Math.sin(t*1.32) : -.08+.037*Math.sin(t*2.1);
  const arm = -.46 + ready*rest + .34*stride - (variant === 'ranged' ? 1.17*strike-.24*fieldAttackLoad(atk) : 1.83*windup+.56*strike);
  const legs = variant === 'super' ? heavyStep(walk,move,MINION_SCALES.super,.565,input.blendState) : stride;
  return { lift:groundLift(legs, HIP, variant === 'star_colossus' ? .12 : .21),
    legL:legs, legR:-legs, armR:arm, ...(variant==='super' ? {toeOffset:.08,swing:.09*Math.cos(3*walk)*move} : {}),
    armL:variant === 'melee' ? -.52-.12*stride-.18*fieldAttackLoad(atk) : variant === 'star_colossus' ? arm*.80 : -.22-.45*stride,
    flame:.11*Math.sin(t*8), head:.035*step+rest*(heavy?.06:-.045)*Math.sin(t*2.1), cape:.10+.29*move+.05*Math.sin(t*3) };
}

// Writes the part-to-model transform into a caller-owned matrix.
export function fieldPartMatrix(name, pivot, pose, out) {
  if (pose.standards?.[name]) { out.set(pose.standards[name]); return out; }
  if (name === 'slide') return M.translate(0,0,pose.slide,out);
  if (!pose[name] && !(pose.swing && name.startsWith('leg'))) return M.ident(out);
  if (name.startsWith('wing') || name.startsWith('hind')) M.rotZ(pose[name],out);
  else if (name === 'tail') M.rotY(pose[name],out);
  else M.rotX(pose[name] || 0,out);
  M.pivot(pivot,out,out);
  // The heavy boot's fore edge is .08 further from the pivot than its heel.
  // Keep the back-tilted sole on the same ground plane as the forward one.
  if (pose.swing !== undefined && name.startsWith('leg')) {
    const left = name === 'legL' || name === 'legFL' || name === 'legBR';
    out[13] += Math.max(0, left ? pose.swing : -pose.swing)
      + (pose.toeOffset || 0) * Math.min(0, Math.sin(pose[name]));
  }
  return out;
}


// ---- structures --------------------------------------------------------------
const STRUCTURE_STONE = '#b9b4a6', STRUCTURE_SHADE = '#716e68', STRUCTURE_BRASS = '#bc914d';
const OCTAGON = {seg:8,phase:TAU/16,smooth:false};

// Local +Z points out from the center of each building.
function radialMount(angle, radius=0, y=0) {
  return M.chain(M.translate(Math.sin(angle)*radius,y,Math.cos(angle)*radius),M.rotY(angle));
}

// GAP-564: orig-ref/index.html LN @978286 — stepped, four-sided shaft and two trim bands.
export const TOWER_PROFILE = Object.freeze([
  [.92,.61],[.92,1.25],[.78,1.25],[.78,2],[.62,2],[.62,2.75],[.54,2.75],[.54,3.6],
].map(point=>Object.freeze(point)));
export const TOWER_TRIM_HEIGHTS = Object.freeze([1.25,2.75]);
export const TOWER_SHAFT_SIDES = 4;
const TOWER_SQUARE = {seg:TOWER_SHAFT_SIDES,phase:0,smooth:false};
const TOWER_FACE_K = Math.cos(TAU/8);

export function tower(team, tier) {
  const base=new Geo(), gem=new Geo(), ruin=new Geo(), tc=TEAM[team];
  // Preserve the existing tier coronet/gem socket, above the new fixed 3.6 shaft.
  const top=1.35+2.5*(1+(tier-1)*.08);
  const trim='#e4bd77', stone=STRUCTURE_STONE, dark=STRUCTURE_SHADE;
  lathe(base.color(dark).mat(MAT.rock),TOWER_PROFILE,{...TOWER_SQUARE,caps:false,c0:dark,c1:stone});
  lathe(base.color(dark).mat(MAT.rock),[[1.75,0],[1.75,.16],[1.46,.30],[1.46,.42],
    [1.23,.46],[.92,.61]],{...TOWER_SQUARE,c0:dark,c1:stone});
  const bands={smooth:false,phase:TOWER_SQUARE.phase,caps:false};
  base.color(STRUCTURE_BRASS).mat(MAT.metal).cyl(1.48,1.48,.083,4,0,.30,0,bands);
  for (const y of TOWER_TRIM_HEIGHTS) {
    const at=TOWER_PROFILE.findIndex(point=>point[1]===y);
    const r=TOWER_PROFILE[at][0], shoulder=TOWER_PROFILE[at+1][0];
    lathe(base.color(tc,.35).mat(MAT.metal),[[r,y-.04],[r+.02,y-.04],[r+.02,y+.04],[shoulder,y+.04]],
      {...TOWER_SQUARE,caps:false});
  }
  lathe(base.color(stone).mat(MAT.rock),[[.54,3.6],[1.04,top+.07],[1.20,top+.15],
    [1.20,top+.31],[.96,top+.39]],TOWER_SQUARE);
  base.color(STRUCTURE_BRASS).mat(MAT.metal).cyl(1.21,1.205,.078,4,0,top+.18,0,bands)
    .cyl(.44,.34,.18,4,0,top+.39,0,{smooth:false});
  for (let i=0;i<TOWER_SHAFT_SIDES;i++) {
    const angle=(i+.5)*TAU/TOWER_SHAFT_SIDES, coronet=tier===1?.64:tier===2?.81:.96;
    base.at(radialMount(angle)).color(dark).mat(MAT.rock);
    tube(base,[[0,top+.23,.71],[0,top+.49,.90],[0,top+coronet,.87]],
      [.19,.16,.039],{seg:5,caps:false,c0:dark,c1:stone});
    base.color(trim).mat(MAT.metal).box(.29,.075,.18,0,top+.43,.90);
    const ribHeight=tier===1?.38:tier===2?.53:.64;
    base.color(dark).mat(MAT.rock).box(.11,ribHeight,.06,0,1.98-ribHeight,.78*TOWER_FACE_K+.014);
    // GAP-565: LN @978286 — four team-colored emissive windows (.35).
    // Put one strip above and below the 2.75 step; each follows its own flat face.
    const glow = team==='blue'?'#7fe7ff':team==='red'?'#ff9b73':'#ffe29d';
    base.color(glow,.35).mat(MAT.crystal).outline(0);
    for (const [lo,hi,radius] of [[2.02,2.69,.62],[2.81,3.29,.54]]) {
      const z=radius*TOWER_FACE_K+.012,w=.075;
      base.quad([-w,lo,z],[w,lo,z],[w,hi,z],[-w,hi,z]);
    }
    base.outline(1);
  }
  base.at(null);

  gem.color(tc,.74).mat(MAT.crystal).crystal(.42+tier*.05,1.3+tier*.15,6,0,0,0,.40);
  gem.color('#f7e9c5',.33).crystal(.17,.49,4,0,1.05+tier*.15,0,.3);
  for(let i=0;i<tier;i++) {
    const m=M.chain(M.translate(0,.34+i*.22,0),M.rotX(.26),M.rotZ((i-1)*.18));
    torusBand(gem.mat(MAT.metal),.635+i*.09,.635+i*.09,.032,
      {seg:10,tubeSeg:3,m,c0:STRUCTURE_BRASS,c1:trim});
  }

  ruin.mat(MAT.rock);
  lathe(ruin.color(dark),[[1.75,0],[1.75,.16],[1.46,.30],[1.43,.42],[1.10,.49],[.93,1.08]],
    {...OCTAGON,c0:'#55534e',c1:'#928c7d'});
  for (let i=0;i<4;i++) {
    const a=.35+i*TAU/4;
    ruin.at(radialMount(a,i%2?1.13:.87,.16)).color(i%2?dark:'#928c7d');
    bevel(ruin,.46,.35+.09*i,.50,.08,0,0,0);
    ruin.color(tc,.12).mat(MAT.crystal).crystal(.11,.29+i*.065,4,.14,.37,0).mat(MAT.rock);
  }
  ruin.at(null);
  return {base,gem,ruin,gemY:top+1.2};
}

export function core(team) {
  const base=new Geo(), gem=new Geo(), ruin=new Geo(), tc=TEAM[team];
  const stone=STRUCTURE_STONE, dark=STRUCTURE_SHADE, gold=STRUCTURE_BRASS, trim='#e4bd77';
  const rim={seg:16,phase:TAU/32,smooth:false};
  lathe(base.mat(MAT.rock),[[3.5,0],[3.48,.16],[3.28,.29],[3.16,.39],[3.15,.52],
    [2.89,.62],[2.75,.78],[1.68,.79],[1.36,.95],[1.36,1.09],[.95,1.18]],
    {...rim,c0:dark,c1:stone});
  base.color(gold).mat(MAT.metal).cyl(3.18,3.17,.10,16,0,.41,0,
    {caps:false,smooth:false,phase:rim.phase}).cyl(1.41,1.41,.10,12,0,.97,0,{caps:false});
  base.color(tc,.47).mat(MAT.crystal).ring(1.91,2.08,24,0,.799,0);
  for (let i=0;i<8;i++) {
    const a=i*TAU/8;
    base.color(tc,.48).line(Math.cos(a)*2.15,Math.sin(a)*2.15,Math.cos(a)*2.70,Math.sin(a)*2.70,.085,.804);
  }
  for (let i=0;i<4;i++) {
    const a=(i+.5)*TAU/4;
    base.at(radialMount(a,2.60)).color(dark).mat(MAT.rock);
    tube(base,[[0,.58,0],[0,1.26,.15],[0,1.91,.10],[0,2.50,-.26]],
      [.37,.33,.26,.12],{seg:6,scaleX:.84,c0:dark,c1:stone});
    base.color(gold).mat(MAT.metal).box(.47,.11,.48,0,1.21,.14)
      .box(.29,.09,.32,0,2.15,-.05);
    base.color(tc,.26).mat(MAT.crystal).crystal(.21,.74,5,0,2.40,-.24,.30);
    base.at(null);
  }

  // Faceted shoulders step in towards the tip. The bright lower facet stays exposed at each angle.
  lathe(gem.color(tc,.23).mat(MAT.crystal),[[0,0],[1.30,1.87],[1.17,2.80],
    [.56,4.62],[0,5.2]],{seg:6,caps:false,smooth:false,c0:hex(tc,.23),c1:hex('#a9c6e1',.28)});
  for (let i=0;i<3;i++) {
    const m=M.chain(radialMount(.6+i*TAU/3,1.03,.16),M.rotX(.39));
    gem.at(m).color(tc,.24).crystal(.43,2.20,5,0,0,0,.30);
  }
  gem.at(null);
  torusBand(gem.mat(MAT.metal),1.73,1.73,.058,{seg:14,tubeSeg:4,
    m:M.chain(M.translate(0,1.86,0),M.rotX(.24)),c0:gold,c1:trim});
  for(let i=0;i<4;i++) {
    const a=i*TAU/4+.35;
    gem.at(radialMount(a,1.69,1.55+.16*(i%2))).color(tc,.8).mat(MAT.crystal)
      .crystal(.125,.51,4,0,0,0,.45);
  }
  gem.at(null);

  lathe(ruin.color(dark).mat(MAT.rock),[[3.5,0],[3.48,.16],[3.28,.29],[3.16,.39],[2.81,.51],[1.27,.69]],
    {...rim,c0:'#514c48',c1:'#948d7e'});
  for (let i=0;i<6;i++) {
    const a=i*TAU/6+.19;
    ruin.at(M.chain(radialMount(a,1.30+(i%2)*.64,.55),M.rotX(.96+.22*(i%3))))
      .color(tc,.17).mat(MAT.crystal).crystal(.25+.045*(i%3),.71+.18*(i%3),5);
  }
  ruin.at(null);
  return {base,gem,ruin,gemY:1.25};
}

// ---- scenery (appended to static batches by the renderer) ----------------------
// Alternating radii trace seven scallops on full crowns, three on distant ones.
function canopyLobe(g,x,y,z,radius,height,phase,color,segments) {
  const vertex = (i,upper) => {
    const angle = phase+i*TAU/segments, dx=Math.cos(angle), dz=Math.sin(angle);
    const radial = (i%2 ? .84 : 1) * (upper ? .72 : 1);
    const lift = upper ? .65 : 0;
    const p=[x+dx*radius*radial,y+height*lift,z+dz*radius*radial];
    const ny=upper ? .75 : .15, local=Math.hypot(1,ny), dome=Math.hypot(radial,lift-.24);
    const lateral=.65/local+.35*radial/dome, vertical=.65*ny/local+.35*(lift-.24)/dome;
    const len=Math.hypot(lateral,vertical);
    return {p,n:[dx*lateral/len,vertical/len,dz*lateral/len]};
  };
  const down=[0,-1,0], up=[0,1,0], crown=[x,y+height,z], base=[x,y,z];
  for (let i=0;i<segments;i++) {
    const a=vertex(i,false), b=vertex(i+1,false), c=vertex(i+1,true), d=vertex(i,true);
    g.color(shade(color,.76)).tri(base,a.p,b.p,down,down,down);
    g.color(color).tri(a.p,c.p,b.p,a.n,c.n,b.n).tri(a.p,d.p,c.p,a.n,d.n,c.n)
      .tri(d.p,crown,c.p,d.n,up,c.n);
  }
}
export function addTree(g,x,y,z,s,r,segments=14) {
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
    canopyLobe(g,-.09,1.16,0,1.04,1.04,0,shade(leaf,.85),segments);
    canopyLobe(g,.14,1.75,.09,.90,.92,.48,leaf,segments);
    canopyLobe(g,-.13,2.25,-.07,.67,.74,.2,shade(leaf,1.16),segments);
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
  g.color('#686965').cyl(R + .5, R, h, 40, x, 0, z).color('#82847f').ring(0, R, 40, x, h + .001, z);
  for (let i = 0; i < 16; i++) { const a = i * TAU / 16; g.color(i % 2 ? '#767974' : '#8b8c84').ring(R * .58, R * .8, 3, x, h + .003, z, a, a + TAU / 16); }
  const y = h + .012;
  decal.color(hex('#d8ad58', .45)).ring(R * .86, R * .93, 48, x, y, z).ring(R * .26, R * .3, 32, x, y, z);
  decal.color(hex(tc, .44)).ring(R * .5, R * .56, 48, x, y, z).color(hex(tc, .16)).ring(R * .3, R * .5, 40, x, y - .003, z);
  decal.color(hex('#e0c17d', .4)).star(R * .84, 8, .09, x, y + .002, z, 0, 3).star(R * .48, 5, .08, x, y + .003, z);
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
