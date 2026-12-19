// Minimal WebGL2 toolkit for the Starfall 3D renderer: matrix maths, a procedural
// geometry builder and the three shader programs. Original code, no dependencies.

export const TAU = Math.PI * 2;
export const VERTEX_STRIDE = 14; // pos(3) nrm(3) col(4) mat(4: matId, team, line, ao)
export const MAT = { cloth: 0, skin: 1, leather: 2, metal: 3, crystal: 4, fur: 5, rock: 6 };
export const MAT_SPEC = {
  [MAT.cloth]:   { name: 'cloth',   specPow: 14, specStr: 0.06, rimPow: 3.0, rimStr: 0.18, celSoft: 0.24, shadowTint: [0.76, 0.82, 0.96], specTint: 0.15 },
  [MAT.skin]:    { name: 'skin',    specPow: 20, specStr: 0.15, rimPow: 2.8, rimStr: 0.16, celSoft: 0.34, shadowTint: [0.87, 0.77, 0.82], specTint: 0.20 },
  [MAT.leather]: { name: 'leather', specPow: 28, specStr: 0.28, rimPow: 2.8, rimStr: 0.22, celSoft: 0.26, shadowTint: [0.78, 0.78, 0.88], specTint: 0.25 },
  [MAT.metal]:   { name: 'metal',   specPow: 64, specStr: 0.84, rimPow: 2.2, rimStr: 0.42, celSoft: 0.16, shadowTint: [0.72, 0.80, 0.96], specTint: 0.55 },
  [MAT.crystal]: { name: 'crystal', specPow: 96, specStr: 1.00, rimPow: 2.0, rimStr: 0.55, celSoft: 0.20, shadowTint: [0.78, 0.88, 1.00], specTint: 0.35 },
  [MAT.fur]:     { name: 'fur',     specPow: 8,  specStr: 0.04, rimPow: 1.9, rimStr: 0.38, celSoft: 0.42, shadowTint: [0.80, 0.80, 0.88], specTint: 0.10 },
  [MAT.rock]:    { name: 'rock',    specPow: 12, specStr: 0.05, rimPow: 3.2, rimStr: 0.10, celSoft: 0.18, shadowTint: [0.70, 0.76, 0.88], specTint: 0.05 },
};
// GAP-563 (orig-ref/index.html @1121501 En): independent 8 surface patterns, never mixed into MAT.
export const PATTERN = Object.freeze({
  none: 0, scale: 1, strata: 2, fur: 3, weave: 4, bark: 5, lava: 6, vein: 7, meteor: 8,
});
export const PATTERN_NAMES = Object.freeze(['scale', 'strata', 'fur', 'weave', 'bark', 'lava', 'vein', 'meteor']);
export const PATTERN_SPEC = Object.freeze({
  [PATTERN.none]:   Object.freeze({ name: 'none',   contrast: 0.00, freq: 0.0,  emissive: null }),
  [PATTERN.scale]:  Object.freeze({ name: 'scale',  contrast: 0.14, freq: 24.0, emissive: null }),
  [PATTERN.strata]: Object.freeze({ name: 'strata', contrast: 0.12, freq: 14.0, emissive: null }),
  [PATTERN.fur]:    Object.freeze({ name: 'fur',    contrast: 0.08, freq: 46.0, emissive: null }),
  [PATTERN.weave]:  Object.freeze({ name: 'weave',  contrast: 0.09, freq: 34.0, emissive: null }),
  [PATTERN.bark]:   Object.freeze({ name: 'bark',   contrast: 0.14, freq: 18.0, emissive: null }),
  [PATTERN.lava]:   Object.freeze({ name: 'lava',   contrast: 0.18, freq: 11.0, emissive: Object.freeze([1.0, 0.36, 0.08]) }),
  [PATTERN.vein]:   Object.freeze({ name: 'vein',   contrast: 0.14, freq: 16.0, emissive: Object.freeze([0.22, 0.56, 0.82]) }),
  [PATTERN.meteor]: Object.freeze({ name: 'meteor', contrast: 0.14, freq: 15.0, emissive: Object.freeze([0.58, 0.42, 0.96]) }),
});
// GAP-302 (orig-ref/index.html @664420/@666469): xray camera pull & 4x4 Bayer screen-space dither net.
export const XRAY_PULL_DEFAULT = 0.7;
const BAYER4 = Object.freeze([
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
]);
// GAP-194 (orig-ref/index.html @699636-700520/@1072344/@1074288): independent waterDetail 0/1/2 tiers.
export const WATER_DETAIL_TIERS = Object.freeze({
  0: Object.freeze({ detail: 0, flowLayers: 1, waves: false, skyRefl: false, caustics: false, riverAtmo: false, foamLayers: 1 }),
  1: Object.freeze({ detail: 1, flowLayers: 2, waves: true,  skyRefl: true,  caustics: false, riverAtmo: true,  foamLayers: 3 }),
  2: Object.freeze({ detail: 2, flowLayers: 2, waves: true,  skyRefl: true,  caustics: true,  riverAtmo: true,  foamLayers: 3 }),
});
export const OUTLINE_DEFAULTS = { px: 1.5, color: [0.09, 0.08, 0.13], bodyMix: 0.5, bodyDarken: 0.38 };
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export function evaluateMaterialResponse(matId, ndl, ndh, ndv) {
  const s = MAT_SPEC[matId] || MAT_SPEC[MAT.cloth];
  const cel = smooth(-0.08, s.celSoft, ndl) * 0.72 + smooth(0.32, 0.78, ndl) * 0.28;
  const half = clamp(ndl * 0.5 + 0.5, 0, 1);
  const lit = lerp(half, cel, matId === MAT.fur ? 0.35 : matId === MAT.skin ? 0.52 : 0.68);
  const spec = Math.pow(Math.max(ndh, 0), s.specPow) * s.specStr * (0.25 + 0.75 * lit);
  const rim = Math.pow(1 - clamp(ndv, 0, 1), s.rimPow) * s.rimStr * (0.25 + 0.75 * lit);
  return { lit, spec, rim, shadowTint: s.shadowTint, specPow: s.specPow, specStr: s.specStr };
}
export function resolvePatternId(id) {
  if (typeof id === 'string') return Object.hasOwn(PATTERN, id) ? PATTERN[id] : PATTERN.none;
  const n = Number(id);
  return Number.isInteger(n) && n >= 0 && n <= PATTERN.meteor ? n : PATTERN.none;
}
export function evaluatePatternResponse(patternId, lx, ly, lz, time = 0) {
  const pat = resolvePatternId(patternId);
  if (pat === PATTERN.none) return { gain: 1, emissive: [0, 0, 0] };
  const fract = v => v - Math.floor(v);
  if (pat === PATTERN.scale) {
    const row = Math.floor(ly * 24.0);
    const sx = lx * 24.0 + Math.sin(lz * 24.0) * 0.6 + ((row & 1) ? 0.5 : 0.0);
    const fx = fract(sx) - 0.5, fy = fract(ly * 24.0) - 0.5;
    const rim = smooth(0.28, 0.50, Math.hypot(fx, fy));
    return { gain: 1.04 - 0.14 * rim, emissive: [0, 0, 0] };
  }
  if (pat === PATTERN.strata) {
    const w = Math.sin(ly * 14.0 + Math.sin(lx * 4.5 + lz * 4.5) * 0.85);
    return { gain: 0.96 + 0.12 * w, emissive: [0, 0, 0] };
  }
  if (pat === PATTERN.fur) {
    const strand = Math.sin(lx * 46.0 + Math.sin(ly * 18.0 + lz * 12.0) * 1.4);
    return { gain: 0.96 + 0.08 * strand, emissive: [0, 0, 0] };
  }
  if (pat === PATTERN.weave) {
    const w = Math.sin(lx * 34.0) * Math.sin((ly + lz) * 34.0);
    return { gain: 0.97 + 0.09 * w, emissive: [0, 0, 0] };
  }
  if (pat === PATTERN.bark) {
    const ridge = Math.sin((lx + lz) * 18.0 + Math.sin(ly * 4.0) * 1.6);
    return { gain: 0.94 + 0.14 * ridge, emissive: [0, 0, 0] };
  }
  if (pat === PATTERN.lava) {
    const v = Math.abs(Math.sin(lx * 11.0 + Math.sin(ly * 7.0 + lz * 9.0) * 1.3));
    const crack = 1.0 - smooth(0.05, 0.22, v);
    const pulse = 0.82 + 0.18 * Math.sin(time * 2.6 + ly * 3.0);
    const k = crack * 0.55 * pulse;
    return { gain: 1.0 - 0.18 * (1.0 - crack), emissive: [1.0 * k, 0.36 * k, 0.08 * k] };
  }
  if (pat === PATTERN.vein) {
    const v = Math.abs(Math.sin(lx * 16.0 - ly * 11.0 + Math.sin(lz * 13.0) * 1.1));
    const vein = 1.0 - smooth(0.03, 0.16, v);
    const k = vein * 0.16;
    return { gain: 0.96 + 0.14 * vein, emissive: [0.22 * k, 0.56 * k, 0.82 * k] };
  }
  const pit = Math.sin(lx * 15.0) * Math.sin(ly * 15.0) * Math.sin(lz * 15.0);
  const fleck = smooth(0.76, 0.94, Math.sin(lx * 29.0 + lz * 23.0) * Math.cos(ly * 31.0));
  const k = fleck * 0.35;
  return { gain: 0.92 + 0.14 * pit, emissive: [0.58 * k, 0.42 * k, 0.96 * k] };
}
export function xrayDitherMask(px, py, alpha = 0.6) {
  const a = clamp(Number.isFinite(alpha) ? alpha : 0, 0, 1);
  if (a <= 0) return false;
  if (a >= 1) return true;
  const x = ((Math.floor(px) % 4) + 4) % 4;
  const y = ((Math.floor(py) % 4) + 4) % 4;
  return (BAYER4[y * 4 + x] + 0.5) / 16.0 <= a;
}
export function resolveWaterDetail(detail = 2) {
  const d = Number.isFinite(detail) ? clamp(Math.round(detail), 0, 2) : 2;
  return WATER_DETAIL_TIERS[d];
}
export function computeOutlineWorldWidth(viewZ, viewportH, projY, outlinePx = OUTLINE_DEFAULTS.px, lineWeight = 1) {
  if (!(outlinePx > 0) || !(lineWeight > 0.001)) return 0;
  const depth = clamp(viewZ, 1.5, 65.0);
  const worldPerPx = (2.0 * depth) / Math.max(projY * viewportH, 1.0);
  return Math.min(outlinePx * lineWeight * worldPerPx, 0.14);
}
export function computeOutlineColor(baseRgb, outlineCol = OUTLINE_DEFAULTS.color, teamCol = null, teamWeight = 0) {
  const w = clamp(teamWeight || 0, 0, 1);
  const br = teamCol ? lerp(baseRgb[0], teamCol[0], w) : baseRgb[0];
  const bg = teamCol ? lerp(baseRgb[1], teamCol[1], w) : baseRgb[1];
  const bb = teamCol ? lerp(baseRgb[2], teamCol[2], w) : baseRgb[2];
  const dk = OUTLINE_DEFAULTS.bodyDarken, mx = OUTLINE_DEFAULTS.bodyMix;
  return [
    lerp(outlineCol[0], br * dk, mx),
    lerp(outlineCol[1], bg * dk, mx),
    lerp(outlineCol[2], bb * dk, mx),
  ];
}
export function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
export function hex(color, emissive = 0) {
  const n = parseInt(color.slice(1), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, emissive];
}
export const shade = (c, k) => [clamp(c[0] * k, 0, 1), clamp(c[1] * k, 0, 1), clamp(c[2] * k, 0, 1), c[3] ?? 0];

// ---- mat4 (column-major Float32Array) -------------------------------------
export const M = {
  ident(m = new Float32Array(16)) { m.fill(0); m[0] = m[5] = m[10] = m[15] = 1; return m; },
  mul(a, b, o = new Float32Array(16)) {
    const r = M._t;
    for (let c = 0; c < 4; c++) for (let w = 0; w < 4; w++)
      r[c * 4 + w] = a[w] * b[c * 4] + a[4 + w] * b[c * 4 + 1] + a[8 + w] * b[c * 4 + 2] + a[12 + w] * b[c * 4 + 3];
    o.set(r); return o;
  },
  _t: new Float32Array(16),
  trs(x, y, z, ry = 0, s = 1) { // translate * rotateY * uniform scale
    const m = new Float32Array(16), c = Math.cos(ry) * s, n = Math.sin(ry) * s;
    m[0] = c; m[2] = -n; m[5] = s; m[8] = n; m[10] = c; m[12] = x; m[13] = y; m[14] = z; m[15] = 1; return m;
  },
  translate(x, y, z, m = new Float32Array(16)) { M.ident(m); m[12] = x; m[13] = y; m[14] = z; return m; },
  scale(x, y = x, z = x, m = new Float32Array(16)) { M.ident(m); m[0] = x; m[5] = y; m[10] = z; return m; },
  rotX(a, m = new Float32Array(16)) { M.ident(m); const c = Math.cos(a), s = Math.sin(a); m[5] = c; m[6] = s; m[9] = -s; m[10] = c; return m; },
  rotY(a, m = new Float32Array(16)) { M.ident(m); const c = Math.cos(a), s = Math.sin(a); m[0] = c; m[2] = -s; m[8] = s; m[10] = c; return m; },
  rotZ(a, m = new Float32Array(16)) { M.ident(m); const c = Math.cos(a), s = Math.sin(a); m[0] = c; m[1] = s; m[4] = -s; m[5] = c; return m; },
  chain(...ms) { let r = ms[0]; for (let i = 1; i < ms.length; i++) r = M.mul(r, ms[i]); return r; },
  // rotate about a pivot: T(p) * R * T(-p)
  _pivotTranslation: new Float32Array(16),
  pivot(p, r, out = new Float32Array(16)) {
    const t = M._pivotTranslation;
    M.mul(M.translate(p[0], p[1], p[2], t), r, out);
    return M.mul(out, M.translate(-p[0], -p[1], -p[2], t), out);
  },
  perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), m = new Float32Array(16);
    m[0] = f / aspect; m[5] = f; m[10] = (far + near) / (near - far); m[11] = -1; m[14] = 2 * far * near / (near - far); return m;
  },
  ortho(l, r, b, t, n, f, m = new Float32Array(16)) {
    m.fill(0);
    const rl = 1 / (r - l), tb = 1 / (t - b), fn = 1 / (f - n);
    m[0] = 2 * rl; m[5] = 2 * tb; m[10] = -2 * fn;
    m[12] = -(r + l) * rl; m[13] = -(t + b) * tb; m[14] = -(f + n) * fn; m[15] = 1;
    return m;
  },
  lookAt(e, t, up = [0, 1, 0], m = new Float32Array(16)) {
    let zx = e[0] - t[0], zy = e[1] - t[1], zz = e[2] - t[2]; const zl = Math.hypot(zx, zy, zz); zx /= zl; zy /= zl; zz /= zl;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx; const xl = Math.hypot(xx, xy, xz); xx /= xl; xy /= xl; xz /= xl;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    m[3] = m[7] = m[11] = 0;
    m[0] = xx; m[1] = yx; m[2] = zx; m[4] = xy; m[5] = yy; m[6] = zy; m[8] = xz; m[9] = yz; m[10] = zz;
    m[12] = -(xx * e[0] + xy * e[1] + xz * e[2]); m[13] = -(yx * e[0] + yy * e[1] + yz * e[2]); m[14] = -(zx * e[0] + zy * e[1] + zz * e[2]); m[15] = 1; return m;
  },
  _cofactors: new Float64Array(12),
  invert(a, out = new Float32Array(16)) {
    const o = M._t, b = M._cofactors;
    b[0] = a[0] * a[5] - a[1] * a[4]; b[1] = a[0] * a[6] - a[2] * a[4]; b[2] = a[0] * a[7] - a[3] * a[4]; b[3] = a[1] * a[6] - a[2] * a[5];
    b[4] = a[1] * a[7] - a[3] * a[5]; b[5] = a[2] * a[7] - a[3] * a[6]; b[6] = a[8] * a[13] - a[9] * a[12]; b[7] = a[8] * a[14] - a[10] * a[12];
    b[8] = a[8] * a[15] - a[11] * a[12]; b[9] = a[9] * a[14] - a[10] * a[13]; b[10] = a[9] * a[15] - a[11] * a[13]; b[11] = a[10] * a[15] - a[11] * a[14];
    const d = 1 / (b[0] * b[11] - b[1] * b[10] + b[2] * b[9] + b[3] * b[8] - b[4] * b[7] + b[5] * b[6]);
    o[0] = (a[5] * b[11] - a[6] * b[10] + a[7] * b[9]) * d; o[1] = (a[2] * b[10] - a[1] * b[11] - a[3] * b[9]) * d;
    o[2] = (a[13] * b[5] - a[14] * b[4] + a[15] * b[3]) * d; o[3] = (a[10] * b[4] - a[9] * b[5] - a[11] * b[3]) * d;
    o[4] = (a[6] * b[8] - a[4] * b[11] - a[7] * b[7]) * d; o[5] = (a[0] * b[11] - a[2] * b[8] + a[3] * b[7]) * d;
    o[6] = (a[14] * b[2] - a[12] * b[5] - a[15] * b[1]) * d; o[7] = (a[8] * b[5] - a[10] * b[2] + a[11] * b[1]) * d;
    o[8] = (a[4] * b[10] - a[5] * b[8] + a[7] * b[6]) * d; o[9] = (a[1] * b[8] - a[0] * b[10] - a[3] * b[6]) * d;
    o[10] = (a[12] * b[4] - a[13] * b[2] + a[15] * b[0]) * d; o[11] = (a[9] * b[2] - a[8] * b[4] - a[11] * b[0]) * d;
    o[12] = (a[5] * b[7] - a[4] * b[9] - a[6] * b[6]) * d; o[13] = (a[0] * b[9] - a[1] * b[7] + a[2] * b[6]) * d;
    o[14] = (a[13] * b[1] - a[12] * b[3] - a[14] * b[0]) * d; o[15] = (a[8] * b[3] - a[9] * b[1] + a[10] * b[0]) * d;
    out.set(o); return out;
  },
  // returns [x,y,z,w] in clip space
  project(m, x, y, z) { return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14], m[3] * x + m[7] * y + m[11] * z + m[15]]; },
  det3(m) {
    return m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
  }
};

// ---- unit quaternions [x, y, z, w] for smoothstep SLERP pose blending ------
export const Q = {
  ident() { return [0, 0, 0, 1]; },
  fromEuler(rx = 0, ry = 0, rz = 0, out = [0, 0, 0, 1]) {
    // Matches M.rotY(ry) * M.rotX(rx) * M.rotZ(rz)
    const cx = Math.cos(rx * .5), sx = Math.sin(rx * .5);
    const cy = Math.cos(ry * .5), sy = Math.sin(ry * .5);
    const cz = Math.cos(rz * .5), sz = Math.sin(rz * .5);
    out[0] = cy * sx * cz + sy * cx * sz;
    out[1] = sy * cx * cz - cy * sx * sz;
    out[2] = cy * cx * sz - sy * sx * cz;
    out[3] = cy * cx * cz + sy * sx * sz;
    return out;
  },
  slerp(a, b, t, out = [0, 0, 0, 1]) {
    let bx = b[0], by = b[1], bz = b[2], bw = b[3];
    let dot = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
    if (dot < 0) { dot = -dot; bx = -bx; by = -by; bz = -bz; bw = -bw; }
    let s0, s1;
    if (dot > 0.9995) { s0 = 1 - t; s1 = t; }
    else {
      const th = Math.acos(clamp(dot, -1, 1)), inv = 1 / Math.sin(th);
      s0 = Math.sin((1 - t) * th) * inv; s1 = Math.sin(t * th) * inv;
    }
    const x = s0 * a[0] + s1 * bx, y = s0 * a[1] + s1 * by, z = s0 * a[2] + s1 * bz, w = s0 * a[3] + s1 * bw;
    const l = Math.hypot(x, y, z, w) || 1;
    out[0] = x / l; out[1] = y / l; out[2] = z / l; out[3] = w / l;
    return out;
  },
  toMat4(q, m = new Float32Array(16)) {
    const x = q[0], y = q[1], z = q[2], w = q[3];
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    m[0] = 1 - (yy + zz); m[1] = xy + wz; m[2] = xz - wy; m[3] = 0;
    m[4] = xy - wz; m[5] = 1 - (xx + zz); m[6] = yz + wx; m[7] = 0;
    m[8] = xz + wy; m[9] = yz - wx; m[10] = 1 - (xx + yy); m[11] = 0;
    m[12] = 0; m[13] = 0; m[14] = 0; m[15] = 1;
    return m;
  }
};

// ---- geometry builder ------------------------------------------------------
// Non-indexed triangles; vertex = position(3) normal(3) colour rgba(4) mat(4: matId, team, line, ao).
// Alpha channel = emissive amount (0..1) for lit meshes, negative for legacy specular, or >= 2 for baked vegetation bend.
export class Geo {
  constructor() {
    this.buf = new Float32Array(VERTEX_STRIDE * 300); this.n = 0;
    this.m = null; this.flipWinding = false;
    this.c = [1, 1, 1, 0];
    this.ms = [0, 0, 1, 1]; // [matId, teamWeight, lineWeight, ao]
    this.pat = PATTERN.none;
    this.patBuf = new Float32Array(300);
    this.hasPatterns = false;
  }
  _v(p, nr, c, mt = this.ms, pat = this.pat) { // append one vertex (14 floats) + independent pattern attribute
    if (this.n + VERTEX_STRIDE > this.buf.length) { const b = new Float32Array(this.buf.length * 2); b.set(this.buf); this.buf = b; }
    const b = this.buf, o = this.n, vi = o / VERTEX_STRIDE;
    if (vi >= this.patBuf.length) { const pb = new Float32Array(this.patBuf.length * 2); pb.set(this.patBuf); this.patBuf = pb; }
    b[o] = p[0]; b[o + 1] = p[1]; b[o + 2] = p[2];
    b[o + 3] = nr[0]; b[o + 4] = nr[1]; b[o + 5] = nr[2];
    b[o + 6] = c[0]; b[o + 7] = c[1]; b[o + 8] = c[2]; b[o + 9] = c[3] ?? 0;
    b[o + 10] = mt[0]; b[o + 11] = mt[1]; b[o + 12] = mt[2]; b[o + 13] = mt[3];
    this.patBuf[vi] = pat;
    if (pat !== PATTERN.none) this.hasPatterns = true;
    this.n = o + VERTEX_STRIDE;
  }
  color(c, emissive) { this.c = typeof c === 'string' ? hex(c, emissive ?? 0) : emissive == null ? c : [c[0], c[1], c[2], emissive]; return this; }
  mat(id) { this.ms[0] = typeof id === 'string' ? (MAT[id] ?? 0) : (id ?? 0); return this; }
  pattern(id) { this.pat = resolvePatternId(id); return this; }
  team(w = 1) { this.ms[1] = clamp(w, 0, 1); return this; }
  outline(w = 1) { this.ms[2] = Math.max(0, w); return this; }
  ao(v = 1) { this.ms[3] = clamp(v, 0, 1); return this; }
  style(o = {}) {
    if (o.mat !== undefined) this.mat(o.mat);
    if (o.pattern !== undefined) this.pattern(o.pattern);
    if (o.team !== undefined) this.team(o.team);
    if (o.line !== undefined) this.outline(o.line);
    if (o.outline !== undefined) this.outline(o.outline);
    if (o.ao !== undefined) this.ao(o.ao);
    return this;
  }
  resetStyle() { this.ms[0] = 0; this.ms[1] = 0; this.ms[2] = 1; this.ms[3] = 1; this.pat = PATTERN.none; return this; }
  at(m) { this.m = m; this.flipWinding = !!(m && M.det3(m) < 0); return this; } // local transform applied to subsequently added primitives
  _p(x, y, z) { const m = this.m; return m ? [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]] : [x, y, z]; }
  _n(x, y, z) { const m = this.m; if (!m) return [x, y, z]; const a = m[0] * x + m[4] * y + m[8] * z, b = m[1] * x + m[5] * y + m[9] * z, c = m[2] * x + m[6] * y + m[10] * z, l = Math.hypot(a, b, c) || 1; return [a / l, b / l, c / l]; }
  // raw triangle in local space with optional per-vertex normals / colours
  tri(a, b, c, na, nb, nc, ca, cb, cc) {
    const A = this._p(...a), B = this._p(...b), C = this._p(...c);
    let NA, NB, NC;
    if (na) { NA = this._n(...na); NB = this._n(...nb); NC = this._n(...nc); }
    else {
      const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (this.flipWinding) { nx = -nx; ny = -ny; nz = -nz; }
      const l = Math.hypot(nx, ny, nz) || 1; NA = NB = NC = [nx / l, ny / l, nz / l];
    }
    const cA = ca || this.c, cB = cb || this.c, cC = cc || this.c;
    if (this.flipWinding) { this._v(A, NA, cA); this._v(C, NC, cC); this._v(B, NB, cB); }
    else { this._v(A, NA, cA); this._v(B, NB, cB); this._v(C, NC, cC); }
    return this;
  }
  quad(a, b, c, d) { return this.tri(a, b, c).tri(a, c, d); }
  box(w, h, d, x = 0, y = 0, z = 0) { // centred on x,z; base at y
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y, y1 = y + h, z0 = z - d / 2, z1 = z + d / 2;
    return this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]).quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0])
      .quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]).quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0])
      .quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]).quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
  }
  // frustum / cylinder / cone along +Y, base radius r0 at y, top radius r1 at y+h
  cyl(r0, r1, h, seg = 10, x = 0, y = 0, z = 0, { caps = true, smooth: sm = true, phase = 0 } = {}) {
    for (let i = 0; i < seg; i++) {
      const a0 = phase + i / seg * TAU, a1 = phase + (i + 1) / seg * TAU, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const p0 = [x + c0 * r0, y, z + s0 * r0], p1 = [x + c1 * r0, y, z + s1 * r0], p2 = [x + c1 * r1, y + h, z + s1 * r1], p3 = [x + c0 * r1, y + h, z + s0 * r1];
      const k = (r0 - r1) / (h || 1), n0 = [c0, k, s0], n1 = [c1, k, s1];
      if (sm) { this.tri(p0, p2, p1, n0, n1, n1); if (r1 > 1e-4) this.tri(p0, p3, p2, n0, n0, n1); }
      else { this.tri(p0, p2, p1); if (r1 > 1e-4) this.tri(p0, p3, p2); }
      if (caps) { if (r1 > 1e-4) this.tri([x, y + h, z], p2, p3, [0, 1, 0], [0, 1, 0], [0, 1, 0]); if (r0 > 1e-4) this.tri([x, y, z], p0, p1, [0, -1, 0], [0, -1, 0], [0, -1, 0]); }
    }
    return this;
  }
  // ellipsoid; v0..v1 select a latitude band (0 = top pole, 1 = bottom pole)
  sphere(rx, ry = rx, rz = rx, x = 0, y = 0, z = 0, seg = 10, rings = 7, v0 = 0, v1 = 1) {
    const P = (u, v) => { const th = u * TAU, ph = v * Math.PI, sp = Math.sin(ph); return [Math.cos(th) * sp, Math.cos(ph), Math.sin(th) * sp]; };
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
      const u0 = i / seg, u1 = (i + 1) / seg, w0 = v0 + (v1 - v0) * j / rings, w1 = v0 + (v1 - v0) * (j + 1) / rings;
      const n = [P(u0, w0), P(u1, w0), P(u1, w1), P(u0, w1)], p = n.map(q => [x + q[0] * rx, y + q[1] * ry, z + q[2] * rz]);
      const nn = n.map(q => { const a = q[0] / rx, b = q[1] / ry, c = q[2] / rz, l = Math.hypot(a, b, c) || 1; return [a / l, b / l, c / l]; });
      if (w0 > 1e-4) this.tri(p[0], p[1], p[2], nn[0], nn[1], nn[2]);
      if (w1 < 1 - 1e-4) this.tri(p[0], p[2], p[3], nn[0], nn[2], nn[3]);
      else if (w0 <= 1e-4) this.tri(p[0], p[2], p[3], nn[0], nn[2], nn[3]);
    }
    return this;
  }
  // flat horizontal annulus (or disc when r0 = 0) facing up
  ring(r0, r1, seg = 32, x = 0, y = 0, z = 0, a0 = 0, a1 = TAU) {
    const up = [0, 1, 0];
    for (let i = 0; i < seg; i++) {
      const t0 = a0 + (a1 - a0) * i / seg, t1 = a0 + (a1 - a0) * (i + 1) / seg, c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1);
      const o0 = [x + c0 * r1, y, z + s0 * r1], o1 = [x + c1 * r1, y, z + s1 * r1];
      if (r0 <= 1e-5) this.tri([x, y, z], o1, o0, up, up, up);
      else { const i0 = [x + c0 * r0, y, z + s0 * r0], i1 = [x + c1 * r0, y, z + s1 * r0]; this.tri(i0, o1, o0, up, up, up).tri(i0, i1, o1, up, up, up); }
    }
    return this;
  }
  // flat ground line segment of given width (for star / rune decals)
  line(x0, z0, x1, z1, w, y = 0) {
    const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, nx = -dz / l * w / 2, nz = dx / l * w / 2, up = [0, 1, 0];
    return this.tri([x0 - nx, y, z0 - nz], [x0 + nx, y, z0 + nz], [x1 + nx, y, z1 + nz], up, up, up).tri([x0 - nx, y, z0 - nz], [x1 + nx, y, z1 + nz], [x1 - nx, y, z1 - nz], up, up, up);
  }
  // n-pointed star outline on the ground
  star(r, n = 5, w = .1, x = 0, y = 0, z = 0, phase = -Math.PI / 2, step = 2) {
    for (let i = 0; i < n; i++) { const a = phase + i * TAU / n, b = phase + (i + step) * TAU / n; this.line(x + Math.cos(a) * r, z + Math.sin(a) * r, x + Math.cos(b) * r, z + Math.sin(b) * r, w, y); }
    return this;
  }
  // extruded polygon (points [[x,z],...] in either winding) from y0 to y1
  prism(pts, y0, y1, sideColor, topColor) {
    let area = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
    const p = area > 0 ? pts.slice().reverse() : pts, keep = this.c;
    if (sideColor) this.c = sideColor;
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]); }
    if (topColor) this.c = topColor;
    let cx = 0, cz = 0; for (const q of p) { cx += q[0]; cz += q[1]; } cx /= p.length; cz /= p.length;
    // ear-free fan from centroid is adequate for the mildly concave map polygons used here
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; this.tri([cx, y1, cz], [a[0], y1, a[1]], [b[0], y1, b[1]], [0, 1, 0], [0, 1, 0], [0, 1, 0]); }
    this.c = keep; return this;
  }
  // octahedral / bipyramid crystal: n sides, radius r, total height h, girdle at fraction k
  crystal(r, h, n = 6, x = 0, y = 0, z = 0, k = .32) {
    for (let i = 0; i < n; i++) {
      const a0 = i / n * TAU, a1 = (i + 1) / n * TAU, p0 = [x + Math.cos(a0) * r, y + h * k, z + Math.sin(a0) * r], p1 = [x + Math.cos(a1) * r, y + h * k, z + Math.sin(a1) * r];
      this.tri([x, y + h, z], p1, p0).tri([x, y, z], p0, p1);
    }
    return this;
  }
  data() { return this.buf.subarray(0, this.n); }
  patternData() { return this.hasPatterns ? this.patBuf.subarray(0, this.count) : null; }
  get count() { return this.n / VERTEX_STRIDE; }
}

// ---- r169 layered jungle cliffs (visual only; convex MAP.walls footprints) ---
// Shared open-bottom, six-triangle rock template; baked into the existing
// scenery cells, so individual stones require neither a mesh nor a draw call.
const WALL_STONE_POINTS = [
  [-1, 0, -.65], [-.8, 0, .75], [.9, 0, .7], [1, 0, -.55],
  [-.48, .72, .05], [.38, .93, -.06],
];
const WALL_STONE_FACES = [[0, 1, 4], [1, 2, 5], [1, 5, 4], [2, 3, 5], [3, 0, 4], [3, 4, 5]];

/** Replace the planted wall mesh without changing its triangle or RNG budget. */
export function addJungleWall(g, pts, h, r) {
  if (pts.length < 3 || !Number.isFinite(h) || h <= .02) return false;
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  if (!Number.isFinite(area) || Math.abs(area) < 1e-6) return false;
  const p = area > 0 ? pts.slice().reverse() : pts;
  const V = p.length;
  // The live walls are convex. Let the caller keep the legacy mesh for any
  // future concave/degenerate footprint instead of bridging an outside gap.
  for (let i = 0; i < V; i++) {
    const a = p[i], b = p[(i + 1) % V], c = p[(i + 2) % V];
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) >= -1e-6) return false;
  }
  const blocks = p.map((a, i) => {
    const b = p[(i + 1) % V];
    return Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3.2));
  });
  const segments = blocks.map(n => Math.max(1, n - 1));
  const N = blocks.reduce((sum, n) => sum + n, 0);
  const S = segments.reduce((sum, n) => sum + n, 0);
  // Legacy: three rows of n quads, one mortar quad and three cap tris per edge.
  // New shell: three quad bands and one turf triangle per sample.
  const spare = 6 * N + 5 * V - 7 * S;
  if (spare < 0) return false;
  // Preserve the legacy 1.5m sampling RNG budget for later scenery props.
  // a private PRNG for the replacement, so later props keep their old seeds.
  const first = r();
  let last = first;
  const legacyN = p.reduce((sum, a, i) => {
    const b = p[(i + 1) % V];
    return sum + Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.5));
  }, 0);
  for (let i = 1; i < 3 * legacyN + V; i++) last = r();
  const rand = rng(Math.floor(first * 4294967296));
  const cx = p.reduce((sum, q) => sum + q[0], 0) / V;
  const cz = p.reduce((sum, q) => sum + q[1], 0) / V;
  const flatY = h - .02; // keep the existing tree/rock/grass planting plane
  const ring = [];
  const oldStyle = g.ms.slice();
  for (let i = 0; i < V; i++) {
    const a = p[i], b = p[(i + 1) % V];
    for (let j = 0; j < segments[i]; j++) {
      const t = j / segments[i], x = lerp(a[0], b[0], t), z = lerp(a[1], b[1], t);
      const dx = cx - x, dz = cz - z, len = Math.hypot(dx, dz);
      // Keep the ground contour exact; cut the upper corners back further
      // than the edge samples. Every raised ring stays inside the footprint.
      const inset = (d, y) => [x + dx * d / Math.max(len, .9), y, z + dz * d / Math.max(len, .9)];
      const corner = j === 0 ? 1 : 0;
      const d1 = .07 + .10 * rand() + .07 * corner;
      const d2 = d1 + .15 + .07 * rand() + .07 * corner;
      const d3 = d2 + .17 + .04 * rand();
      ring.push({
        foot: [x, 0, z],
        seam: inset(d1, h * (.27 + .19 * rand())),
        crest: inset(d2, h * (.82 + .36 * rand())),
        turf: inset(d3, flatY),
        tone: .88 + .24 * rand(),
        moss: rand(),
      });
    }
  }
  const earth = hex('#625c4f'), rock = hex('#969083');
  const grass = hex('#52763c'), moss = hex('#697b43'), soil = hex('#837454');
  const center = [cx, flatY, cz];
  const facePair = (a, b, c, d, color, tone) => {
    g.color(shade(color, tone * .91)).tri(a, b, c);
    g.color(shade(color, tone * 1.06)).tri(a, c, d);
  };
  for (let i = 0; i < S; i++) {
    const a = ring[i], b = ring[(i + 1) % S];
    // Dark basal stratum, sloping faceted main rock, then a moss/soil bevel.
    g.resetStyle().mat(MAT.rock).ao(.76);
    facePair(a.foot, b.foot, b.seam, a.seam, earth, a.tone);
    g.ao(.94);
    facePair(a.seam, b.seam, b.crest, a.crest, rock, a.tone);
    g.mat(MAT.cloth).ao(.96);
    const ca = shade(a.moss < .26 ? soil : moss, a.tone);
    const cb = shade(b.moss < .26 ? soil : moss, b.tone);
    const ta = shade(grass, a.tone), tb = shade(grass, b.tone);
    g.tri(a.crest, b.crest, b.turf, undefined, undefined, undefined, ca, cb, tb);
    g.tri(a.crest, b.turf, a.turf, undefined, undefined, undefined, ca, tb, ta);
    g.ao(1).tri(center, a.turf, b.turf, undefined, undefined, undefined, grass, ta, tb);
  }
  // Reinvest precisely the old shell's spare faces in small stones and leaf
  // clumps, without changing the cap plane or intruding into walkable paths.
  const stones = Math.floor(spare / 8), leaves = spare - stones * WALL_STONE_FACES.length;
  const clumps = Math.ceil(leaves / 4), slots = stones + clumps;
  const phase = Math.floor(rand() * S);
  const anchor = k => {
    const i = (phase + Math.floor(k * S / slots)) % S;
    const a = ring[i].turf, b = ring[(i + 1) % S].turf;
    const x = lerp((a[0] + b[0]) * .5, cx, .22), z = lerp((a[2] + b[2]) * .5, cz, .22);
    // Limit the entire decoration to the flat turf ring, not just its origin.
    let clearance = Infinity;
    for (let j = 0; j < S; j++) {
      const a = ring[j].turf, b = ring[(j + 1) % S].turf;
      const dx = b[0] - a[0], dz = b[2] - a[2];
      const t = clamp(((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz), 0, 1);
      clearance = Math.min(clearance, Math.hypot(x - a[0] - t * dx, z - a[2] - t * dz));
    }
    return [x, z, Math.min(.39, clearance * .65)];
  };
  for (let i = 0; i < stones; i++) {
    const [x, z, s] = anchor(i), yaw = rand() * TAU, c = Math.cos(yaw), sn = Math.sin(yaw);
    const points = WALL_STONE_POINTS.map(([px, py, pz]) =>
      [x + s * (px * c - pz * sn), flatY + s * py, z + s * (px * sn + pz * c)]);
    g.resetStyle().mat(MAT.rock).ao(.91);
    for (let j = 0; j < WALL_STONE_FACES.length; j++) {
      const [a, b, c] = WALL_STONE_FACES[j];
      g.color(shade(rock, .78 + .07 * j)).tri(points[a], points[b], points[c]);
    }
  }
  g.resetStyle().mat(MAT.cloth).ao(.92);
  const root = hex('#354e2b'), tip = hex('#84a64b');
  for (let i = 0; i < clumps; i++) {
    const [x, z, s] = anchor(stones + i);
    for (let j = 0; j < Math.min(4, leaves - 4 * i); j++) {
      const a = rand() * TAU, ax = Math.cos(a), az = Math.sin(a);
      const bx = x + ax * s * .25, bz = z + az * s * .25, w = s * (.14 + .08 * rand());
      const lift = s * (.55 + .45 * rand()), lean = s * .55;
      g.tri([bx - az * w, flatY, bz + ax * w], [bx + az * w, flatY, bz - ax * w],
        [bx + ax * lean, flatY + lift, bz + az * lean], undefined, undefined, undefined, root, root, tip);
    }
  }
  // Match addWall's outgoing style and last cap color for following props.
  for (let i = 0; i < oldStyle.length; i++) g.ms[i] = oldStyle[i];
  g.color(shade(hex('#b4b2aa'), .92 + last * .14));
  return true;
}

/** Smooth welded vertex normals for crack-free backface-extruded outlines. */
export function computeOutlineNormals(data, stride = VERTEX_STRIDE) {
  const count = Math.floor(data.length / stride);
  const out = new Float32Array(count * 3);
  const buckets = new Map();
  const key = (x, y, z) => `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
  for (let i = 0; i < count; i++) {
    const o = i * stride;
    const k = key(data[o], data[o + 1], data[o + 2]);
    let list = buckets.get(k);
    if (!list) { list = []; buckets.set(k, list); }
    const nx = data[o + 3], ny = data[o + 4], nz = data[o + 5];
    let dup = false;
    for (let j = 0; j < list.length; j++) {
      const q = list[j];
      if (q[0] * nx + q[1] * ny + q[2] * nz > 0.995) { dup = true; break; }
    }
    if (!dup) list.push([nx, ny, nz]);
  }
  const avg = new Map();
  for (const [k, list] of buckets) {
    let ax = 0, ay = 0, az = 0;
    for (const q of list) { ax += q[0]; ay += q[1]; az += q[2]; }
    const l = Math.hypot(ax, ay, az) || 1;
    avg.set(k, [ax / l, ay / l, az / l]);
  }
  for (let i = 0; i < count; i++) {
    const o = i * stride;
    const n = avg.get(key(data[o], data[o + 1], data[o + 2]));
    out[i * 3] = n[0]; out[i * 3 + 1] = n[1]; out[i * 3 + 2] = n[2];
  }
  return out;
}

// ---- GL wrappers -----------------------------------------------------------
// Queue both shaders and the link before asking the driver for any result.
function submitProgram(gl, vs, fs) {
  const p = gl.createProgram();
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const shader = gl.createShader(type);
      try {
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(p, shader);
      } finally {
        gl.deleteShader(shader); // Remains alive while attached.
      }
    }
    gl.linkProgram(p);
    return p;
  } catch (error) {
    gl.deleteProgram(p);
    throw error;
  }
}

// Each entry transfers ownership to program() once, on its original context.
const pendingPrograms = new WeakMap();
export function preparePrograms(gl, sources) {
  const entries = [];
  const ext = gl.getExtension('KHR_parallel_shader_compile');
  function dispose() {
    if (pendingPrograms.get(gl) === entries) pendingPrograms.delete(gl);
    for (const { p } of entries) gl.deleteProgram(p);
    entries.length = 0;
  }
  try {
    for (const [vs, fs] of sources) entries.push({ vs, fs, p: submitProgram(gl, vs, fs) });
    gl.flush();
    pendingPrograms.set(gl, entries);
  } catch (error) {
    dispose();
    throw error;
  }
  async function wait() {
    if (!ext) return;
    // Timers also run when RAF is suspended. Bound polling for broken drivers.
    const deadline = performance.now() + 4000;
    while (!gl.isContextLost() && performance.now() < deadline &&
           entries.some(({ p }) => !gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR))) {
      await new Promise(resolve => setTimeout(resolve, 16));
    }
  }
  return { wait, dispose };
}

export function program(gl, vs, fs, uniforms) {
  const entries = pendingPrograms.get(gl);
  const index = entries?.findIndex(entry => entry.vs === vs && entry.fs === fs);
  const p = index >= 0 ? entries.splice(index, 1)[0].p : submitProgram(gl, vs, fs);
  try {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const logs = Array.from(gl.getAttachedShaders?.(p) || []).map(shader => gl.getShaderInfoLog(shader));
      throw new Error('link: ' + [gl.getProgramInfoLog(p), ...logs].filter(Boolean).join('\n'));
    }
    const u = {}; for (const name of uniforms) u[name] = gl.getUniformLocation(p, name);
    return { p, u };
  } catch (error) {
    gl.deleteProgram(p);
    throw error;
  }
}
// Animated units reuse their immutable vertices in every pass. Index the existing
// streams without welding seams or reordering triangles (including outline / cloth).
export function unitVertexIndices(data, cloth = null, normals = null, patterns = null) {
  const count = data.length / VERTEX_STRIDE;
  if (count < 72 || count > 65535) return null; // small parts do not pay back the IBO
  let slots = 1; while (slots < count * 2) slots *= 2;
  const tab = new Int32Array(slots), indices = new Uint16Array(count);
  const bits = a => new Uint32Array(a.buffer, a.byteOffset, a.length);
  const v = bits(data), c = cloth && bits(cloth), n = normals && bits(normals), p = patterns && bits(patterns);
  let unique = 0;
  for (let i = 0, s = 0; i < count; i++, s += VERTEX_STRIDE) {
    // Position narrows the bucket; equality still requires every shader input.
    let h = Math.imul(v[s] ^ (v[s] >>> 16), 0x9e3779b1) ^ Math.imul(v[s+1] ^ (v[s+1] >>> 16), 0x85ebca6b) ^ v[s+2];
    h = (h ^ h >>> 16) & (slots-1);
    for (;;) {
      const j = tab[h] - 1;
      if (j < 0) { tab[h] = i+1; indices[i] = i; unique++; break; }
      if ((!c || c[i] === c[j]) && (!p || p[i] === p[j]) &&
          (!n || (n[i*3] === n[j*3] && n[i*3+1] === n[j*3+1] && n[i*3+2] === n[j*3+2]))) {
        let k = 0; while (k < VERTEX_STRIDE && v[s+k] === v[j*VERTEX_STRIDE+k]) k++;
        if (k === VERTEX_STRIDE) { indices[i] = j; break; }
      }
      h = (h + 1) & (slots-1);
    }
  }
  return unique <= count * .88 ? indices : null;
}
export function mesh(gl, geo, { outline = false, indexedUnit = false } = {}) {
  const data = geo instanceof Float32Array ? geo : geo.data(), vao = gl.createVertexArray(), buf = gl.createBuffer();
  const strideBytes = VERTEX_STRIDE * 4;
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, strideBytes, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, strideBytes, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, strideBytes, 24);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, strideBytes, 40);
  if (geo.clothWeights) {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, geo.clothWeights, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 1, gl.FLOAT, false, 0, 0);
  }
  let outBuf = null, outNormals = null;
  if (outline) {
    outNormals = computeOutlineNormals(data, VERTEX_STRIDE);
    outBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, outBuf);
    gl.bufferData(gl.ARRAY_BUFFER, outNormals, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 3, gl.FLOAT, false, 12, 0);
  }
  let patBuf = null;
  const patData = geo instanceof Float32Array ? null : (typeof geo?.patternData === 'function' ? geo.patternData() : geo?.patterns || null);
  if (patData && patData.length === data.length / VERTEX_STRIDE) {
    patBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, patBuf);
    gl.bufferData(gl.ARRAY_BUFFER, patData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 1, gl.FLOAT, false, 0, 0);
  }
  let indexBuf = null;
  if (indexedUnit && typeof gl.drawElements === 'function') {
    const idx = unitVertexIndices(data, geo.clothWeights, outNormals, patBuf && patData);
    if (idx) {
      indexBuf = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    }
  }
  gl.bindVertexArray(null);
  return { vao, buf, outBuf, patBuf, indexBuf, count: data.length / VERTEX_STRIDE, hasOutline: outline, hasPattern: !!patBuf };
}
export function canvasTexture(gl, canvas, { repeat = false, mip = true } = {}) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (mip) gl.generateMipmap(gl.TEXTURE_2D);
  return t;
}

// Directional sun vector matching MESH_FS (GAP-186 real-time shadow map).
const _sunLen = Math.hypot(-0.42, 0.80, 0.43);
export const SUN_DIR = Object.freeze([-0.42 / _sunLen, 0.80 / _sunLen, 0.43 / _sunLen]);

const _shView = new Float32Array(16), _shProj = new Float32Array(16);
/** Texel-snapped orthographic directional-light view-projection matrix centered on (cx, 0, cz). */
export function computeShadowVP(cx, cz, halfExtent = 26, mapSize = 1024, lightDir = SUN_DIR, out = new Float32Array(16)) {
  // orig-ref/index.html sI @678378, fitShadow @679845. Include the
  // ground footprint behind the target even for a narrow camera.
  const dist = 80;
  const span = (dist + halfExtent) / 2;
  const eye = [cx + lightDir[0] * dist, lightDir[1] * dist, cz + lightDir[2] * dist];
  M.lookAt(eye, [cx, 0, cz], [0, 1, 0], _shView);
  const texel = (2 * halfExtent) / Math.max(1, mapSize);
  const dx = _shView[12] - Math.round(_shView[12] / texel) * texel;
  const dy = _shView[13] - Math.round(_shView[13] / texel) * texel;
  M.ortho(-halfExtent + dx, halfExtent + dx, -halfExtent + dy, halfExtent + dy, 1, span * 2 + 20, _shProj);
  return M.mul(_shProj, _shView, out);
}

export function createDummyShadowTex(gl) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, 1, 1, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
  gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  gl.clearDepth(1.0); gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(fbo);
  return t;
}

export function createShadowTarget(gl, size) {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  const fbo = gl.createFramebuffer();
  if (!fbo) { gl.deleteTexture(tex); return null; }
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
  gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (!ok) { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); return null; }
  return { fbo, tex, size };
}

export function disposeShadowTarget(gl, target) {
  if (!target) return;
  if (target.fbo) gl.deleteFramebuffer(target.fbo);
  if (target.tex) gl.deleteTexture(target.tex);
}

function makeColorFbo(gl, w, h, withDepth = false) {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer();
  if (!fbo) { gl.deleteTexture(tex); return null; }
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  let depth = null;
  if (withDepth) {
    depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  }
  const ok = (!withDepth || depth) && gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (!ok) {
    gl.deleteFramebuffer(fbo); gl.deleteTexture(tex);
    if (depth) gl.deleteRenderbuffer(depth);
    return null;
  }
  return { fbo, tex, depth, w, h };
}

export function createPostTarget(gl, width, height, { antialias = true, bloomScale = 0.25, bloomLevels = 5 } = {}) {
  if (bloomLevels !== 4 && bloomLevels !== 5) return null;
  const w = Math.max(2, width | 0), h = Math.max(2, height | 0);
  const bw = Math.max(2, Math.round(w * bloomScale)), bh = Math.max(2, Math.round(h * bloomScale));
  let msaa = null;
  const maxSamples = antialias ? (gl.getParameter(gl.MAX_SAMPLES) || 0) : 0;
  const samples = Math.min(4, maxSamples);
  if (samples >= 2) {
    const fbo = gl.createFramebuffer();
    const color = gl.createRenderbuffer();
    const depth = gl.createRenderbuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.bindRenderbuffer(gl.RENDERBUFFER, color);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
      msaa = { fbo, color, depth, samples };
    } else {
      gl.deleteFramebuffer(fbo); gl.deleteRenderbuffer(color); gl.deleteRenderbuffer(depth);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  const scene = makeColorFbo(gl, w, h, !msaa);
  const target = { w, h, bw, bh, bloomScale, msaa, scene, levels: [] };
  if (!scene) { disposePostTarget(gl, target); return null; }
  for (let i = 0; i < bloomLevels; i++) {
    const lw = Math.max(1, bw >> i), lh = Math.max(1, bh >> i);
    const a = makeColorFbo(gl, lw, lh), b = makeColorFbo(gl, lw, lh);
    target.levels.push({ a, b });
    if (!a || !b) { disposePostTarget(gl, target); return null; }
  }
  return target;
}

export function disposePostTarget(gl, target) {
  if (!target) return;
  if (target.msaa) {
    gl.deleteFramebuffer(target.msaa.fbo);
    gl.deleteRenderbuffer(target.msaa.color);
    gl.deleteRenderbuffer(target.msaa.depth);
  }
  for (const p of [target.scene, ...target.levels.flatMap(({ a, b }) => [a, b])]) {
    if (!p) continue;
    if (p.fbo) gl.deleteFramebuffer(p.fbo);
    if (p.tex) gl.deleteTexture(p.tex);
    if (p.depth) gl.deleteRenderbuffer(p.depth);
  }
}

// ---- shaders ---------------------------------------------------------------
// Zero is the rigid joint. Positive weights interpolate adjacent cloth links.
const clothSkin = `
layout(location=5) in float aCloth;
uniform mat4 uCloth[24];
uniform bool uClothActive;
mat4 posedMatrix() {
  if (!uClothActive || aCloth < 1.0) return uM;
  int i = int(aCloth) - 1;
  float f = fract(aCloth);
  return (1.0-f)*uCloth[i] + f*uCloth[i+1];
}`;
// GAP-374 / r130. World-space phase keeps adjacent chunks coherent. Each wave stores
// angular frequency, X/Z phase gradients and displacement in world units.
const gust = [1.8, .5, .4, .08], flutter = [6.7, 2.3, -1.7, .018], crossWind = [1.1, -.35, .62, .035];
export function windOffset(x, z, time, wind = 1, windByHeight = 1) {
  const wave = ([speed, dx, dz, amplitude]) => amplitude * Math.sin(time * speed + x * dx + z * dz);
  const weight = wind * Math.max(0, windByHeight);
  return [(wave(gust) + wave(flutter)) * weight, wave(crossWind) * weight];
}
/** Low-cost quadratic grass-wall sway with rolling gust wave and arc-length vertical droop (r130). */
export function grassWallWindOffset(x, z, time, grassWind = 1, bend = 1) {
  const w = Math.max(0, Number(grassWind) || 0);
  const b = clamp(Number(bend) || 0, 0, 1.2);
  if (!(w > 0) || !(b > 0)) return [0, 0, 0];
  const flex = b * b;
  const wave = 0.55 + 0.45 * Math.sin(time * 1.35 + x * 0.24 + z * 0.19);
  const sway = Math.sin(time * 2.9 + x * 0.85 + z * 0.55) * 0.14
             + Math.sin(time * 5.6 - x * 1.3 + z * 1.1) * 0.045;
  const cross = Math.cos(time * 2.1 + x * 0.42 - z * 0.68) * 0.055;
  const dx = (0.78 * (0.09 * wave + sway) - 0.62 * cross) * w * flex;
  const dz = (0.62 * (0.09 * wave + sway) + 0.78 * cross) * w * flex;
  const dy = -Math.min((dx * dx + dz * dz) * 0.55, b * 0.18);
  return [dx, dy, dz];
}
const waveGLSL = ([speed, dx, dz, amplitude]) =>
  `${amplitude} * sin(t * ${speed} + dot(p, vec2(${dx}, ${dz})))`;
const windGLSL = `
uniform float uWind;
uniform float uGrassWind;
vec2 windOffset(vec2 p, float t) {
  float gust = ${waveGLSL(gust)};
  float flutter = ${waveGLSL(flutter)};
  float lateral = ${waveGLSL(crossWind)};
  return vec2(gust + flutter, lateral);
}
vec3 grassWallWind(vec2 p, float t, float bend, out float wave) {
  float flex = bend * bend;
  wave = 0.55 + 0.45 * sin(t * 1.35 + dot(p, vec2(0.24, 0.19)));
  float sway = sin(t * 2.9 + dot(p, vec2(0.85, 0.55))) * 0.14
             + sin(t * 5.6 + dot(p, vec2(-1.3, 1.1))) * 0.045;
  float cross = cos(t * 2.1 + dot(p, vec2(0.42, -0.68))) * 0.055;
  vec2 disp = (vec2(0.78, 0.62) * (0.09 * wave + sway) + vec2(-0.62, 0.78) * cross) * (uGrassWind * flex);
  float dip = -min(dot(disp, disp) * 0.55, bend * 0.18);
  return vec3(disp.x, dip, disp.y);
}`;
export const MESH_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec4 aCol; layout(location=3) in vec4 aMat; layout(location=6) in float aPattern;
uniform float uTime; uniform mat4 uVP, uM;
uniform mediump int uMode; uniform mediump vec4 uTint; uniform mediump vec3 uAdd; uniform mediump vec3 uEye; uniform mediump float uPull;
out vec3 vN; out vec4 vC; out vec3 vW; out vec4 vMat; out vec3 vL; out float vPattern;
${clothSkin}
${windGLSL}
void main(){ mat4 posed = posedMatrix(); vec4 w = posed * vec4(aPos, 1.0);
  if (uWind > 0.0 && aCol.a > 2.0)
    w.xz += windOffset(w.xz, uTime) * (uWind * (aCol.a - 2.0));
  float gTip = 0.0;
  if (uGrassWind > 0.0 && aCol.a > 2.0) {
    float bend = clamp(aCol.a - 2.0, 0.0, 1.2), wave = 0.0;
    vec3 gDisp = grassWallWind(w.xz, uTime, bend, wave);
    w.xyz += gDisp;
    gTip = uGrassWind * bend * bend * (wave - 0.35) * 0.14;
  }
  bool isXray = (uMode == 1) && (dot(uTint.rgb, vec3(1.0)) <= 0.001) && (dot(uAdd, vec3(1.0)) > 0.001);
  float pull = uPull > 0.0 ? uPull : (isXray ? 0.7 : 0.0);
  if (pull > 0.0) {
    vec3 toEye = uEye - w.xyz;
    float dEye = length(toEye);
    if (dEye > 0.001) w.xyz += (toEye / dEye) * pull;
  }
  vL = aPos; vW = w.xyz; vN = mat3(posed) * aNrm; vC = vec4(aCol.rgb * (1.0 + gTip), aCol.a >= 2.0 ? 0.0 : aCol.a); vMat = aMat; vPattern = aPattern; gl_Position = uVP * w; }`;
// Depth-only shadow caster pass (GAP-186): shares cloth skinning and wind bend with MESH_VS.
export const SHADOW_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=2) in vec4 aCol;
uniform float uTime; uniform mat4 uLightVP, uM;
${clothSkin}
${windGLSL}
void main(){
  mat4 posed = posedMatrix();
  vec4 w = posed * vec4(aPos, 1.0);
  if (uWind > 0.0 && aCol.a > 2.0)
    w.xz += windOffset(w.xz, uTime) * (uWind * (aCol.a - 2.0));
  if (uGrassWind > 0.0 && aCol.a > 2.0) {
    float bend = clamp(aCol.a - 2.0, 0.0, 1.2), wave = 0.0;
    w.xyz += grassWallWind(w.xz, uTime, bend, wave);
  }
  gl_Position = uLightVP * w;
}`;
export const SHADOW_FS = `#version 300 es
precision mediump float;
void main(){}`;
// GAP-186: directional shadow map sampling with hardware comparison filtering.
const shadowSample = `
uniform highp sampler2DShadow uShadowMap;
uniform highp mat4 uLightVP;
uniform highp float uShadowStrength;
uniform highp vec2 uShadowTexel;
uniform int uShadowPcf;
uniform highp float uShadowBias, uNormalBias, uShadowRadius;
float sampleShadowOcc(vec3 worldPos) {
  if (uShadowStrength <= 0.001) return 0.0;
  highp vec4 lp = uLightVP * vec4(worldPos, 1.0);
  highp vec3 sc = lp.xyz / lp.w * 0.5 + 0.5;
  if (sc.x <= 0.01 || sc.x >= 0.99 || sc.y <= 0.01 || sc.y >= 0.99 || sc.z <= 0.0 || sc.z >= 1.0) return 0.0;
  highp float refZ = sc.z + uShadowBias;
  float vis = 1.0;
  highp vec2 t = uShadowTexel * uShadowRadius;
  if (uShadowPcf == 2) {
    // Soft PCF: four overlapping bilinear comparison footprints.
    t *= 0.5;
    vis = (texture(uShadowMap, vec3(sc.xy + t, refZ))
         + texture(uShadowMap, vec3(sc.xy - t, refZ))
         + texture(uShadowMap, vec3(sc.xy + vec2(t.x, -t.y), refZ))
         + texture(uShadowMap, vec3(sc.xy + vec2(-t.x, t.y), refZ))) * 0.25;
  } else if (uShadowPcf == 1) {
    vis = texture(uShadowMap, vec3(sc.xy, refZ)) * 0.36
        + texture(uShadowMap, vec3(sc.xy + vec2( t.x,  t.y), refZ)) * 0.16
        + texture(uShadowMap, vec3(sc.xy + vec2(-t.x,  t.y), refZ)) * 0.16
        + texture(uShadowMap, vec3(sc.xy + vec2( t.x, -t.y), refZ)) * 0.16
        + texture(uShadowMap, vec3(sc.xy + vec2(-t.x, -t.y), refZ)) * 0.16;
  } else {
    vis = texture(uShadowMap, vec3(sc.xy, refZ));
  }
  float edge = min(min(sc.x, 1.0 - sc.x), min(sc.y, 1.0 - sc.y));
  float fade = smoothstep(0.01, 0.08, edge);
  return (1.0 - vis) * uShadowStrength * fade;
}`;
// uMode 0: lit, vertex alpha = emissive. uMode 1: unlit decal, vertex alpha = opacity.
const finishColor = `
uniform vec2 uViewport;
vec3 finishColor(vec3 color, float dist) {
  vec3 x = max(color, vec3(0.0)) * 1.05;
  vec3 mapped = clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0.0, 1.0);
  vec2 screen = gl_FragCoord.xy / uViewport * 2.0 - 1.0;
  return mix(mapped, vec3(.56,.64,.73), smoothstep(23.,65.,dist)*.07)
       * (1.0 - .035 * smoothstep(.48,1.8,dot(screen,screen)));
}`;
// r130: map atmosphere helpers shared across mesh and terrain shaders.
// uAtmo = (riverAnim, jungleFog, baseGlow, jungleLight); zeroed on low tier / HeroStage.
const meshAtmoGLSL = `
uniform highp vec4 uAtmo;
uniform highp float uTime;
float meshJungleZone(vec2 p) {
  float inMap = 1.0 - smoothstep(49.0, 56.0, max(abs(p.x), abs(p.y)));
  float offOuter = (1.0 - smoothstep(43.5, 47.5, abs(p.x))) * (1.0 - smoothstep(43.5, 47.5, abs(p.y)));
  float offMid = smoothstep(5.4, 9.2, abs(p.x + p.y) * 0.7071);
  float offRiv = smoothstep(4.5, 8.0, abs(p.x - p.y) * 0.7071);
  float offBlue = smoothstep(13.0, 19.0, length(p - vec2(-49.0, 49.0)));
  float offRed  = smoothstep(13.0, 19.0, length(p - vec2(49.0, -49.0)));
  return inMap * offOuter * offMid * offRiv * offBlue * offRed;
}
vec3 applyMeshAtmosphere(vec3 color, vec3 wPos, vec3 n) {
  if (uAtmo.y <= 0.001 && uAtmo.z <= 0.001 && uAtmo.w <= 0.001) return color;
  float jZone = meshJungleZone(wPos.xz);
  if (uAtmo.w > 0.001 && jZone > 0.001) {
    float lowH = 1.0 - smoothstep(0.0, 3.2, max(wPos.y, 0.0));
    float dap = 0.5 + 0.5 * sin(wPos.x * 0.34 + wPos.z * 0.27 + uTime * 0.35);
    vec3 canopyTint = mix(vec3(0.84, 0.93, 0.98), vec3(1.04, 1.02, 0.94), dap * (1.0 - lowH * 0.65));
    color *= mix(vec3(1.0), canopyTint, jZone * 0.42 * clamp(uAtmo.w, 0.0, 1.0));
  }
  if (uAtmo.y > 0.001 && jZone > 0.001) {
    float mistH = exp(-max(wPos.y, 0.0) * 0.92);
    float drift = 0.55 + 0.45 * sin(wPos.x * 0.19 - wPos.z * 0.15 + uTime * 0.45);
    float sideTint = smoothstep(-22.0, 22.0, wPos.x - wPos.z);
    vec3 fogCol = mix(vec3(0.52, 0.78, 0.80), vec3(0.72, 0.76, 0.68), sideTint);
    float fogK = jZone * mistH * (0.14 + 0.12 * drift) * clamp(uAtmo.y, 0.0, 1.0);
    color = mix(color, fogCol, clamp(fogK, 0.0, 0.26));
  }
  if (uAtmo.z > 0.001) {
    float dB = length(wPos.xz - vec2(-49.5, 49.5));
    float dR = length(wPos.xz - vec2(49.5, -49.5));
    float pulse = 0.88 + 0.12 * sin(uTime * 2.2);
    float upBounce = 0.45 + 0.55 * clamp(-n.y * 0.5 + 0.5, 0.0, 1.0);
    float hFade = exp(-max(wPos.y, 0.0) * 0.38);
    vec3 bBounce = vec3(0.18, 0.60, 1.00) * exp(-dB * dB / 95.0) * 0.20;
    vec3 rBounce = vec3(1.00, 0.30, 0.22) * exp(-dR * dR / 95.0) * 0.20;
    color += (bBounce + rBounce) * upBounce * hFade * pulse * clamp(uAtmo.z, 0.0, 1.0);
  }
  return color;
}`;
// GAP-563 (orig-ref @1121501 En) & GAP-302 (orig-ref @664420/@666469) helpers for MESH_FS.
const meshPatternXrayGLSL = `
uniform int uPatternOff;
float xrayBayer4(ivec2 p) {
  int x = p.x & 3;
  int y = p.y & 3;
  int idx = y * 4 + x;
  const float b[16] = float[16](
    0.0, 8.0, 2.0, 10.0,
    12.0, 4.0, 14.0, 6.0,
    3.0, 11.0, 1.0, 9.0,
    15.0, 7.0, 13.0, 5.0
  );
  return (b[idx] + 0.5) / 16.0;
}
float evalSurfacePattern(int pat, vec3 p, float t, out vec3 patEmit) {
  patEmit = vec3(0.0);
  if (pat <= 0) return 1.0;
  if (pat == 1) { // scale
    float row = floor(p.y * 24.0);
    float sx = p.x * 24.0 + sin(p.z * 24.0) * 0.6 + mod(row, 2.0) * 0.5;
    vec2 f = vec2(fract(sx) - 0.5, fract(p.y * 24.0) - 0.5);
    float rim = smoothstep(0.28, 0.50, length(f));
    return 1.04 - 0.14 * rim;
  }
  if (pat == 2) { // strata
    float w = sin(p.y * 14.0 + sin(p.x * 4.5 + p.z * 4.5) * 0.85);
    return 0.96 + 0.12 * w;
  }
  if (pat == 3) { // fur
    float strand = sin(p.x * 46.0 + sin(p.y * 18.0 + p.z * 12.0) * 1.4);
    return 0.96 + 0.08 * strand;
  }
  if (pat == 4) { // weave
    float w = sin(p.x * 34.0) * sin((p.y + p.z) * 34.0);
    return 0.97 + 0.09 * w;
  }
  if (pat == 5) { // bark
    float ridge = sin((p.x + p.z) * 18.0 + sin(p.y * 4.0) * 1.6);
    return 0.94 + 0.14 * ridge;
  }
  if (pat == 6) { // lava
    float v = abs(sin(p.x * 11.0 + sin(p.y * 7.0 + p.z * 9.0) * 1.3));
    float crack = 1.0 - smoothstep(0.05, 0.22, v);
    float pulse = 0.82 + 0.18 * sin(t * 2.6 + p.y * 3.0);
    patEmit = vec3(1.0, 0.36, 0.08) * (crack * 0.55 * pulse);
    return 1.0 - 0.18 * (1.0 - crack);
  }
  if (pat == 7) { // vein
    float v = abs(sin(p.x * 16.0 - p.y * 11.0 + sin(p.z * 13.0) * 1.1));
    float vein = 1.0 - smoothstep(0.03, 0.16, v);
    patEmit = vec3(0.22, 0.56, 0.82) * (vein * 0.16);
    return 0.96 + 0.14 * vein;
  }
  if (pat == 8) { // meteor
    float pit = sin(p.x * 15.0) * sin(p.y * 15.0) * sin(p.z * 15.0);
    float fleck = smoothstep(0.76, 0.94, sin(p.x * 29.0 + p.z * 23.0) * cos(p.y * 31.0));
    patEmit = vec3(0.58, 0.42, 0.96) * (fleck * 0.35);
    return 0.92 + 0.14 * pit;
  }
  return 1.0;
}`;
export const MESH_FS = `#version 300 es
precision mediump float;
in vec3 vN; in vec4 vC; in vec3 vW; in vec4 vMat; in vec3 vL; in float vPattern;
uniform vec4 uTint; uniform vec3 uAdd; uniform int uMode; uniform vec3 uEye;
uniform vec3 uTeamCol; uniform float uTeamMix; uniform float uFlash;
out vec4 o;
${shadowSample}
${meshAtmoGLSL}
${meshPatternXrayGLSL}
${finishColor}
void main(){
  vec3 albedo = mix(vC.rgb, uTeamCol, clamp(vMat.y * uTeamMix, 0.0, 1.0)) * uTint.rgb;
  if (uMode == 1) {
    bool isXray = dot(uTint.rgb, vec3(1.0)) <= 0.001 && dot(uAdd, vec3(1.0)) > 0.001;
    if (isXray) {
      float xAlpha = clamp(uTint.a, 0.0, 1.0);
      if (xrayBayer4(ivec2(gl_FragCoord.xy)) > xAlpha) discard;
      o = vec4(uAdd, xAlpha);
      return;
    }
    o = vec4(albedo + uAdd, vC.a * uTint.a);
    return;
  }
  vec3 n = normalize(vN), L = normalize(vec3(-0.42, 0.80, 0.43)), v = normalize(uEye - vW);
  if (dot(n, v) < 0.0) n = -n; // winding-agnostic: every solid is viewed from outside
  int m = int(vMat.x + 0.5);
  int pat = uPatternOff > 0 ? 0 : int(vPattern + 0.5);
  float d = dot(n, L);
  float celSoft = 0.24, specPow = 14.0, specStr = 0.06, rimPow = 3.0, rimStr = 0.18, celWeight = 0.68, specTint = 0.15;
  vec3 shCol = vec3(.76, .82, .96);
  float grain = 1.0;
  if (m == 1) { // skin: warm soft cel
    celSoft = 0.34; celWeight = 0.52; specPow = 20.0; specStr = 0.15; rimPow = 2.8; rimStr = 0.16; shCol = vec3(.87, .77, .82); specTint = 0.20;
  } else if (m == 2) { // leather: mid satin sheen
    celSoft = 0.26; specPow = 28.0; specStr = 0.28; rimPow = 2.8; rimStr = 0.22; shCol = vec3(.78, .78, .88); specTint = 0.25;
  } else if (m == 3) { // metal: crisp dual-band cel + bright metallic specular
    celSoft = 0.16; specPow = 64.0; specStr = 0.84; rimPow = 2.2; rimStr = 0.42; shCol = vec3(.72, .80, .96); specTint = 0.55;
  } else if (m == 4) { // crystal: razor highlight + luminous rim
    celSoft = 0.20; specPow = 96.0; specStr = 1.00; rimPow = 2.0; rimStr = 0.55; shCol = vec3(.78, .88, 1.0); specTint = 0.35;
  } else if (m == 5) { // fur: soft wrap lighting + velvet scatter rim + strand micro-grain
    celSoft = 0.42; celWeight = 0.35; specPow = 8.0; specStr = 0.04; rimPow = 1.9; rimStr = 0.38; shCol = vec3(.80, .80, .88); specTint = 0.10;
    if (pat != 3) grain = 0.96 + 0.05 * sin(vL.x * 46.0 + sin(vL.y * 18.0) * 1.4);
  } else if (m == 6) { // rock: matte faceted contrast
    celSoft = 0.18; specPow = 12.0; specStr = 0.05; rimPow = 3.2; rimStr = 0.10; shCol = vec3(.70, .76, .88); specTint = 0.05;
  }
  vec3 patEmit = vec3(0.0);
  if (pat > 0) grain *= evalSurfacePattern(pat, vL, uTime, patEmit);
  float cel = smoothstep(-0.08, celSoft, d) * 0.72 + smoothstep(0.32, 0.78, d) * 0.28;
  float lit = mix(clamp(d * .5 + .5, 0., 1.), cel, celWeight);
  float shOcc = sampleShadowOcc(vW + n * uNormalBias);
  float sunVis = 1.0 - shOcc;
  vec3 light = .45 * shCol + lit * sunVis * .68 * vec3(1.05, .96, .82);
  vec3 shaded = albedo * light * grain * clamp(vMat.w, 0.4, 1.0);
  float ndh = max(dot(n, normalize(v + L)), 0.0);
  float legacySpec = max(-vC.a, 0.0);
  float specAmt = max(specStr, legacySpec);
  float specP = legacySpec > specStr ? 48.0 : specPow;
  float spec = pow(ndh, specP) * specAmt * (0.25 + 0.75 * lit) * sunVis;
  vec3 specCol = mix(vec3(1.0, .96, .85), albedo * 1.25, specTint);
  shaded += spec * specCol;
  float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), rimPow);
  shaded += rim * (.25 + .75 * lit) * rimStr * vec3(1.0, .94, .82);
  vec3 c = mix(shaded, albedo * 1.25, clamp(vC.a, 0.0, 1.0)) + patEmit;
  c = applyMeshAtmosphere(c, vW, n);
  c = c * (1.0 + uFlash * 0.85) + vec3(uFlash * 0.10) + uAdd;
  o = vec4(finishColor(c, distance(uEye, vW)), uTint.a);
}`;

// Backface-extruded screen-constant pixel width outline pass (original _L @663100..664300).
export const OUTLINE_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=2) in vec4 aCol; layout(location=3) in vec4 aMat; layout(location=4) in vec3 aOutNrm;
uniform mat4 uVP, uM; uniform mediump vec2 uViewport; uniform float uProjY; uniform float uOutlinePx;
out vec3 vW; out vec4 vC; out float vTeam;
${clothSkin}
void main(){
  if (aMat.z <= 0.001 || uOutlinePx <= 0.001) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vW = vec3(0.0); vC = vec4(0.0); vTeam = 0.0; return; }
  mat4 posed = posedMatrix();
  vec4 wPos = posed * vec4(aPos, 1.0);
  vec4 clip = uVP * wPos;
  float depth = clamp(clip.w, 1.5, 65.0);
  float worldPerPx = (2.0 * depth) / max(uProjY * uViewport.y, 1.0);
  float width = min(uOutlinePx * aMat.z * worldPerPx, 0.14);
  vec3 nW = normalize(mat3(posed) * aOutNrm);
  wPos.xyz += nW * width;
  vW = wPos.xyz; vC = aCol; vTeam = aMat.y;
  gl_Position = uVP * wPos;
}`;
export const OUTLINE_FS = `#version 300 es
precision mediump float;
in vec3 vW; in vec4 vC; in float vTeam;
uniform vec4 uTint; uniform vec3 uAdd; uniform vec3 uEye;
uniform vec3 uTeamCol; uniform float uTeamMix; uniform vec3 uOutlineCol; uniform float uFlash;
out vec4 o;
${finishColor}
void main(){
  vec3 base = mix(vC.rgb, uTeamCol, clamp(vTeam * uTeamMix, 0.0, 1.0)) * uTint.rgb;
  vec3 darkBase = base * 0.38;
  vec3 c = mix(uOutlineCol, darkBase, 0.5) * (1.0 + uFlash * 0.45) + uAdd * 0.35;
  o = vec4(finishColor(c, distance(uEye, vW)), uTint.a);
}`;

export const GROUND_VS = `#version 300 es
layout(location=0) in vec3 aPos; uniform mat4 uVP; out vec2 vW;
void main(){ vW = aPos.xz; gl_Position = uVP * vec4(aPos, 1.0); }`;
// GAP-375. Share the broad octave with the ground for moving cloud shadows.
const cloudUV = `
vec2 cloudUV(vec2 p) { return (p - vec2(.72, .24) * uTime) / 224.0; }
`;
export const CLOUD_FS = `#version 300 es
precision highp float;
in vec2 vW;
uniform sampler2D uNoise;
uniform float uTime, uHeight;
uniform int uLayers;
uniform vec3 uEye, uSun, uSky, uHorizon, uZenith, uCloud;
out vec4 o;
${cloudUV}
float fbm(vec2 p) {
  return .56 * texture(uNoise, p).r + .28 * texture(uNoise, p * 2.03).r
       + .12 * texture(uNoise, p * 4.11).r + .04 * texture(uNoise, p * 8.31).r;
}
void main() {
  vec3 ray = normalize(vec3(vW.x, uHeight, vW.y) - uEye);
  float elevation = abs(ray.y);
  vec3 sky = mix(uHorizon, uSky, smoothstep(.25, .7, elevation));
  sky = mix(sky, uZenith, smoothstep(.7, 1., elevation));
  float density = fbm(cloudUV(vW));
  if (uLayers > 1) {
    float wisps = fbm((vW - vec2(1.12, -.36) * uTime) / 96.0);
    density = mix(density, wisps, .32);
  }
  float cover = smoothstep(.30, .65, density);
  float light = max(0., dot(ray, normalize(vec3(-.55, -.45, -.7))));
  float rim = 4. * cover * (1. - cover) * pow(light, 4.);
  vec3 cloud = uCloud * (.79 + .28 * density);
  o = vec4(mix(mix(sky, cloud, cover), uSun, .58 * rim), 1.);
}`;

// Approach tracks follow the gaps between the wall polygons. Mirror across both diagonals.
export function campTerrain({ x, y, radius, side }) {
  const r = rng(8201 + Math.round(radius * 100));
  const count = Math.round(radius * 5);
  const stones = Array.from({ length: count }, (_, i) => {
    const angle = (i + .3 * r()) * TAU / count;
    const d = radius + .22 + .2 * r();
    return { x: x + Math.cos(angle)*d, y: y + Math.sin(angle)*d, angle, size: .23 + .19*r() };
  });
  const trail = [];
  if (side !== 'neutral') {
    const swap = Math.abs(y) > Math.abs(x), sign = Math.sign(swap ? y : x);
    const major = Math.max(Math.abs(x), Math.abs(y));
    const route = major < 30 ? [[16,0],[12,1],[8,0]]
      : x*y < 0 ? [[32,-11],[28,-9],[23,-4],[20,0]]
      : [[32,11],[28,9],[25,6],[20,0]];
    trail.push({x,y});
    for (const [u,v] of route) trail.push({x:sign*(swap?v:u),y:sign*(swap?u:v)});
  }
  return { stones, trail };
}

// r130: terrain map atmosphere (river flow/specular reflection, jungle fog & lighting layers, base plaza glow).
// Kept in a helper template so GROUND_FS preserves its core uniform declaration block.
const groundAtmoGLSL = `
uniform vec4 uAtmo;
vec3 evalRiverAtmo(vec2 p, vec3 w, vec3 eye, float t, float depth, float shore, float flow1, float flow2, float n1, float n3) {
  if (uAtmo.x <= 0.001) return w;
  float along = dot(p, vec2(0.7071, 0.7071));
  float across = dot(p, vec2(0.7071, -0.7071));
  vec2 warp = vec2(sin(along * 0.16 - t * 0.75) * 0.045, cos(across * 0.28 + t * 0.55) * 0.03);
  vec2 rA = texture(uNoise, vec2(across * 0.24, along * 0.085 - t * 0.095) + warp).rg - 0.5;
  vec2 rB = texture(uNoise, vec2(across * 0.44 + 0.23, along * 0.165 - t * 0.145 - 0.37) - warp * 0.6).rg - 0.5;
  vec3 wN = normalize(vec3((rA.x + rB.x * 0.65) * 0.42, 1.0, (rA.y + rB.y * 0.65) * 0.42));
  vec3 V = normalize(eye - vec3(p.x, 0.0, p.y));
  vec3 L = normalize(vec3(-0.42, 0.80, 0.43));
  vec3 H = normalize(V + L);
  float ndh = max(dot(wN, H), 0.0);
  float fres = pow(1.0 - clamp(dot(wN, V), 0.0, 1.0), 2.8);
  float flowMask = smoothstep(0.30, 0.80, flow1 * 0.55 + flow2 * 0.45);
  float specBroad = pow(ndh, 22.0) * (0.16 + 0.28 * flowMask);
  float glintNoise = texture(uNoise, vec2(across * 0.68, along * 0.22 - t * 0.17)).b;
  float specGlint = pow(ndh, 88.0) * (0.65 + 1.15 * smoothstep(0.52, 0.88, glintNoise));
  float streak = smoothstep(0.58, 0.86, sin(along * 1.55 - t * 2.6 + n1 * 5.0 + rA.x * 3.8) * 0.5 + 0.5) * (0.35 + 0.65 * depth);
  vec3 skyRefl = mix(vec3(0.32, 0.68, 0.86), vec3(0.76, 0.91, 0.98), fres);
  vec3 animW = mix(w, skyRefl, fres * (0.24 + 0.22 * depth));
  animW += vec3(0.08, 0.17, 0.21) * streak * (0.45 + 0.55 * flow2);
  animW += vec3(1.00, 0.96, 0.86) * (specBroad * 0.28 + specGlint * 0.95) * (0.40 + 0.60 * depth);
  float shallowGlow = (1.0 - smoothstep(0.15, 1.85, shore)) * (0.5 + 0.5 * sin(along * 2.2 - t * 1.9 + n3 * 4.0));
  animW += vec3(0.04, 0.12, 0.11) * shallowGlow;
  return mix(w, animW, clamp(uAtmo.x, 0.0, 1.0));
}
vec3 evalJungleAtmo(vec2 p, vec3 col, vec4 a, vec4 b, float t) {
  if (uAtmo.y <= 0.001 && uAtmo.w <= 0.001) return col;
  float offLane = 1.0 - smoothstep(0.12, 0.52, a.r);
  float offPlaza = 1.0 - smoothstep(0.10, 0.48, b.g);
  float offRiver = 1.0 - smoothstep(0.14, 0.55, a.g);
  float jungle = b.b * offLane * offPlaza * offRiver;
  float riverEdge = b.b * smoothstep(0.05, 0.45, a.g) * (1.0 - smoothstep(0.55, 0.95, a.g)) * offPlaza;
  float canopy = clamp((0.97 - b.a) * 2.8 + a.b * 0.36, 0.0, 1.0);
  float clearing = smoothstep(0.42, 0.72, b.r);
  if (uAtmo.w > 0.001) {
    float dapA = texture(uNoise, p / 26.0 + vec2(t * 0.0035, -t * 0.0022)).r;
    float dapB = texture(uNoise, p / 11.5 - vec2(t * 0.0025, t * 0.0030)).g;
    float dapple = smoothstep(0.54, 0.84, dapA * 0.62 + dapB * 0.38) * (1.0 - canopy * 0.68);
    float lStr = clamp(uAtmo.w, 0.0, 1.0);
    col *= mix(vec3(1.0), vec3(0.70, 0.84, 0.94), canopy * jungle * 0.78 * lStr);
    col += vec3(0.095, 0.088, 0.038) * dapple * jungle * lStr;
    col *= 1.0 + vec3(0.04, 0.028, 0.006) * ((1.0 - jungle) + clearing * jungle * 0.65) * b.b * lStr;
  }
  if (uAtmo.y > 0.001) {
    float m1 = texture(uNoise, p / 34.0 + vec2(t * 0.007, -t * 0.0045)).r;
    float m2 = texture(uNoise, p / 16.5 + vec2(-t * 0.0055, t * 0.0065) + vec2(0.31, 0.67)).g;
    float mistPatch = smoothstep(0.30, 0.78, m1 * 0.58 + m2 * 0.42);
    float sideTint = smoothstep(-22.0, 22.0, p.x - p.y);
    vec3 fogCol = mix(vec3(0.44, 0.76, 0.80), vec3(0.68, 0.74, 0.64), sideTint);
    float corrMist = (0.07 + 0.14 * mistPatch + 0.11 * canopy) * (1.0 - clearing * 0.48);
    float fogAmt = (jungle * corrMist + riverEdge * 0.09 * mistPatch) * clamp(uAtmo.y, 0.0, 1.0);
    col = mix(col, fogCol, clamp(fogAmt, 0.0, 0.28));
  }
  return col;
}
vec3 evalBaseGlow(vec2 p, vec3 col, float plazaMask, float t) {
  if (uAtmo.z <= 0.001) return col;
  float dBlueCore = length(p - vec2(-47.0, 47.0));
  float dBlueFnt  = length(p - vec2(-54.0, 54.0));
  float dRedCore  = length(p - vec2(47.0, -47.0));
  float dRedFnt   = length(p - vec2(54.0, -54.0));
  if (min(min(dBlueCore, dBlueFnt), min(dRedCore, dRedFnt)) > 20.0) return col;
  float pulseC = 0.86 + 0.14 * sin(t * 2.1);
  float pulseF = 0.88 + 0.12 * sin(t * 2.7 + 1.1);
  float waveB = 0.5 + 0.5 * sin(dBlueCore * 1.45 - t * 2.4);
  float waveR = 0.5 + 0.5 * sin(dRedCore * 1.45 - t * 2.4);
  float blueCoreG = exp(-dBlueCore * dBlueCore / 54.0) * (0.76 + 0.24 * waveB) * pulseC;
  float blueFntG  = exp(-dBlueFnt * dBlueFnt / 34.0) * pulseF;
  float redCoreG  = exp(-dRedCore * dRedCore / 54.0) * (0.76 + 0.24 * waveR) * pulseC;
  float redFntG   = exp(-dRedFnt * dRedFnt / 34.0) * pulseF;
  float plazaW = 0.48 + 0.52 * clamp(plazaMask, 0.0, 1.0);
  vec3 blueLight = vec3(0.12, 0.52, 1.00) * blueCoreG * 0.28 + vec3(0.18, 0.64, 1.00) * blueFntG * 0.18 + vec3(1.00, 0.84, 0.44) * exp(-dBlueFnt * dBlueFnt / 14.0) * 0.08 * pulseF;
  vec3 redLight  = vec3(1.00, 0.22, 0.18) * redCoreG * 0.28  + vec3(1.00, 0.38, 0.22) * redFntG * 0.18  + vec3(1.00, 0.80, 0.42) * exp(-dRedFnt * dRedFnt / 14.0) * 0.08 * pulseF;
  return col + (blueLight + redLight) * plazaW * clamp(uAtmo.z, 0.0, 1.0);
}`;

// r147: procedural terrain detail pass (bridge deck & river shoreline dressing, bush floor layering & jungle path grain, base plaza trim).
// Kept in a helper template so GROUND_FS preserves its core uniform declaration block.
const groundDetailGLSL = `
uniform vec4 uMapDetail;
vec3 evalBridgeAndShoreDetail(vec2 p, vec3 col, float stone, float bank, float shore, float n1, float n2, float n3, float gravel) {
  if (uMapDetail.x <= 0.001) return col;
  float k = clamp(uMapDetail.x, 0.0, 1.0);
  if (stone > 0.20) {
    float u = dot(p, vec2(0.7071, -0.7071));
    float v = dot(p, vec2(0.7071,  0.7071));
    float inSpan = 1.0 - smoothstep(4.95, 5.55, abs(u));
    float inDeck = (1.0 - smoothstep(3.75, 4.35, abs(v))) * inSpan * smoothstep(0.20, 0.70, stone);
    if (inDeck > 0.001) {
      float rib = 1.0 - smoothstep(0.06, 0.22, abs(fract((u + 0.875) / 1.75) - 0.5) * 1.75);
      float curbAo = smoothstep(3.15, 4.10, abs(v));
      float runner = 1.0 - smoothstep(0.32, 0.68, abs(v));
      vec3 deck = mix(col, vec3(0.74, 0.70, 0.61) * (0.92 + 0.14 * n3), 0.36);
      deck *= 1.0 - rib * 0.15 - curbAo * 0.22;
      deck = mix(deck, vec3(0.80, 0.74, 0.56), runner * 0.18);
      col = mix(col, deck, inDeck * k);
    }
  }
  if (bank > 0.01) {
    float cob = texture(uNoise, p / 1.35 + vec2(0.17, 0.43)).a;
    float damp = (1.0 - smoothstep(-0.35, 0.45, abs(shore))) * bank;
    vec3 pebbleCol = mix(vec3(0.44, 0.43, 0.36), vec3(0.62, 0.58, 0.46), smoothstep(0.45, 0.85, cob));
    col = mix(col, pebbleCol * (0.85 + 0.24 * n2), bank * smoothstep(0.54, 0.88, gravel * 0.55 + cob * 0.45) * 0.48 * k);
    col *= 1.0 - damp * 0.18 * k;
  }
  return col;
}
vec3 evalGrassAndPathDetail(vec2 p, vec3 col, vec4 a, vec4 b, float bush, float bushEdge, float track, float leaf, float gravel, float n3) {
  if (uMapDetail.y <= 0.001 && uMapDetail.z <= 0.001) return col;
  if (uMapDetail.y > 0.001) {
    float ky = clamp(uMapDetail.y, 0.0, 1.0);
    float innerBush = smoothstep(0.55, 0.88, a.b);
    float litter = smoothstep(0.52, 0.86, texture(uNoise, p / 1.25 + vec2(0.29, 0.61)).b);
    col *= 1.0 - innerBush * 0.22 * ky;
    col = mix(col, vec3(0.24, 0.45, 0.19) * (0.86 + 0.26 * n3), bushEdge * litter * 0.42 * ky);
  }
  if (uMapDetail.z > 0.001 && track > 0.01) {
    float kz = clamp(uMapDetail.z, 0.0, 1.0);
    float edgeBand = smoothstep(0.08, 0.35, track) * (1.0 - smoothstep(0.55, 0.92, track));
    float finePeb = smoothstep(0.62, 0.90, gravel * 0.6 + leaf * 0.4);
    col = mix(col, vec3(0.42, 0.35, 0.23) * (0.88 + 0.20 * n3), edgeBand * 0.34 * kz);
    col = mix(col, vec3(0.60, 0.54, 0.41), track * finePeb * 0.32 * kz);
  }
  return col;
}
vec3 evalBasePlazaDetail(vec2 p, vec3 col, float plazaMask, float n2, float n3) {
  if (uMapDetail.w <= 0.001 || plazaMask <= 0.10) return col;
  float kw = clamp(uMapDetail.w, 0.0, 1.0) * smoothstep(0.10, 0.55, plazaMask);
  float dBlue = length(p - vec2(-47.0, 47.0));
  float dRed  = length(p - vec2(47.0, -47.0));
  float isBlue = step(dBlue, dRed);
  vec2 cPos = mix(vec2(47.0, -47.0), vec2(-47.0, 47.0), isBlue);
  vec2 rel = p - cPos;
  float dCore = length(rel);
  if (dCore > 16.0) return col;
  vec3 teamTrim = mix(vec3(0.64, 0.26, 0.22), vec3(0.24, 0.48, 0.78), isBlue);
  float ringBand = (1.0 - smoothstep(0.10, 0.38, abs(dCore - 6.2))) + (1.0 - smoothstep(0.08, 0.30, abs(dCore - 4.35))) * 0.7;
  float ang = atan(rel.y, rel.x);
  float radial = 1.0 - smoothstep(0.03, 0.11, abs(fract(ang / 0.785398 + 0.5) - 0.5));
  float inRing = smoothstep(3.6, 4.2, dCore) * (1.0 - smoothstep(6.2, 7.4, dCore));
  vec3 marble = mix(col, col * vec3(1.06, 1.04, 0.99) + vec3(0.02), 0.45 * (0.85 + 0.15 * n3));
  marble = mix(marble, vec3(0.76, 0.65, 0.38), clamp(ringBand, 0.0, 1.0) * 0.28);
  marble = mix(marble, teamTrim, radial * inRing * 0.16 * (0.85 + 0.15 * n2));
  return mix(col, marble, kw);
}`;

// GAP-194 (orig-ref/index.html @699636-700520/@1072344/@1074288): independent waterDetail 0/1/2 & procedural caustic texture hook.
// Kept in a helper template so GROUND_FS preserves its core uniform declaration block.
const groundWaterGLSL = `
uniform int uWaterMode;
uniform int uWaterDetail;
uniform int uUseCaustic;
uniform sampler2D uCaustic;
int effectiveWaterDetail(int terrainDetail) {
  return uWaterMode > 0 ? clamp(uWaterDetail, 0, 2) : clamp(terrainDetail, 0, 2);
}
float sampleWaterCaustic(float along, float across, float t, float wave, float crossWave) {
  if (uUseCaustic > 0) {
    vec2 uvA = vec2(across * 0.19 + sin(along * 0.25 - t * 0.9) * 0.04, along * 0.14 - t * 0.11);
    vec2 uvB = vec2(across * 0.27 - 0.31, along * 0.21 + t * 0.08 + 0.47);
    float cA = texture(uCaustic, uvA).r;
    float cB = texture(uCaustic, uvB).g;
    return clamp(cA * 0.65 + cB * 0.55 + cA * cB * 0.45, 0.0, 1.0);
  }
  return 1.0 - smoothstep(0.04, 0.20, abs(wave + crossWave * 0.72));
}`;

// Mask A: R lane stone, G river, B tall-grass floor. Mask B: R tracks / camp dirt / stones, G base plaza, B map interior.
// Detail comes from two small tiling textures baked once on the CPU (noise + flagstones), so the
// per-pixel cost is a handful of texture fetches: cheap on low-end phones and software GL alike.
export const GROUND_FS = `#version 300 es
precision highp float;
in vec2 vW; uniform sampler2D uMaskA, uMaskB, uNoise, uStone; uniform float uTime, uExtent; uniform int uDetail; out vec4 o;
uniform vec3 uEye;
uniform float uCloudShadow;
${cloudUV}
${shadowSample}
${groundAtmoGLSL}
${groundDetailGLSL}
${groundWaterGLSL}
${finishColor}
void main(){
  vec2 uv = vW / (uExtent * 2.0) + 0.5; vec4 a = texture(uMaskA, uv), b = texture(uMaskB, uv);
  vec4 nz = texture(uNoise, vW / 48.0); float n1 = nz.r, n2 = nz.g, n3 = texture(uNoise, vW / 8.0).g;
  float wob = (n2 - 0.5) * 0.16;
  // grass
  vec3 col = mix(vec3(0.24, 0.43, 0.22), vec3(0.32, 0.50, 0.23), smoothstep(0.25, 0.75, n1 * 0.65 + n2 * 0.35));
  col = mix(col, vec3(0.45, 0.57, 0.26), smoothstep(0.62, 0.9, n3) * 0.35);
  col *= 0.90 + 0.18 * texture(uNoise, vW / 3.4).b;
  float speck = texture(uNoise, vW / 2.3 + vec2(0.37, 0.71)).b;
  col = mix(col, vec3(0.52, 0.62, 0.30), smoothstep(0.78, 0.92, speck) * 0.18);
  col = mix(col, vec3(0.55, 0.54, 0.48), smoothstep(0.86, 0.95, texture(uNoise, vW / 1.9 + vec2(0.19, 0.53)).a) * 0.12);
  float bush = smoothstep(0.4, 0.6, a.b + wob); col = mix(col, vec3(0.20, 0.44, 0.17) * (0.85 + 0.3 * n3), bush * 0.85);
  float bushEdge = smoothstep(0.18, 0.42, a.b + wob) * (1.0 - smoothstep(0.58, 0.82, a.b + wob));
  col = mix(col, vec3(0.13, 0.30, 0.12) * (0.8 + 0.35 * n3), bushEdge * 0.55);
  float leaf = texture(uNoise, vW / 1.7).b;
  col = mix(col, vec3(0.38, 0.58, 0.24), bush * smoothstep(0.62, 0.88, leaf) * 0.28);
  col *= 1.0 - bush * (1.0 - smoothstep(0.18, 0.38, leaf)) * 0.18;
  float track = smoothstep(.07,.34,b.r+wob*.65) * (1.-bush);
  col = mix(col,vec3(.49,.42,.26)*(.82+.32*n1),track*(.52+.28*n3));
  float dirt = smoothstep(.45,.62,b.r+wob*.6);
  col = mix(col,mix(vec3(.32,.22,.15),vec3(.52,.38,.23),n1)*(.84+.32*n2),dirt);
  float gravel = texture(uNoise, vW / 1.9 + vec2(0.19, 0.53)).a;
  col = mix(col, vec3(0.48, 0.42, 0.34), dirt * smoothstep(0.72, 0.90, gravel) * 0.35);
  col *= 1.0 - dirt * smoothstep(0.75, 0.92, texture(uNoise, vW / 5.1).r) * 0.12;
  float rimRock = smoothstep(.72,.93,b.r+wob*.3);
  col = mix(col,vec3(.58,.54,.43)*(.76+.42*n3),rimRock);
  col = evalGrassAndPathDetail(vW, col, a, b, bush, bushEdge, track, leaf, gravel, n3);
  // stone lanes and base plaza: irregular flagstones
  float lane = a.r + wob + (leaf-.5)*.13;
  float stone = max(smoothstep(.34,.66,lane), smoothstep(0.45, 0.55, b.g + wob * 0.5));
  float shoulder = smoothstep(.09,.54,lane);
  col = mix(col, mix(vec3(.25,.18,.12),vec3(.31,.38,.21), smoothstep(.60,.78,n3))*(.86+.25*n2), shoulder);
  if (stone > 0.001) {
    vec4 slab = uDetail > 0 ? texture(uStone, vW / 13.0) : vec4(.68,.65,.58,1.);
    vec3 s = slab.rgb * (.92 + .14*n3);
    float seam = 1.0 - smoothstep(0.32, 0.48, dot(s, vec3(0.333)));
    s *= (1.0 - seam * 0.28) * (0.94 + 0.12 * texture(uNoise, vW / 1.4).b);
    s = mix(s, vec3(0.42, 0.50, 0.30), (1.0 - smoothstep(0.5, 0.75, max(a.r, b.g) + wob)) * 0.55); // mossy rim
    // Transverse risers on the diagonal mid lane and the two axis-aligned outer lanes.
    float road = a.r*(1.-b.g);
    float axis = abs(vW.x)>abs(vW.y) ? vW.y : vW.x;
    float run = abs(vW.x+vW.y)<7. ? (vW.x-vW.y)*.7071 : axis;
    float joint = fract((run+.045*(n2-.5))/3.25+.5)-.5;
    float lip = 1.-smoothstep(.008,.035,abs(joint-.043));
    float riser = 1.-smoothstep(.012,.045,abs(joint));
    s *= 1.+road*(lip*.16-riser*.32)*(.65+.35*n1);
    float wear = (1.-slab.a)*(.35+.65*leaf);
    float wet = a.g*(.25+.75*(1.-smoothstep(.6,1.,a.r)));
    s = mix(s,vec3(.24,.32,.19),wear*(.16+.55*(1.-a.r))*road);
    s = mix(s,s*vec3(.62,.83,.89)+vec3(.0,.035,.05),wet*road);
    col = mix(col, s, stone);
  }
  float bankDist = abs(vW.x-vW.y)*.7071;
  // Match the .86-wide water stroke in maskCanvases. Let silt and reeds break up the wet margin.
  float shore = 4.558 - bankDist + wob + (n1-.5)*.24;
  float bank = smoothstep(-1.05,-.08,shore)*(1.-stone);
  col = mix(col,vec3(.54,.53,.34),bank*(.45+.35*gravel));
  col = mix(col, mix(col,vec3(.30,.24,.18),.42)*.75,bank);
  col = evalBridgeAndShoreDetail(vW, col, stone, bank, shore, n1, n2, n3, gravel);
  float water = smoothstep(.08,.92,a.g+wob+(n1-.5)*.24)*(1.-stone);
  if (water > .001) {
    int wd = effectiveWaterDetail(uDetail);
    float depth = smoothstep(.05,4.1,shore+(n1-.5)*.65);
    vec3 w = mix(vec3(.18,.50,.58),vec3(.08,.30,.48),depth);
    float along = dot(vW,vec2(.7071,.7071)), across = dot(vW,vec2(.7071,-.7071));
    float flow1 = texture(uNoise,vec2(across*.16,along*.045-uTime*.035)).r;
    float flow2 = wd >= 1 ? texture(uNoise,vec2(across*.31+.37,along*.09-uTime*.055+.71)).g : flow1;
    float band = smoothstep(.52,.72,flow1*.6+flow2*.4);
    w = mix(w,w*1.22+vec3(.02,.05,.05),band*.45*(.35+.65*depth));
    if (wd >= 1) {
      float wave = sin(along*3.1-uTime*1.7+n2*2.);
      float crossWave = sin(across*4.6+along*.8+n3*1.8-uTime*.8);
      w += vec3(.05,.075,.08)*smoothstep(.32,.92,wave*.55+crossWave*.45);
      // Broken sky reflections stretch along the current. Caustics fade into the deep channel.
      float crest = abs(flow1-.48+(flow2-.5)*.32);
      float sky = (1.-smoothstep(.015,.095,crest))*smoothstep(.42,.78,flow2);
      w = mix(w,vec3(.34,.68,.61),.48*(1.-smoothstep(.1,1.35,shore)));
      w += vec3(.14,.19,.18)*sky;
      if (wd >= 2) {
        float sparkle = smoothstep(.78,.95,texture(uNoise,vec2(across*.55,along*.16-uTime*.09)).b)*depth;
        w += vec3(.10,.14,.13)*sparkle;
        float caustic = sampleWaterCaustic(along, across, uTime, wave, crossWave);
        w += vec3(.08,.12,.09)*caustic*(1.-depth);
      }
      w = evalRiverAtmo(vW, w, uEye, uTime, depth, shore, flow1, flow2, n1, n3);
    } else {
      w = mix(w,vec3(.34,.68,.61),.48*(1.-smoothstep(.1,1.35,shore)));
    }
    col = mix(col,w,water);
    float lap = .125+.125*sin(uTime*1.795+n2*5.+dot(vW,vec2(.23,.17)));
    float edgeW = .16+.30*n3+lap*.8;
    float foamEdge = 1.-smoothstep(edgeW*.45,edgeW,shore-.18);
    float foam = foamEdge*(.45+.55*n2);
    if (wd >= 1) {
      foam += smoothstep(.72,.93,sin((shore-uTime*.3)*5.+n3*8.)*.5+.5)*(1.-smoothstep(.45,1.5,shore))*.34;
      float drift = (1.-smoothstep(.03,.09,abs(texture(uNoise,vec2(across*.36,along*.06-uTime*.021)).b-.5)))*smoothstep(.5,.64,n1);
      foam = clamp(foam+drift*.30*(1.-depth*.5),0.,1.);
    }
    col = mix(col,vec3(.949,1.,.984),foam*water*.85);
  }
  if (uCloudShadow > 0.) col *= 1. - uCloudShadow * smoothstep(.42, .86, texture(uNoise, cloudUV(vW)).r);
  float shOcc = sampleShadowOcc(vec3(vW.x, uNormalBias, vW.y));
  if (shOcc > 0.0) col *= 1.0 - shOcc * vec3(1.08, 1.00, 0.86);
  // drifting soft light patches and the darker forest beyond the playable square
  col *= 0.94 + 0.10 * texture(uNoise, vW / 190.0 + uTime * 0.0004).r;
  col = evalJungleAtmo(vW, col, a, b, uTime);
  col = evalBasePlazaDetail(vW, col, b.g, n2, n3);
  col = evalBaseGlow(vW, col, b.g, uTime);
  col = mix(vec3(0.12, 0.26, 0.14) * (0.8 + 0.4 * n2), col, b.b);
  o = vec4(finishColor(col*b.a,distance(uEye,vec3(vW.x,0.,vW.y))), 1.0);
}`;

/** Tiling value-noise texture data: R 3-unit blotches, G fine, B grain, A water (at 48 units per tile). */
export function noiseTexture(size = 256) {
  const data = new Uint8Array(size * size * 4), periods = [16, 64, 128, 32];
  periods.forEach((period, ch) => {
    const r = rng(977 + ch * 131), lattice = new Float32Array(period * period); for (let i = 0; i < lattice.length; i++) lattice[i] = r();
    const at = (x, y) => lattice[(y % period) * period + (x % period)], k = period / size;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = x * k, fy = y * k, ix = Math.floor(fx), iy = Math.floor(fy); let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const v = lerp(lerp(at(ix, iy), at(ix + 1, iy), tx), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), tx), ty);
      data[(y * size + x) * 4 + ch] = Math.round(v * 255);
    }
  });
  return { data, size };
}
/** Tiling irregular-flagstone texture (periodic Voronoi cells with dark grout), 13 world units per tile. */
export function stoneTexture(size = 512, cells = 8) {
  return stoneTextureJob(size, cells).finish();
}

// Keep the RNG and row cursor together so entry can finish a partial bake
// without repeating work or changing even the speckle pattern.
export function stoneTextureJob(size, cells = 8) {
  const r = rng(4242), pts = [], data = new Uint8Array(size * size * 4);
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) pts.push([i + .15 + .7 * r(), j + .15 + .7 * r(), r(), r()]);
  // Resolve periodic neighbours once per cell instead of nine times per pixel.
  const neighbours = pts.map((_, index) => {
    const cx = index % cells, cy = Math.floor(index / cells), list = [];
    for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) {
      const i = (x + cells) % cells, j = (y + cells) % cells;
      const p = pts[j * cells + i];
      list.push([x - i + p[0], y - j + p[1], p[2]]);
    }
    return list;
  });
  let row = 0;
  function step(rows = 8) {
    const end = Math.min(size, row + rows);
    for (; row < end; row++) for (let x = 0; x < size; x++) {
      const y = row, fx = x / size * cells, fy = y / size * cells;
      let d1 = 9, d2 = 9, best = null, bevelDir = 0;
      for (const p of neighbours[Math.floor(fy) * cells + Math.floor(fx)]) {
        const dx = p[0] - fx, dy = p[1] - fy, d = dx * dx + dy * dy;
        if (d < d1) {
          d2 = d1; d1 = d; best = p; bevelDir = clamp((dx + dy) * 1.5, -1, 1);
        } else if (d < d2) d2 = d;
      }
      // Periodic erosion pockets chip the bevel without breaking the tile at its borders.
      const chips = Math.max(0, Math.sin(fx*TAU*3) * Math.cos(fy*TAU*4) - .55);
      const edge = Math.sqrt(d2) - Math.sqrt(d1) - chips*.21, grout = smooth(.03, .1, edge), tone = best[2], speck = .94 + .12 * r(), bevel = 1 + .19 * bevelDir * (1 - smooth(.035, .27, edge));
      const veinX = Math.abs(Math.sin((fx * 5.7 + Math.sin(fy * 3.2) * .24) * Math.PI * 2)), veinY = Math.abs(Math.sin((fy * 6.1 + Math.sin(fx * 2.7) * .22) * Math.PI * 2));
      const vein = 1 - smooth(.008, .075, Math.min(veinX, veinY)), pit = r() > .997 ? .76 : 1;
      const c = [lerp(.60, .77, tone), lerp(.57, .73, tone), lerp(.51, .65, tone)], o = (y * size + x) * 4;
      for (let k = 0; k < 3; k++) data[o + k] = Math.round(255 * lerp([.40, .39, .35][k], c[k] * speck * bevel * (1 - vein * .045) * pit, grout));
      data[o + 3] = Math.round(255 * smooth(.04,.23,edge)); // intact face coverage
    }
    return row === size;
  }
  return { step, finish() { step(size); return { data, size }; } };
}
/** Tiling procedural water-caustic texture (GAP-194, orig-ref caust 256): R primary Voronoi web, G fine secondary web, B combined filaments, A soft glow. */
export function causticTexture(size = 256) {
  const s = Math.max(16, Math.round(Number(size) || 256));
  const data = new Uint8Array(s * s * 4);
  const makeGrid = (cells, seed) => {
    const r = rng(seed), pts = [];
    for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) pts.push([i + 0.15 + 0.7 * r(), j + 0.15 + 0.7 * r()]);
    return { cells, pts };
  };
  const gA = makeGrid(8, 699636), gB = makeGrid(12, 1074288);
  const sampleWeb = ({ cells, pts }, u, v) => {
    const fx = u * cells, fy = v * cells, cx = Math.floor(fx), cy = Math.floor(fy);
    let d1 = 9, d2 = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const gx = ((cx + i) % cells + cells) % cells, gy = ((cy + j) % cells + cells) % cells;
      const p = pts[gy * cells + gx];
      const dx = (cx + i - gx) + p[0] - fx, dy = (cy + j - gy) + p[1] - fy;
      const d = dx * dx + dy * dy;
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    const edge = Math.sqrt(d2) - Math.sqrt(d1);
    const ridge = 1 - smooth(0.0, 0.26, edge);
    return ridge * ridge;
  };
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const u = x / s, v = y / s;
    const cA = sampleWeb(gA, u, v);
    const cB = sampleWeb(gB, (u + 0.37) % 1, (v + 0.61) % 1);
    const combined = clamp(cA * 0.65 + cB * 0.55 + cA * cB * 0.45, 0, 1);
    const glow = clamp((cA + cB) * 0.5, 0, 1);
    const o = (y * s + x) * 4;
    data[o] = Math.round(cA * 255);
    data[o + 1] = Math.round(cB * 255);
    data[o + 2] = Math.round(combined * 255);
    data[o + 3] = Math.round(glow * 255);
  }
  return { data, size: s };
}
export function dataTexture(gl, { data, size }) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT); gl.generateMipmap(gl.TEXTURE_2D);
  return t;
}

// Billboards / ground quads with a texture atlas-free single texture and tint.
export const FX_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec2 aUV; layout(location=2) in vec4 aCol;
uniform mat4 uVP; out vec2 vUV; out vec4 vC;
void main(){ vUV = aUV; vC = aCol; gl_Position = uVP * vec4(aPos, 1.0); }`;
export const FX_FS = `#version 300 es
precision mediump float;
in vec2 vUV; in vec4 vC; uniform sampler2D uTex; out vec4 o;
void main(){ vec4 t = texture(uTex, vUV); o = vec4(t.rgb * vC.rgb, t.a * vC.a); }`;

// Fullscreen triangle vertex shader and lightweight quarter-res bloom shaders (GAP-189).
export const POST_VS = `#version 300 es
out vec2 vUV;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  vUV = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;
export const BLOOM_EXTRACT_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform highp sampler2D uScene;
uniform vec2 uTexel;
uniform float uThreshold;
out vec4 o;
// Scene/MSAA are RGBA8. Invert the finishColor curve before thresholding
// (orig-ref/index.html @699636–700520). Limit clipped FX to avoid fireflies.
vec3 sceneLight(vec2 uv) {
  vec3 y = texture(uScene, uv).rgb;
  vec3 a = 2.51 - 2.43 * y;
  vec3 b = 0.03 - 0.59 * y;
  return min(vec3(4.0), (sqrt(b*b + 0.56*a*y) - b) / (2.1*a));
}
void main() {
  vec2 h = uTexel;
  vec3 c = (sceneLight(vUV - h) + sceneLight(vUV + h)
          + sceneLight(vUV + vec2( h.x, -h.y))
          + sceneLight(vUV + vec2(-h.x,  h.y))) * 0.25;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float peak = max(c.r, max(c.g, c.b));
  float br = mix(lum, peak, 0.55);
  float knee = max(uThreshold * 0.18, 0.01);
  float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee);
  soft = (soft * soft) / (4.0 * knee);
  float contrib = max(br - uThreshold, soft) / max(br, 1e-4);
  o = vec4(max(c * contrib, vec3(0.0)), 1.0);
}`;
export const BLOOM_BLUR_FS = `#version 300 es
precision mediump float;
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uStep;
out vec4 o;
void main() {
  vec3 sum = texture(uTex, vUV).rgb * 0.227027;
  sum += (texture(uTex, vUV + uStep * 1.384615).rgb + texture(uTex, vUV - uStep * 1.384615).rgb) * 0.316216;
  sum += (texture(uTex, vUV + uStep * 3.230769).rgb + texture(uTex, vUV - uStep * 3.230769).rgb) * 0.070270;
  o = vec4(sum, 1.0);
}`;
export const BLOOM_COMPOSITE_FS = `#version 300 es
precision mediump float;
in vec2 vUV;
uniform sampler2D uScene;
uniform sampler2D uBloom[5];
uniform int uLevels;
uniform float uIntensity;
out vec4 o;
void main() {
  vec3 scene = texture(uScene, vUV).rgb;
  vec3 bloom = texture(uBloom[0], vUV).rgb + texture(uBloom[1], vUV).rgb
             + texture(uBloom[2], vUV).rgb + texture(uBloom[3], vUV).rgb;
  if (uLevels == 5) bloom += texture(uBloom[4], vUV).rgb;
  bloom *= uIntensity / float(uLevels);
  vec3 col = scene + bloom * (1.0 - scene * 0.35);
  col = col / (1.0 + max(col - 0.92, vec3(0.0)) * 0.45);
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
