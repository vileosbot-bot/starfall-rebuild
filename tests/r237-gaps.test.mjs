import test from 'node:test';
import assert from 'node:assert/strict';
import '../dist/blender-assets.js';
import { M } from '../dist/glkit.js';
import { resolveDisplayEffects } from '../dist/display.js';
import { HEROES, MAP } from '../dist/sim.js';
import {
  CAMERA_FOV,
  CAMERA_MAX_FOV,
  CAMERA_MIN_HALF_SPAN,
  MAP_TRIANGLE_BUDGET,
  REACH_ENTER_RATE,
  REACH_RESET_RATE,
  RENDER_TIERS,
  SCENERY_DENSITY_TIERS,
  TALL_DIST_SCALE,
  TALL_ENTER_RANGE,
  TALL_EPIC_RADIUS,
  TALL_EXIT_RANGE,
  TALL_FOCUS_OFFSET,
  TALL_MIN_RADIUS,
  TALL_SMOOTH_RATE,
  Renderer3D,
  computeCameraLens,
  resolveRenderProfile,
  sceneryDensityBucket,
  sceneryDrawCount,
} from '../dist/render3d.js';

const DEG = Math.PI / 180;

function close(actual, expected, tol = 1e-4, msg = '') {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg ? msg + ': ' : ''}${actual} expected ${expected} (±${tol})`);
}

function makeCamera(hero = { x: 10, y: -6, alive: true, radius: 0.6 }) {
  const r = Object.create(Renderer3D.prototype);
  Object.assign(r, {
    canvas: {},
    camera: { x: hero.x, y: hero.y },
    bound: Number(MAP.bound),
    manualTime: 0,
    reachX: 0,
    reachZ: 0,
    reachWantX: 0,
    reachWantZ: 0,
    tallWant: 0,
    tallK: 0,
    view: M.ident(),
    vp: M.ident(),
    ivp: M.ident(),
    cameraShake: { enabled: true, trauma: 0, time: 0, offset: { x: 0, y: 0, roll: 0 } },
  });
  r.cameraDistance = 'near'; // Original 27.5 framing is now the near preset.
  r.resize(1280, 720);
  return r;
}

function groundCenter(r) {
  return r.screenToWorld(r.width / 2, r.height / 2);
}

test('GAP-110: applyLens widens FOV up to 44° and pulls back distance to keep horizontal half-span >= 7.5', () => {
  assert.equal(CAMERA_MIN_HALF_SPAN, 7.5);
  close(CAMERA_MAX_FOV, 44 * DEG, 1e-9);

  // Wide & square viewports already satisfy 27.5 * tan(16°) = 7.8855 >= 7.5 / aspect
  for (const [w, h] of [[1280, 720], [960, 540], [2560, 720], [800, 800]]) {
    const lens = computeCameraLens(w / h, 'near');
    close(lens.fov, CAMERA_FOV, 1e-9, `${w}x${h} fov`);
    close(lens.distance, 27.5, 1e-9, `${w}x${h} distance`);
    assert.ok(lens.distance * Math.tan(lens.fov / 2) * (w / h) >= 7.5 - 1e-6);
  }

  // Narrow below threshold (aspect = 0.8): FOV widens to ~37.65° (< 44°), distance stays 27.5
  const r = makeCamera();
  r.resize(800, 1000);
  const expectedFov08 = 2 * Math.atan((7.5 / 0.8) / 27.5);
  close(r.fov, expectedFov08, 1e-6, 'aspect 0.8 fov');
  assert.ok(r.fov > CAMERA_FOV && r.fov < CAMERA_MAX_FOV);
  close(r.distance, 27.5, 1e-5, 'aspect 0.8 distance');
  close(r.distance * Math.tan(r.fov / 2) * 0.8, 7.5, 1e-5, 'aspect 0.8 half-span');

  // 9:16 portrait: FOV caps at 44°, distance pulls back to 13.333 / tan(22°) ≈ 33.001
  r.resize(720, 1280);
  close(r.fov, 44 * DEG, 1e-6, '9:16 fov');
  close(r.distance, 7.5 / (9 / 16) / Math.tan(22 * DEG), 1e-4, '9:16 distance (~33.00)');
  close(r.distance * Math.tan(r.fov / 2) * (9 / 16), 7.5, 1e-5, '9:16 half-span');

  // Ultra-narrow phone (540x1280): FOV stays capped at 44°, distance continues pulling back to preserve 7.5 half-span
  r.resize(540, 1280);
  close(r.fov, 44 * DEG, 1e-6, '540x1280 fov');
  close(r.distance, 7.5 / (540 / 1280) / Math.tan(22 * DEG), 1e-4, '540x1280 distance (~44.00)');
  close(r.distance * Math.tan(r.fov / 2) * (540 / 1280), 7.5, 1e-5, '540x1280 half-span');

  // Returning to 16:9 restores 32° and 27.5
  r.resize(1280, 720);
  close(r.fov, 32 * DEG, 1e-6);
  close(r.distance, 27.5, 1e-6);
});

test('GAP-119: reach enters at 7/s, resets at 5/s, and supports setReach + aim cancellation', () => {
  assert.equal(REACH_ENTER_RATE, 7);
  assert.equal(REACH_RESET_RATE, 5);

  const hero = { x: 10, y: -6, alive: true, radius: 0.6, facing: 0 };
  const r = makeCamera(hero);

  // Direct setReach + _stepReachTarget half-lives: 7/s entering, 5/s resetting
  r.setReach(2, -1);
  r._stepReachTarget(Math.log(2) / 7);
  close(r.reachX, 1.0, 1e-6, 'enter half-life x at 7/s');
  close(r.reachZ, -0.5, 1e-6, 'enter half-life z at 7/s');
  r._stepReachTarget(4);
  close(r.reachX, 2.0, 1e-5);
  close(r.reachZ, -1.0, 1e-5);

  r.setReach(0, 0);
  r._stepReachTarget(Math.log(2) / 5);
  close(r.reachX, 1.0, 1e-6, 'reset half-life x at 5/s');
  close(r.reachZ, -0.5, 1e-6, 'reset half-life z at 5/s');
  // Verify non-positive / NaN dt causes zero movement
  r._stepReachTarget(0);
  r._stepReachTarget(-1);
  r._stepReachTarget(NaN);
  close(r.reachX, 1.0, 1e-6);

  // Aim-driven _stepReach with position skill
  r.resetCamera(hero);
  const aim = { castType: 'position', x: 16, y: 2, range: 4 }; // dir=(0.6, 0.8), reach=2 -> target=(1.2, 1.6)
  r._stepReach(aim, hero, hero, [], Math.log(2) / 7);
  r._updateCamera();
  let c = groundCenter(r);
  close(c.x, hero.x + 0.6, 1e-3, 'aim enter half-life x');
  close(c.y, hero.y - 2.87 + 0.8, 1e-3, 'aim enter half-life z');

  r._stepReach(aim, hero, hero, [], 4);
  r._updateCamera();
  c = groundCenter(r);
  close(c.x, hero.x + 1.2, 1e-3);
  close(c.y, hero.y - 2.87 + 1.6, 1e-3);

  // Self-cast or cancel eases back at 5/s
  r._stepReach({ ...aim, castType: 'self' }, hero, hero, [], Math.log(2) / 5);
  r._updateCamera();
  c = groundCenter(r);
  close(c.x, hero.x + 0.6, 1e-3, 'aim reset half-life x at 5/s');
  close(c.y, hero.y - 2.87 + 0.8, 1e-3, 'aim reset half-life z at 5/s');
});

test('GAP-121: setTallFocus, epic monster 9.5/11.5 hysteresis, 6/s smoothing, +13%/19.5% distance & -2.6/-3.9 focus', () => {
  assert.equal(TALL_ENTER_RANGE, 9.5);
  assert.equal(TALL_EXIT_RANGE, 11.5);
  assert.equal(TALL_MIN_RADIUS, 1.8);
  assert.equal(TALL_EPIC_RADIUS, 2.3);
  assert.equal(TALL_SMOOTH_RATE, 6);
  assert.equal(TALL_DIST_SCALE, 0.13);
  assert.equal(TALL_FOCUS_OFFSET, -2.6);

  const hero = { x: 0, y: 0, alive: true, radius: 0.6, team: 'blue' };
  const r = makeCamera(hero);

  // setTallFocus clamps negatives/NaN to 0 and has NO upper clamp
  r.setTallFocus(-2);
  assert.equal(r.tallWant, 0);
  r.setTallFocus(NaN);
  assert.equal(r.tallWant, 0);
  r.setTallFocus(1.5);
  assert.equal(r.tallWant, 1.5);
  r.setTallFocus(2.4);
  assert.equal(r.tallWant, 2.4);
  r.setTallFocus(0);

  // Monster filtering: small monsters (<1.8), dead, invisible, non-monster do not trigger
  const smallBuff = { id: 1, type: 'monster', alive: true, radius: 1.3, x: 3, y: 0, visible: true, visibleTo: { blue: true } };
  const deadDrake = { id: 2, type: 'monster', alive: false, radius: 2.0, x: 3, y: 0, visible: true, visibleTo: { blue: true } };
  const hiddenDrake = { id: 3, type: 'monster', alive: true, radius: 2.0, x: 3, y: 0, visible: true, visibleTo: { blue: false } };
  const bigTower = { id: 4, type: 'tower', alive: true, radius: 2.5, x: 3, y: 0, visible: true, visibleTo: { blue: true } };
  assert.equal(r._detectTallFocus(hero, hero, [smallBuff, deadDrake, hiddenDrake, bigTower], 'blue'), 0);

  // Abyss drake (radius 2.0 >= 1.8, < 2.3 -> 1.0) hysteresis: 9.5 enter / 11.5 exit
  const drake = { id: 10, type: 'monster', alive: true, radius: 2.0, x: 9.6, y: 0, visible: true, visibleTo: { blue: true } };
  assert.equal(r._detectTallFocus(hero, hero, [drake], 'blue'), 0, 'outside 9.5 does not enter');
  drake.x = 9.4;
  assert.equal(r._detectTallFocus(hero, hero, [drake], 'blue'), 1, 'inside 9.5 enters at 1.0');
  drake.x = 11.4;
  assert.equal(r._detectTallFocus(hero, hero, [drake], 'blue'), 1, 'between 9.5 and 11.5 retains tall focus');
  drake.x = 11.6;
  assert.equal(r._detectTallFocus(hero, hero, [drake], 'blue'), 0, 'beyond 11.5 exits');
  drake.x = 10.5;
  assert.equal(r._detectTallFocus(hero, hero, [drake], 'blue'), 0, 'does not re-enter between 9.5 and 11.5');

  // Star colossus (radius 2.4 >= 2.3 -> 1.5) dominates drake when both nearby
  const colossus = { id: 11, type: 'monster', alive: true, radius: 2.4, x: 6, y: 0, visible: true, visibleTo: { blue: true } };
  drake.x = 5;
  assert.equal(r._detectTallFocus(hero, hero, [drake, colossus], 'blue'), 1.5);

  // 6/s smoothing half-life
  r.tallK = 0;
  r._stepTallFocus(Math.log(2) / 6);
  close(r.tallK, 0.75, 1e-6, 'tallK reaches half of 1.5 in ln(2)/6 s');
  r._stepTallFocus(5);
  close(r.tallK, 1.5, 1e-5, 'tallK converges to 1.5');

  // Camera distance +19.5% and focus -3.9 at tallK = 1.5
  r._updateCamera();
  close(r.distance, 27.5 * (1 + 0.13 * 1.5), 1e-3, 'distance +19.5% at tallK=1.5');
  let c = groundCenter(r);
  close(c.x, 0, 1e-3);
  close(c.y, -2.87 - 3.9, 1e-3, 'ground focus shifted by -3.9 at tallK=1.5');

  // At tallK = 1.0 (abyss drake): distance +13% and focus -2.6
  r.setTallFocus(1);
  r._stepTallFocus(5);
  r._updateCamera();
  close(r.distance, 27.5 * 1.13, 1e-3, 'distance +13% at tallK=1.0');
  c = groundCenter(r);
  close(c.y, -2.87 - 2.6, 1e-3, 'ground focus shifted by -2.6 at tallK=1.0');

  // Manual pan suppresses focus shift; resetCamera clears tallWant and tallK
  r.panTo(12, 8);
  c = groundCenter(r);
  close(c.x, 12, 1e-3);
  close(c.y, 8, 1e-3);
  r.resetCamera(hero);
  assert.equal(r.tallWant, 0);
  assert.equal(r.tallK, 0);
  close(r.distance, 27.5, 1e-5);
  c = groundCenter(r);
  close(c.y, -2.87, 1e-3);

  // End-to-end draw() calls _detectTallFocus + _stepTallFocus before _updateCamera
  const stop = new Error('stop-after-camera');
  const world = { player: hero, entities: [hero, colossus] };
  Object.assign(r, {
    fxWorld: world, hasCamera: true, _rimFlash: { blue: 0, red: 0 }, _rewardFloats: [],
    _renderPos: p => p,
    _updateCamera() { Renderer3D.prototype._updateCamera.call(this); throw stop; },
  });
  assert.throws(() => r.draw(world, { dt: Math.log(2) / 6 }), e => e === stop);
  assert.equal(r.tallWant, 1.5);
  close(r.tallK, 0.75, 1e-5);
  close(r.distance, 27.5 * (1 + 0.13 * 0.75), 1e-3);
});

test('GAP-195 & GAP-196: three-tier foliage/props density (0.5/0.75/1), sceneryRank profile, nested VBOs within 90000 budget', () => {
  // Profile & display.js alignment
  for (const tier of ['low', 'medium', 'high']) {
    const fx = resolveDisplayEffects(tier);
    assert.equal(SCENERY_DENSITY_TIERS[tier].foliage, fx.foliage, `${tier}.foliage`);
    assert.equal(SCENERY_DENSITY_TIERS[tier].props, fx.props, `${tier}.props`);
    assert.equal(SCENERY_DENSITY_TIERS[tier].sceneryRank, fx.sceneryRank, `${tier}.sceneryRank`);
    assert.equal(RENDER_TIERS[tier].foliage, fx.foliage);
    assert.equal(RENDER_TIERS[tier].props, fx.props);
    assert.equal(RENDER_TIERS[tier].sceneryRank, fx.sceneryRank);
  }
  assert.deepEqual(
    ['low', 'medium', 'high'].map(t => [RENDER_TIERS[t].foliage, RENDER_TIERS[t].props, RENDER_TIERS[t].sceneryRank]),
    [[0.5, 0.5, 1], [0.75, 0.75, 2], [1, 1, 3]],
  );

  // resolveRenderProfile respects quality, FPS downgrade, and explicit overrides
  const midByFps = resolveRenderProfile({ quality: 'high', fps: 38 });
  assert.equal(midByFps.foliage, 0.75);
  assert.equal(midByFps.props, 0.75);
  assert.equal(midByFps.sceneryRank, 2);
  const lowByFps = resolveRenderProfile({ quality: 'high', fps: 20 });
  assert.equal(lowByFps.foliage, 0.5);
  assert.equal(lowByFps.props, 0.5);
  assert.equal(lowByFps.sceneryRank, 1);
  const custom = resolveRenderProfile({ quality: 'high', foliage: 0.5, props: 0.75, sceneryRank: 2 });
  assert.equal(custom.foliage, 0.5);
  assert.equal(custom.props, 0.75);
  assert.equal(custom.sceneryRank, 2);

  // Spatial bucket distribution is deterministic and matches ~50/25/25
  const hist = [0, 0, 0];
  for (let i = 0; i < 400; i++) {
    const b1 = sceneryDensityBucket(i * 1.37 - 40, i * 2.13 - 30, 1);
    const b2 = sceneryDensityBucket(i * 1.37 - 40, i * 2.13 - 30, 1);
    assert.equal(b1, b2);
    hist[b1]++;
  }
  assert.ok(hist[0] > 160 && hist[0] < 240, `low bucket ~50% (${hist[0]}/400)`);
  assert.ok(hist[1] > 70 && hist[1] < 130, `med delta ~25% (${hist[1]}/400)`);
  assert.ok(hist[2] > 70 && hist[2] < 130, `high delta ~25% (${hist[2]}/400)`);

  // Build real scenery + map details and verify budget + nested tier counts
  const gl = {
    createVertexArray: () => ({}),
    createBuffer: () => ({}),
    bindVertexArray() {},
    bindBuffer() {},
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    bufferData() {},
  };
  const r = { gl, bound: Number(MAP.bound), stats: {} };
  Renderer3D.prototype._buildScenery.call(r);
  assert.equal(r.triangles, 85902, 'shipped base scenery triangle count unchanged');
  Renderer3D.prototype._buildMapDetails.call(r);
  assert.ok(r.triangles <= MAP_TRIANGLE_BUDGET, `total triangles ${r.triangles} <= ${MAP_TRIANGLE_BUDGET}`);

  // GAP-195: tuftChunks nested foliage counts (~50% low, ~75% medium, 100% high)
  let fBase = 0, fLow = 0, fMed = 0, fHigh = 0;
  for (const c of r.tuftChunks) {
    assert.equal(c.counts.base, 0);
    assert.ok(c.counts.base <= c.counts.low && c.counts.low <= c.counts.medium && c.counts.medium <= c.counts.high);
    assert.equal(c.counts.high, c.mesh.count);
    assert.equal(sceneryDrawCount(c, 0), 0);
    assert.equal(sceneryDrawCount(c, 0.5), c.counts.low);
    assert.equal(sceneryDrawCount(c, 0.75), c.counts.medium);
    assert.equal(sceneryDrawCount(c, 1), c.counts.high);
    fBase += c.counts.base;
    fLow += c.counts.low;
    fMed += c.counts.medium;
    fHigh += c.counts.high;
  }
  assert.equal(fBase, 0);
  assert.ok(fHigh > 0 && fLow > 0 && fLow < fMed && fMed < fHigh);
  close(fLow / fHigh, 0.5, 0.05, 'low foliage ratio');
  close(fMed / fHigh, 0.75, 0.05, 'medium foliage ratio');

  // GAP-196: chunks keep structural base always drawn and scale decorative props ~50%/75%/100%
  let pBase = 0, pLow = 0, pMed = 0, pHigh = 0;
  for (const c of r.chunks) {
    assert.ok(c.counts.base <= c.counts.low && c.counts.low <= c.counts.medium && c.counts.medium <= c.counts.high);
    assert.equal(c.counts.high, c.mesh.count);
    assert.equal(sceneryDrawCount(c, 0), c.counts.base);
    assert.equal(sceneryDrawCount(c, 0.5), c.counts.low);
    assert.equal(sceneryDrawCount(c, 0.75), c.counts.medium);
    assert.equal(sceneryDrawCount(c, 1), c.counts.high);
    pBase += c.counts.base;
    pLow += c.counts.low;
    pMed += c.counts.medium;
    pHigh += c.counts.high;
  }
  const propTotal = pHigh - pBase;
  assert.ok(pBase > 0 && propTotal > 0, 'structural base and decorative props both present');
  assert.ok(pLow < pMed && pMed < pHigh);
  close((pLow - pBase) / propTotal, 0.5, 0.06, 'low props ratio');
  close((pMed - pBase) / propTotal, 0.75, 0.06, 'medium props ratio');

  // _draw respects optional vertex count in both main and shadow passes
  const drawn = [];
  const drawMock = Object.assign(Object.create(Renderer3D.prototype), {
    gl: {
      TRIANGLES: 4,
      uniformMatrix4fv() {},
      bindVertexArray() {},
      drawArrays(_, __, count) { drawn.push(count); },
    },
    meshP: { u: { uM: 1 } },
    shadowP: { u: { uM: 2 } },
    _meshMaterial() {},
    _shadowPass: false,
  });
  const sampleTuft = r.tuftChunks.find(c => c.counts.low > 0 && c.counts.low < c.counts.medium && c.counts.medium < c.counts.high);
  assert.ok(sampleTuft);
  for (const tier of ['low', 'medium', 'high']) {
    const prof = resolveRenderProfile({ quality: tier });
    drawMock._draw(sampleTuft.mesh, M.ident(), null, null, 0, null, 0, true, sceneryDrawCount(sampleTuft, prof.foliage));
  }
  assert.deepEqual(drawn, [sampleTuft.counts.low, sampleTuft.counts.medium, sampleTuft.counts.high]);

  drawn.length = 0;
  drawMock._shadowPass = true;
  const sampleChunk = r.chunks.find(c => c.counts.low < c.counts.medium && c.counts.medium < c.counts.high);
  assert.ok(sampleChunk);
  for (const tier of ['low', 'medium', 'high']) {
    const prof = resolveRenderProfile({ quality: tier });
    drawMock._draw(sampleChunk.mesh, M.ident(), null, null, 0, null, 0, true, sceneryDrawCount(sampleChunk, prof.props));
  }
  assert.deepEqual(drawn, [sampleChunk.counts.low, sampleChunk.counts.medium, sampleChunk.counts.high]);
});

test('Regression guard: Cheng Yaojin speed stays 6.3 and 3D lead/interpolation remain intact', () => {
  const fighter = Array.isArray(HEROES) ? HEROES.find(h => h.id === 'fighter') : HEROES.fighter;
  assert.equal(fighter.stats.speed, 6.3);
  const hero = { id: 1, x: 10, y: 20, alive: true };
  const r = makeCamera(hero);
  r.prevPos = new Map([[1, { x: 8, y: 18, alive: true }]]);
  assert.deepEqual(r._renderPos(hero, 0.5), { x: 9, y: 19 });
  r.resetCamera(hero);
  close(groundCenter(r).y, hero.y - 2.87, 1e-3);
  r.resize(720, 1280);
  close(groundCenter(r).y, hero.y - 6.36, 1e-3);
});
