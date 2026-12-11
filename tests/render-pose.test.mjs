import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyPoseOverlay, computeHitPoseAmp, SPAWN_POSE_DURATION, HIT_POSE_DURATION, computeRim, outlineColorForRim, RIM_BLESSING, RIM_FLASH_DURATION } from '../dist/render3d.js';
import { OUTLINE_DEFAULTS } from '../dist/glkit.js';

const fakePose = (action = 'idle') => ({ action, joints: Object.fromEntries(['hips','torso','head','armL','armR'].map(n => [n, [0,0,0]])), hipsOffset: [0,0,0], liftY: 0 });
const DEG = Math.PI / 180;
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-9, `${x} != ${y}`);

test('GAP-304/305 pose durations', () => {
  assert.equal(SPAWN_POSE_DURATION, 1.0);
  assert.equal(HIT_POSE_DURATION, 0.30);
});

test('GAP-304 spawn starts lowered and leaning back', () => {
  const pose = fakePose();
  assert.equal(applyPoseOverlay(pose, { spawnT: 0 }), pose);
  near(pose.hipsOffset[1], -0.34);
  near(pose.joints.torso[0], -18 * DEG);
  near(pose.joints.head[0], -10 * DEG);
  near(pose.joints.hips[0], -6 * DEG);
  near(pose.joints.head[2], 0);
  near(pose.joints.armL[2], -10 * DEG);
  near(pose.joints.armR[2], 10 * DEG);
  assert.equal(pose.action, 'idle');
});

test('GAP-304 spawn rises and shakes its head at quarter progress', () => {
  const p = 0.25, k = (1 - p) * (1 - p);
  const pose = applyPoseOverlay(fakePose(), { spawnT: p });
  near(pose.hipsOffset[1], -0.34 * k);
  near(pose.joints.torso[0], -18 * DEG * k);
  near(pose.joints.head[2], Math.sin(1.5 * Math.PI) * 6 * DEG * 0.75);
  near(pose.joints.head[1], Math.sin(0.75 * Math.PI) * 5 * DEG * 0.75);
});

test('GAP-304 finished or absent spawn leaves the pose unchanged', () => {
  for (const spawnT of [1, null, -0.1, NaN, Infinity]) {
    assert.deepEqual(applyPoseOverlay(fakePose(), { spawnT }), fakePose());
  }
  assert.deepEqual(applyPoseOverlay(fakePose()), fakePose());
});

test('GAP-305 hit pose scales and clamps its amplitude', () => {
  for (const a of [1, 0.5]) {
    const pose = applyPoseOverlay(fakePose(), { hitAmp: a });
    near(pose.joints.head[0], -14 * DEG * a);
    near(pose.joints.torso[0], -8 * DEG * a);
    near(pose.joints.hips[2], 6 * DEG * a);
    near(pose.hipsOffset[0], 0.05 * a);
    near(pose.hipsOffset[1], 0);
    near(pose.hipsOffset[2], -0.06 * a);
  }
  assert.deepEqual(applyPoseOverlay(fakePose(), { hitAmp: 0 }), fakePose());
  assert.deepEqual(applyPoseOverlay(fakePose(), { hitAmp: 2 }), applyPoseOverlay(fakePose(), { hitAmp: 1 }));
  assert.deepEqual(applyPoseOverlay(fakePose(), { hitAmp: -1 }), fakePose());
});

test('GAP-304/305 dead pose ignores both overlays', () => {
  assert.deepEqual(applyPoseOverlay(fakePose('dead'), { spawnT: 0, hitAmp: 1 }), fakePose('dead'));
});

test('GAP-304/305 spawn and hit overlays add together', () => {
  const pose = applyPoseOverlay(fakePose(), { spawnT: 0, hitAmp: 1 });
  near(pose.joints.torso[0], -26 * DEG);
  near(pose.joints.head[0], -24 * DEG);
  near(pose.hipsOffset[1], -0.34);
  near(pose.hipsOffset[0], 0.05);
});

test('GAP-305 quadratic hit pose decay', () => {
  assert.equal(computeHitPoseAmp(-0.1), 0);
  assert.equal(computeHitPoseAmp(0), 1);
  near(computeHitPoseAmp(0.15), 0.25);
  assert.equal(computeHitPoseAmp(0.30), 0);
  assert.equal(computeHitPoseAmp(NaN), 0);
});

test('GAP-304/305 render pose wiring', () => {
  const source = readFileSync(new URL('../dist/render3d.js', import.meta.url), 'utf8');
  assert.ok(source.includes('applyPoseOverlay(evaluateHeroPose(model, st), { spawnT: st.spawnT, hitAmp: st.hitAmp })'));
  assert.ok(source.includes('computeHitPoseAmp(this.time - st.lastFlashStart)'));
  assert.ok(source.includes('if (e.alive && !st.wasAlive) st.spawnT = 0;'));
  assert.ok(source.includes('spawnT: 1, wasAlive: !!e.alive,'));
});

test('GAP-303 steady blessing and minion glow', () => {
  assert.equal(RIM_BLESSING, 0.52);
  for (const blessingLeft of [80, 6]) {
    const info = computeRim({ blessingLeft });
    near(info.rim, 0.52);
    assert.deepEqual(info.gold, [0.45, 0.32, 0.10]);
    near(info.glow, 0.52);
    const minion = computeRim({ blessingLeft, isMinion: true });
    near(minion.rim, 0.52);
    near(minion.glow, 0.52 * 1.3);
  }
});

test('GAP-303 blessing pulses during its final five seconds', () => {
  near(computeRim({ blessingLeft: 5 }).rim, 0.52);
  near(computeRim({ blessingLeft: 4.5 }).rim, 0.08);
  near(computeRim({ blessingLeft: 4.75 }).rim, 0.30);
  for (const blessingLeft of [0, -1, NaN, Infinity]) {
    const info = computeRim({ blessingLeft });
    assert.equal(info.rim, 0);
    assert.equal(info.glow, 0);
  }
});

test('GAP-303 epic flash decays and competes with blessing', () => {
  assert.equal(RIM_FLASH_DURATION, 1.0);
  for (const [rimLeft, blessingLeft, rim, gold] of [
    [1, 0, 1, [1.0, 0.82, 0.35]],
    [0.5, 0, 0.5, [1.0, 0.82, 0.35]],
    [0.5, 80, 0.52, [0.45, 0.32, 0.10]],
    [0.8, 80, 0.8, [1.0, 0.82, 0.35]],
    [2, 0, 1, [1.0, 0.82, 0.35]],
  ]) {
    const info = computeRim({ blessingLeft, rimLeft });
    near(info.rim, rim);
    assert.deepEqual(info.gold, gold);
    near(info.glow, rim);
  }
});

test('GAP-303 minion glow is capped at one', () => {
  assert.equal(computeRim({ isMinion: true, rimLeft: 1 }).glow, 1);
});

test('GAP-303 outline color mixes gold without mutating the default', () => {
  const before = Array.from(OUTLINE_DEFAULTS.color);
  const dark = [0.45, 0.32, 0.10];
  const bright = [1.0, 0.82, 0.35];
  const off = outlineColorForRim(computeRim({}));
  const flash = outlineColorForRim(computeRim({ rimLeft: 1 }));
  const bless = outlineColorForRim(computeRim({ blessingLeft: 80 }));
  for (let i = 0; i < 3; i++) {
    assert.equal(off[i], before[i]);
    near(flash[i], bright[i]);
    near(bless[i], before[i] + (dark[i] - before[i]) * 0.52);
  }
  assert.notEqual(off, OUTLINE_DEFAULTS.color);
  assert.deepEqual(Array.from(OUTLINE_DEFAULTS.color), before);
});

test('GAP-303 rim wiring', () => {
  const source = readFileSync(new URL('../dist/render3d.js', import.meta.url), 'utf8');
  assert.ok(source.includes('gl.uniform3fv(u.uOutlineCol, rimCol || OUTLINE_COLOR);'));
  assert.ok(source.includes("ev.key === 'epic_slain'"));
  assert.ok(source.includes("'abyss_drake'"));
  assert.ok(source.includes('world._blessing'));
  assert.ok(source.includes("computeRim({ blessingLeft, rimLeft: this._rimFlash?.[e.team] || 0, isMinion: e.type === 'minion' })"));
});
