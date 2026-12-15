import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  M, SUN_DIR, computeShadowVP, createShadowTarget, createPostTarget,
  MESH_FS, GROUND_FS, SHADOW_VS, SHADOW_FS, POST_VS,
  BLOOM_EXTRACT_FS, BLOOM_BLUR_FS, BLOOM_COMPOSITE_FS,
} from '../dist/glkit.js';
import {
  RENDER_TIERS, SHADOW_HALF_EXTENT,
  fpsToTier, readFpsTierFromDom, createFpsTierState, stepFpsTierState, resolveRenderProfile,
  Renderer3D,
} from '../dist/render3d.js';

const near = (a, b, eps = 1e-5) => assert.ok(Math.abs(a - b) <= eps, `${a} !~= ${b}`);

test('GAP-186: SUN_DIR matches MESH_FS directional light and M.ortho maps frustum bounds', () => {
  const len = Math.hypot(-0.42, 0.80, 0.43);
  near(SUN_DIR[0], -0.42 / len, 1e-6);
  near(SUN_DIR[1], 0.80 / len, 1e-6);
  near(SUN_DIR[2], 0.43 / len, 1e-6);
  near(Math.hypot(...SUN_DIR), 1, 1e-6);

  const ortho = M.ortho(-10, 20, -5, 15, 2, 102);
  const lo = M.project(ortho, -10, -5, -2);
  const hi = M.project(ortho, 20, 15, -102);
  near(lo[0], -1); near(lo[1], -1); near(lo[2], -1); near(lo[3], 1);
  near(hi[0], 1); near(hi[1], 1); near(hi[2], 1); near(hi[3], 1);
});

test('GAP-186: computeShadowVP aligns caster/receiver along SUN_DIR and snaps to shadow texels', () => {
  const size = 1024;
  const vp = computeShadowVP(-20, 20, SHADOW_HALF_EXTENT, size, SUN_DIR);
  const h = 2.5;
  const landX = -20 + h * (-SUN_DIR[0] / SUN_DIR[1]);
  const landZ = 20 + h * (-SUN_DIR[2] / SUN_DIR[1]);
  const projUV = (m, x, y, z) => {
    const p = M.project(m, x, y, z);
    return [p[0] / p[3] * 0.5 + 0.5, p[1] / p[3] * 0.5 + 0.5, p[2] / p[3] * 0.5 + 0.5];
  };
  const head = projUV(vp, -20, h, 20);
  const ground = projUV(vp, landX, 0, landZ);
  near(head[0], ground[0], 1e-4);
  near(head[1], ground[1], 1e-4);
  assert.ok(head[2] > 0.05 && ground[2] < 0.95 && head[2] < ground[2],
    `caster depth (${head[2]}) must be closer than ground (${ground[2]})`);

  // Moving camera slightly should only shift a stationary point's UV by integer texels
  const vpMoved = computeShadowVP(-19.83, 20.19, SHADOW_HALF_EXTENT, size, SUN_DIR);
  const p0 = projUV(vp, -15, 0, 15);
  const p1 = projUV(vpMoved, -15, 0, 15);
  const duTexels = (p1[0] - p0[0]) * size;
  const dvTexels = (p1[1] - p0[1]) * size;
  near(duTexels, Math.round(duTexels), 1e-3);
  near(dvTexels, Math.round(dvTexels), 1e-3);
});

test('GAP-186/189: shadow and bloom GLSL shaders expose expected contracts and safe FBO fallback', () => {
  assert.match(SHADOW_VS, /uLightVP/);
  assert.match(SHADOW_VS, /posedMatrix\(\)/);
  assert.match(SHADOW_VS, /windOffset/);
  assert.match(SHADOW_FS, /void main\(\)/);
  assert.match(MESH_FS, /sampleShadowOcc\(vW \+ n \* uNormalBias\)/);
  assert.match(GROUND_FS, /sampleShadowOcc\(vec3\(vW\.x, uNormalBias, vW\.y\)\)/);
  for (const shader of [MESH_FS, GROUND_FS]) {
    assert.match(shader, /refZ = sc\.z \+ uShadowBias;/);
  }
  assert.match(POST_VS, /gl_VertexID/);
  assert.match(BLOOM_EXTRACT_FS, /uThreshold/);
  assert.match(BLOOM_BLUR_FS, /uStep/);
  assert.match(BLOOM_COMPOSITE_FS, /uIntensity/);

  // Incomplete FBO must return null and delete allocated GL objects cleanly
  let deleted = 0;
  const badGl = new Proxy({
    FRAMEBUFFER_COMPLETE: 0x8CD5,
    checkFramebufferStatus: () => 0,
    getParameter: () => 0,
    deleteFramebuffer: () => { deleted++; },
    deleteTexture: () => { deleted++; },
    deleteRenderbuffer: () => { deleted++; },
  }, {
    get: (t, k) => k in t ? t[k] : (typeof k === 'string' && k === k.toUpperCase() ? 1 : () => ({ id: 1 })),
  });
  assert.equal(createShadowTarget(badGl, 512), null);
  assert.ok(deleted >= 2);
  deleted = 0;
  assert.equal(createPostTarget(badGl, 640, 360), null);
  assert.ok(deleted >= 2);
});

test('GAP-186/189: render tier presets configure real-time shadow, blob fallback and bloom per tier', () => {
  assert.equal(RENDER_TIERS.high.shadow, true);
  assert.equal(RENDER_TIERS.high.shadowSize, 2048);
  assert.equal(RENDER_TIERS.high.shadowPcf, true);
  assert.equal(RENDER_TIERS.high.blobFallback, false);
  assert.equal(RENDER_TIERS.high.bloom, true);
  assert.ok(RENDER_TIERS.high.bloomIntensity > 0);
  assert.equal(RENDER_TIERS.high.bloomScale, 0.25);

  assert.equal(RENDER_TIERS.medium.shadow, true);
  assert.equal(RENDER_TIERS.medium.shadowSize, 1024);
  assert.equal(RENDER_TIERS.medium.blobFallback, false);
  assert.equal(RENDER_TIERS.medium.bloom, true);
  assert.equal(RENDER_TIERS.medium.bloomIntensity, 0.4);
  assert.equal(RENDER_TIERS.medium.bloomLevels, 4);

  assert.equal(RENDER_TIERS.low.shadow, false);
  assert.equal(RENDER_TIERS.low.shadowSize, 0);
  assert.equal(RENDER_TIERS.low.blobFallback, true);
  assert.equal(RENDER_TIERS.low.bloom, false);
  assert.equal(RENDER_TIERS.low.bloomIntensity, 0);
});

test('GAP-186/189: FPS tier mapping and read-only #fps DOM reader match app.js fpsClass grades', () => {
  for (const [fps, tier] of [[60, 'high'], [50, 'high'], [49, 'medium'], [30, 'medium'], [29, 'low'], [0, 'low'], [-1, null], [NaN, null], [Infinity, null]]) {
    assert.equal(fpsToTier(fps), tier);
  }
  const makeDoc = (className, textContent) => ({
    getElementById: id => id === 'fps' ? Object.freeze({ className, textContent }) : null,
  });
  assert.equal(readFpsTierFromDom(makeDoc('fps is-low', '22 FPS')), 'low');
  assert.equal(readFpsTierFromDom(makeDoc('fps is-mid', '38 FPS')), 'medium');
  assert.equal(readFpsTierFromDom(makeDoc('fps', '60 FPS')), 'high');
  assert.equal(readFpsTierFromDom(makeDoc('fps', '24 FPS')), 'low');
  assert.equal(readFpsTierFromDom(makeDoc('fps', '')), null);
  assert.equal(readFpsTierFromDom(null), null);
});

test('GAP-186/189: FPS hysteresis ignores warmup and stabilizes downgrade/upgrade transitions', () => {
  const st = createFpsTierState();
  // During first 2s warmup, even low samples do not flip tier (protects startup & frozen tests)
  for (let i = 0; i < 15; i++) assert.equal(stepFpsTierState(st, 'low', 0.1), null);
  // After 2s warmup + 2s sustained low -> downgrades to 'low'
  for (let i = 0; i < 6; i++) stepFpsTierState(st, 'low', 0.1); // crosses 2.0s liveSec
  assert.equal(st.tier, null);
  for (let i = 0; i < 20; i++) stepFpsTierState(st, 'low', 0.1);
  assert.equal(st.tier, 'low');

  // Brief high spike (< 4s) does not immediately restore
  for (let i = 0; i < 20; i++) stepFpsTierState(st, 'high', 0.1);
  assert.equal(st.tier, 'low');
  // Sustained high (>= 4s) restores to 'high'
  for (let i = 0; i < 25; i++) stepFpsTierState(st, 'high', 0.1);
  assert.equal(st.tier, 'high');
});

test('GAP-186/189: resolveRenderProfile merges quality, FPS tier and explicit overrides conservatively', () => {
  const hi = resolveRenderProfile({ quality: 'high', fps: 60 });
  assert.equal(hi.effectiveTier, 'high');
  assert.equal(hi.shadow, true); assert.equal(hi.blobFallback, false); assert.equal(hi.bloom, true);

  const midFromFps = resolveRenderProfile({ quality: 'high', fps: 40 });
  assert.equal(midFromFps.effectiveTier, 'medium');
  assert.equal(midFromFps.shadow, true); assert.equal(midFromFps.shadowSize, 1024); assert.equal(midFromFps.bloom, true);

  const lowFromFps = resolveRenderProfile({ quality: 'high', fps: 20 });
  assert.equal(lowFromFps.effectiveTier, 'low');
  assert.equal(lowFromFps.shadow, false); assert.equal(lowFromFps.blobFallback, true); assert.equal(lowFromFps.bloom, false);

  // High FPS never upgrades an explicit low quality setting
  const lowUser = resolveRenderProfile({ quality: 'low', fps: 120 });
  assert.equal(lowUser.effectiveTier, 'low');
  assert.equal(lowUser.shadow, false); assert.equal(lowUser.blobFallback, true); assert.equal(lowUser.bloom, false);

  // Explicit on/off overrides work for comparison and debugging
  const forcedOff = resolveRenderProfile({ quality: 'high', shadows: false, bloom: false });
  assert.equal(forcedOff.shadow, false); assert.equal(forcedOff.blobFallback, true); assert.equal(forcedOff.bloom, false);

  const forcedOn = resolveRenderProfile({ quality: 'low', shadows: true, bloom: true });
  assert.equal(forcedOn.shadow, true); assert.equal(forcedOn.blobFallback, false); assert.equal(forcedOn.bloom, true);
  assert.ok(forcedOn.shadowSize >= 512 && forcedOn.bloomIntensity > 0);
});

test('GAP-186/189: Renderer3D wires shadow pass, bloom pass, blob fallback and read-only FPS state', () => {
  const src = readFileSync(new URL('../dist/render3d.js', import.meta.url), 'utf8');
  assert.equal(typeof Renderer3D.prototype.setPostOptions, 'function');
  assert.ok(src.includes('this._renderShadowPass('));
  assert.ok(src.includes('this._applyBloomPass('));
  assert.ok(src.includes('const useBlobFallback = profile.blobFallback || !shadowActive;'));
  assert.ok(src.includes('if (useBlobFallback) {'));
  assert.ok(src.includes('readFpsTierFromDom()'));
  assert.ok(src.includes('this.stats.shadow = shadowActive;'));
  assert.ok(src.includes('this.stats.bloom = !!postTarget;'));
});
