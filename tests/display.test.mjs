import test from 'node:test';
import assert from 'node:assert/strict';
import { DisplayPerformance, enterLandscape, resolveDisplayEffects, resolveDisplayTier } from '../dist/display.js';

test('mobile entry requests fullscreen before locking landscape', async () => {
  const calls = [];
  const root = {ownerDocument:{}, async requestFullscreen() { calls.push('fullscreen'); }};
  const orientation = {async lock(mode) { calls.push(mode); }};
  assert.equal(await enterLandscape(root,orientation,true),true);
  assert.deepEqual(calls,['fullscreen','landscape']);
  calls.length = 0;
  assert.equal(await enterLandscape(root,orientation,false),true);
  assert.deepEqual(calls,['fullscreen']);
});

test('unsupported or denied display APIs select the rotation fallback', async () => {
  const root = {ownerDocument:{}};
  assert.equal(await enterLandscape(root,undefined,true),false);
  let locked = false;
  const orientation = {lock() { locked = true; }};
  root.requestFullscreen = async () => { throw Error('denied'); };
  assert.equal(await enterLandscape(root,orientation,true),false);
  assert.equal(locked,false);
  root.requestFullscreen = async () => {};
  assert.equal(await enterLandscape(root,undefined,true),false);
  assert.equal(await enterLandscape(root,{lock:async () => { throw Error('unsupported'); }},true),false);
});

test('switching display tiers updates DPR, MSAA and ground detail together', () => {
  const high = {dprCap: 2, dpr: 2, msaaSamples: 4, groundDetail: 2};
  const medium = {dprCap: 1.5, dpr: 1.5, msaaSamples: 2, groundDetail: 1};
  const low = {dprCap: 1, dpr: 1, msaaSamples: 0, groundDetail: 0};
  for (const [quality, expected] of [
    ['high', high], ['medium', medium], ['low', low], ['medium', medium], ['high', high],
  ]) {
    assert.deepEqual(resolveDisplayTier(quality, 3), expected, quality);
  }
});

test('display DPR preserves native values below the cap and handles defaults', () => {
  assert.equal(resolveDisplayTier('medium', 1.25).dpr, 1.25);
  assert.equal(resolveDisplayTier('high', 1.8).dpr, 1.8);
  assert.equal(resolveDisplayTier('low', 0.75).dpr, 0.75);
  assert.equal(resolveDisplayTier('low', 0.25).dpr, 0.5);
  for (const deviceDpr of [undefined, 0, -1, NaN, Infinity]) {
    assert.equal(resolveDisplayTier('medium', deviceDpr).dpr, 1);
  }
  for (const quality of [undefined, 'unknown', 'toString']) {
    assert.deepEqual(resolveDisplayTier(quality), resolveDisplayTier('high'));
  }
});

test('MSAA can be explicitly switched between off, 2x and 4x within a tier', () => {
  for (const msaaSamples of [0, 2, 4, 2]) {
    assert.deepEqual(resolveDisplayTier('medium', 2, {msaaSamples}), {
      dprCap: 1.5, dpr: 1.5, msaaSamples, groundDetail: 1,
    });
  }
  assert.equal(resolveDisplayTier('high', 2, {msaaSamples: 0}).msaaSamples, 0);
  assert.equal(resolveDisplayTier('high', 2).msaaSamples, 4);
  for (const msaaSamples of [-1, 1, 3, 8, '2', null]) {
    assert.throws(() => resolveDisplayTier('high', 2, {msaaSamples}), RangeError);
  }
});

test('dynamic resolution multiplies capped or native DPR before applying the floor', () => {
  assert.deepEqual(resolveDisplayTier('high', 3, { msaaSamples: 2, resolutionScale: 0.85 }), {
    dprCap: 2, dpr: 1.7, msaaSamples: 2, groundDetail: 2,
  });
  assert.equal(resolveDisplayTier('medium', 1.25, { resolutionScale: 0.6 }).dpr, 0.75);
  assert.equal(resolveDisplayTier('low', 0.75, { resolutionScale: 0.6 }).dpr, 0.5);
  assert.equal(resolveDisplayTier('high', 3, { resolutionScale: 0.2 }).dpr, 1.2);
  assert.equal(resolveDisplayTier('high', 3, { resolutionScale: 2 }).dpr, 2);
  for (const resolutionScale of [undefined, NaN, Infinity, '0.85', null]) {
    assert.equal(resolveDisplayTier('medium', 2, { resolutionScale }).dpr, 1.5);
  }
});

test('low effects list specifies all original switches and reduced budgets', () => {
  const low = resolveDisplayEffects('low');
  assert.deepEqual(low, {
    shadows: false, shadowMapSize: 0, shadowType: 'pcfsoft', shadowRadius: 1,
    post: false, bloom: 0, bloomLevels: 0, bloomThreshold: 1.35, grade: false, haze: 0,
    pointLights: 0, foliage: 0.5, motes: 0.4, atmos: 0, waterDetail: 0,
    unitPatterns: false, unitOutlines: false, props: 0.5, sceneryRank: 1, shadowRank: 0,
    particleCapacity: 2048, particleDensity: 0.45, decalFill: 0.6,
  });
  low.shadows = true;
  assert.equal(resolveDisplayEffects('low').shadows, false);

  const medium = resolveDisplayEffects('medium');
  const high = resolveDisplayEffects('high');
  for (const effects of [medium, high]) {
    assert.deepEqual(Object.keys(effects).sort(), Object.keys(low).sort());
    for (const effect of ['shadows', 'post', 'grade', 'unitPatterns', 'unitOutlines']) {
      assert.equal(effects[effect], true, effect);
    }
  }
  assert.deepEqual([medium.particleCapacity, high.particleCapacity], [4096, 6144]);
  assert.deepEqual([medium.waterDetail, high.waterDetail], [1, 2]);
  assert.deepEqual(resolveDisplayEffects('toString'), high);
});

function sampleFrames(performance, fps, frameCount) {
  const changes = [];
  for (let frame = 1; frame <= frameCount; frame++) {
    if (performance.sampleFrame(1 / fps)) changes.push(frame);
  }
  return changes;
}

test('display FPS uses actual frame count and duration after a half-second window', () => {
  const performance = new DisplayPerformance();
  assert.equal(performance.fps, 60);
  assert.deepEqual(sampleFrames(performance, 20, 9), []);
  assert.equal(performance.fps, 60);
  assert.equal(performance.sampleFrame(0.1), false);
  assert.equal(performance.fps, 18); // 10 frames in 0.55 seconds.
  assert.deepEqual(sampleFrames(performance, 40, 19), []);
  assert.equal(performance.fps, 18);
  assert.deepEqual(sampleFrames(performance, 40, 1), []);
  assert.equal(performance.fps, 40);
  assert.equal(performance.resolutionScale, 1);
});

test('resolution steps down on the last frame of each third slow window and stops at its floor', () => {
  const performance = new DisplayPerformance();
  for (const [index, scale] of [0.85, 0.85 ** 2, 0.85 ** 3, 0.6].entries()) {
    assert.deepEqual(sampleFrames(performance, 20, 89), []);
    assert.deepEqual(sampleFrames(performance, 20, 1), [1]);
    assert.equal(performance.resolutionScale, scale, `step ${index + 1}`);
  }
  assert.deepEqual(sampleFrames(performance, 20, 180), []);
  assert.equal(performance.resolutionScale, 0.6);
});

test('resolution recovers one step on each fourth fast window and stops at full scale', () => {
  const performance = new DisplayPerformance();
  assert.deepEqual(sampleFrames(performance, 20, 360), [90, 180, 270, 360]);
  for (const scale of [0.85 ** 3, 0.85 ** 2, 0.85, 1]) {
    assert.deepEqual(sampleFrames(performance, 50, 299), []);
    assert.deepEqual(sampleFrames(performance, 50, 1), [1]);
    assert.equal(performance.resolutionScale, scale);
  }
  assert.deepEqual(sampleFrames(performance, 60, 720), []);
});

test('neutral and opposite windows interrupt streaks in both directions', () => {
  const performance = new DisplayPerformance();
  assert.deepEqual(sampleFrames(performance, 20, 60), []);
  assert.deepEqual(sampleFrames(performance, 26, 39), []); // 26 FPS is neutral.
  assert.deepEqual(sampleFrames(performance, 20, 180), [90, 180]);
  assert.equal(performance.resolutionScale, 0.85 ** 2);

  assert.deepEqual(sampleFrames(performance, 50, 225), []);
  assert.deepEqual(sampleFrames(performance, 49, 74), []);
  assert.deepEqual(sampleFrames(performance, 50, 225), []);
  assert.deepEqual(sampleFrames(performance, 20, 30), []);
  assert.deepEqual(sampleFrames(performance, 50, 299), []);
  assert.equal(performance.resolutionScale, 0.85 ** 2);
  assert.deepEqual(sampleFrames(performance, 50, 1), [1]);
  assert.equal(performance.resolutionScale, 0.85);
});

test('render interruptions clear partial windows and streaks while preserving the current scale', () => {
  const performance = new DisplayPerformance();
  assert.deepEqual(sampleFrames(performance, 20, 179), [90]);
  performance.resetSamples();
  assert.equal(performance.fps, 20);
  assert.equal(performance.resolutionScale, 0.85);
  assert.deepEqual(sampleFrames(performance, 60, 29), []);
  assert.equal(performance.fps, 20);
  assert.deepEqual(sampleFrames(performance, 60, 1), []);
  assert.equal(performance.fps, 60);
  assert.deepEqual(sampleFrames(performance, 20, 9), []);
  performance.resetSamples();
  for (const interval of [0, -1, NaN, Infinity, undefined]) {
    assert.equal(performance.sampleFrame(interval), false);
  }
  assert.deepEqual(sampleFrames(performance, 20, 89), []);
  assert.deepEqual(sampleFrames(performance, 20, 1), [1]);
  assert.equal(performance.resolutionScale, 0.85 ** 2);
});

test('disabling adaptive resolution still publishes display FPS', () => {
  const performance = new DisplayPerformance({ adaptiveResolution: false });
  assert.deepEqual(sampleFrames(performance, 20, 180), []);
  assert.equal(performance.fps, 20);
  assert.equal(performance.resolutionScale, 1);
});
