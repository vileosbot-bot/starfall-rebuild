import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../dist/blender-assets.js';
import {
  VERTEX_STRIDE, grassWallWindOffset,
  MESH_VS, MESH_FS, SHADOW_VS, GROUND_FS,
} from '../dist/glkit.js';
import {
  ATMOSPHERE_TIERS, RENDER_TIERS,
  resolveRenderProfile, evaluateJungleMistPlan, evaluateBaseAuraPlan,
  Renderer3D,
} from '../dist/render3d.js';
import { MAP } from '../dist/sim.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} !~= ${b}`);

test('r130: grassWallWindOffset pins roots, arcs downward on sway, and disables cleanly at 0', () => {
  for (const args of [[0, 1], [1, 0], [0, 0], [-1, 1], [1, -0.5]]) {
    assert.deepEqual(grassWallWindOffset(10, -6, 1.5, ...args), [0, 0, 0]);
  }
  const low = grassWallWindOffset(12, -8, 1.2, 1, 0.4);
  const tip = grassWallWindOffset(12, -8, 1.2, 1, 1.2);
  const lowMag = Math.hypot(low[0], low[2]);
  const tipMag = Math.hypot(tip[0], tip[2]);
  assert.ok(tipMag > lowMag * 4, `tip sway (${tipMag}) must bend quadratically stronger than mid (${lowMag})`);
  assert.ok(tip[1] < 0, `arc-length vertical droop must pull tip slightly down (got ${tip[1]})`);
  assert.ok(Math.abs(tip[1]) <= 1.2 * 0.18 + 1e-9);

  // Traveling wave produces distinct phases over time and space
  const t0 = grassWallWindOffset(5, 5, 0.0, 1, 1.0);
  const t1 = grassWallWindOffset(5, 5, 0.8, 1, 1.0);
  assert.ok(Math.hypot(t1[0] - t0[0], t1[2] - t0[2]) > 0.05);

  // Medium tier scales linearly by grassWind factor
  const mid = grassWallWindOffset(12, -8, 1.2, 0.5, 1.0);
  const full = grassWallWindOffset(12, -8, 1.2, 1.0, 1.0);
  near(mid[0], full[0] * 0.5, 1e-9);
  near(mid[2], full[2] * 0.5, 1e-9);
});

test('r130: GLSL shaders expose river reflection, jungle fog/lighting, grass wind and base glow contracts', () => {
  assert.match(MESH_VS, /uniform float uGrassWind;/);
  assert.match(MESH_VS, /grassWallWind\(w\.xz, uTime, bend, wave\)/);
  assert.match(SHADOW_VS, /uniform float uGrassWind;/);
  assert.match(SHADOW_VS, /grassWallWind\(w\.xz, uTime, bend, wave\)/);
  assert.match(MESH_FS, /uniform highp vec4 uAtmo;/);
  assert.match(MESH_FS, /applyMeshAtmosphere\(c, vW, n\)/);
  assert.match(GROUND_FS, /uniform vec4 uAtmo;/);
  assert.match(GROUND_FS, /evalRiverAtmo\(vW, w, uEye, uTime, depth, shore, flow1, flow2, n1, n3\)/);
  assert.match(GROUND_FS, /evalJungleAtmo\(vW, col, a, b, uTime\)/);
  assert.match(GROUND_FS, /evalBaseGlow\(vW, col, b\.g, uTime\)/);
  // All four shader features early-out cleanly when uAtmo channels are 0
  assert.match(GROUND_FS, /if \(uAtmo\.x <= 0\.001\) return w;/);
  assert.match(GROUND_FS, /if \(uAtmo\.y <= 0\.001 && uAtmo\.w <= 0\.001\) return col;/);
  assert.match(GROUND_FS, /if \(uAtmo\.z <= 0\.001\) return col;/);
});

test('r130: ATMOSPHERE_TIERS and RENDER_TIERS scale smoothly from high to medium and disable on low', () => {
  assert.equal(ATMOSPHERE_TIERS.high.atmosphere, true);
  assert.equal(ATMOSPHERE_TIERS.medium.atmosphere, true);
  assert.equal(ATMOSPHERE_TIERS.low.atmosphere, false);
  for (const ch of ['riverAnim', 'jungleFog', 'jungleLight', 'grassWind', 'windScale', 'baseGlow']) {
    assert.equal(ATMOSPHERE_TIERS.high[ch], 1);
    assert.ok(ATMOSPHERE_TIERS.medium[ch] > 0 && ATMOSPHERE_TIERS.medium[ch] < 1, `medium.${ch}`);
    assert.equal(ATMOSPHERE_TIERS.low[ch], 0, `low.${ch} must be disabled`);
    assert.equal(RENDER_TIERS.high[ch], ATMOSPHERE_TIERS.high[ch]);
    assert.equal(RENDER_TIERS.medium[ch], ATMOSPHERE_TIERS.medium[ch]);
    assert.equal(RENDER_TIERS.low[ch], ATMOSPHERE_TIERS.low[ch]);
  }
});

test('r130: resolveRenderProfile gates all atmosphere features by quality, read-only FPS tier and overrides', () => {
  const hi = resolveRenderProfile({ quality: 'high', fps: 60 });
  assert.equal(hi.effectiveTier, 'high');
  assert.equal(hi.atmosphere, true);
  assert.equal(hi.riverAnim, 1);
  assert.equal(hi.jungleFog, 1);
  assert.equal(hi.jungleLight, 1);
  assert.equal(hi.grassWind, 1);
  assert.equal(hi.baseGlow, 1);

  // FPS drop to 30-49 conservatively downgrades atmosphere to medium
  const fpsMid = resolveRenderProfile({ quality: 'high', fps: 38 });
  assert.equal(fpsMid.effectiveTier, 'medium');
  assert.equal(fpsMid.atmosphere, true);
  assert.equal(fpsMid.riverAnim, ATMOSPHERE_TIERS.medium.riverAnim);
  assert.equal(fpsMid.jungleFog, ATMOSPHERE_TIERS.medium.jungleFog);
  assert.equal(fpsMid.grassWind, ATMOSPHERE_TIERS.medium.grassWind);
  assert.equal(fpsMid.baseGlow, ATMOSPHERE_TIERS.medium.baseGlow);

  // FPS drop < 30 conservatively disables all atmosphere channels
  const fpsLow = resolveRenderProfile({ quality: 'high', fps: 22 });
  assert.equal(fpsLow.effectiveTier, 'low');
  assert.equal(fpsLow.atmosphere, false);
  for (const ch of ['riverAnim', 'jungleFog', 'jungleLight', 'grassWind', 'windScale', 'baseGlow']) {
    assert.equal(fpsLow[ch], 0, `fpsLow.${ch} must be 0`);
  }

  // High FPS never upgrades an explicit low quality user setting
  const userLow = resolveRenderProfile({ quality: 'low', fps: 120 });
  assert.equal(userLow.effectiveTier, 'low');
  assert.equal(userLow.atmosphere, false);
  assert.equal(userLow.riverAnim, 0);
  assert.equal(userLow.baseGlow, 0);

  // Master atmosphere switch turns everything off/on cleanly
  const forcedOff = resolveRenderProfile({ quality: 'high', atmosphere: false });
  assert.equal(forcedOff.atmosphere, false);
  for (const ch of ['riverAnim', 'jungleFog', 'jungleLight', 'grassWind', 'windScale', 'baseGlow']) {
    assert.equal(forcedOff[ch], 0);
  }
  const forcedOn = resolveRenderProfile({ quality: 'low', atmosphere: true });
  assert.equal(forcedOn.atmosphere, true);
  assert.equal(forcedOn.riverAnim, 1);
  assert.equal(forcedOn.jungleFog, 1);
  assert.equal(forcedOn.baseGlow, 1);

  // Per-channel overrides work independently
  const custom = resolveRenderProfile({ quality: 'high', atmosphere: false, riverAnim: true, baseGlow: 0.5 });
  assert.equal(custom.atmosphere, true);
  assert.equal(custom.riverAnim, 1);
  assert.equal(custom.baseGlow, 0.5);
  assert.equal(custom.jungleFog, 0);
  assert.equal(custom.grassWind, 0);
  assert.equal(custom.windScale, 0);
});

test('r130: jungle mist and base aura plans scale by tier, tint by team, and emit zero when off', () => {
  assert.deepEqual(evaluateJungleMistPlan(1.0, MAP.camps, 0), []);
  const nonNeutral = MAP.camps.filter(c => c.side !== 'neutral').length;
  const mistHigh = evaluateJungleMistPlan(2.0, MAP.camps, 1.0);
  const mistMed = evaluateJungleMistPlan(2.0, MAP.camps, 0.55);
  assert.equal(mistHigh.length, nonNeutral * 2);
  assert.equal(mistMed.length, nonNeutral);
  for (const p of mistHigh) {
    assert.ok(p.alpha > 0 && p.alpha <= 0.20, `mist alpha bounded: ${p.alpha}`);
    assert.ok(p.r > 2 && p.y > 0 && p.y < 0.2);
  }
  // Mist drifts deterministically with time
  const mistLater = evaluateJungleMistPlan(6.0, MAP.camps, 1.0);
  assert.ok(Math.hypot(mistLater[0].x - mistHigh[0].x, mistLater[0].z - mistHigh[0].z) > 0.1);

  assert.deepEqual(evaluateBaseAuraPlan(1.0, 'blue', MAP.cores.blue, MAP.fountains.blue, 0), { ground: [], glow: [] });
  const blueHigh = evaluateBaseAuraPlan(1.5, 'blue', MAP.cores.blue, MAP.fountains.blue, 1.0, true);
  const blueMed = evaluateBaseAuraPlan(1.5, 'blue', MAP.cores.blue, MAP.fountains.blue, 0.65, true);
  const blueDeadCore = evaluateBaseAuraPlan(1.5, 'blue', MAP.cores.blue, MAP.fountains.blue, 1.0, false);
  const redHigh = evaluateBaseAuraPlan(1.5, 'red', MAP.cores.red, MAP.fountains.red, 1.0, true);
  assert.ok(blueHigh.ground.length >= 1 && blueHigh.glow.length >= 15);
  assert.ok(blueMed.glow.length > 0 && blueMed.glow.length < blueHigh.glow.length, 'medium skips extra orbiting motes');
  assert.ok(blueDeadCore.glow.length < blueHigh.glow.length, 'destroyed core stops emitting core aura');
  // Blue base glows cyan-blue; red base glows crimson-orange
  assert.ok(blueHigh.glow[0].color[2] > blueHigh.glow[0].color[0]);
  assert.ok(redHigh.glow[0].color[0] > redHigh.glow[0].color[2]);
});

test('r130: Renderer3D wires atmosphere uniforms/FX and preserves 90000 triangle budget unchanged', () => {
  const src = readFileSync(new URL('../dist/render3d.js', import.meta.url), 'utf8');
  assert.equal(typeof Renderer3D.prototype.setAtmosphereOptions, 'function');
  assert.ok(src.includes('gl.uniform4fv(G.u.uAtmo, this._atmoVec)'));
  assert.ok(src.includes('gl.uniform1f(this.meshP.u.uGrassWind, profile.grassWind)'));
  assert.ok(src.includes('this._drawMapAtmosphereFx(fg, fa, world, T, profile, near)'));
  assert.ok(src.includes('this.stats.atmosphere = profile.atmosphere;'));
  assert.ok(src.includes('this.stats.baseGlow = profile.baseGlow;'));

  // Exact shipped static scenery count with BlenderAssets (85902 <= 90000).
  const gl = {
    createVertexArray() {}, createBuffer() {}, bindVertexArray() {}, bindBuffer() {},
    enableVertexAttribArray() {}, vertexAttribPointer() {}, bufferData() {},
  };
  const r = { gl, bound: Number(MAP.bound) };
  Renderer3D.prototype._buildScenery.call(r);
  assert.equal(r.triangles, 85902);
  assert.ok(r.triangles <= 90000, `scenery triangles ${r.triangles} must stay within 90000 budget`);
});
