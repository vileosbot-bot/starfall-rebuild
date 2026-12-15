import test from 'node:test';
import assert from 'node:assert/strict';
import { M, xrayDitherMask } from '../dist/glkit.js';
import { Renderer3D, MAP_TRIANGLE_BUDGET } from '../dist/render3d.js';
import { XRAY_ALPHA } from '../dist/vfx.js';
import { HEROES } from '../dist/sim.js';

// Exercise the production frame method, with a deterministic 4x4 fragment/depth
// fixture in place of WebGL. Multiple surfaces at one pixel are essential: a
// post-opaque GREATER pass incorrectly accepts the unit's own rear surfaces.
const hero = (id, extra = {}) => ({ id, type: 'hero', heroId: 'fighter', team: 'blue',
  alive: true, x: 0, y: 0, radius: .6, front: .35, back: .65, ...extra });
const fixture = (entities, terrain) => {
  const world = { player: entities[0], entities, time: 1, events: [] };
  const depth = terrain.slice(), color = terrain.map(() => 'scenery');
  const xrayWrites = [], draws = [], decalStates = [], glowStates = [];
  let func = 'lequal', write = true, blend = false, depthTest = true, mode = 0;
  const gl = {
    DEPTH_TEST: 'depth', LEQUAL: 'lequal', GREATER: 'greater', BLEND: 'blend',
    CULL_FACE: 'cull', FRAMEBUFFER: 1, COLOR_BUFFER_BIT: 2, DEPTH_BUFFER_BIT: 4,
    SRC_ALPHA: 5, ONE_MINUS_SRC_ALPHA: 6, TEXTURE0: 7, TEXTURE_2D: 8,
    drawingBufferWidth: 4, drawingBufferHeight: 4,
    enable(cap) { if (cap === this.BLEND) blend = true; if (cap === this.DEPTH_TEST) depthTest = true; },
    disable(cap) { if (cap === this.BLEND) blend = false; if (cap === this.DEPTH_TEST) depthTest = false; },
    depthFunc(value) { func = value; }, depthMask(value) { write = value; },
    bindFramebuffer() {}, viewport() {}, colorMask() {}, clearColor() {}, clear() {},
    uniform1f() {}, uniform1i() {}, uniformMatrix4fv() {}, useProgram() {},
    activeTexture() {}, bindTexture() {}, blendFunc() {}, bindVertexArray() {},
  };
  const state = new Map();
  const r = Object.assign(Object.create(Renderer3D.prototype), {
    gl, clock: 0, time: 0, lost: false, fxWorld: world, state, stats: {},
    _rimFlash: { blue: 0, red: 0 }, _rewardFloats: [], _rimEventId: 0,
    camera: { x: 0, y: 0 }, hasCamera: true, manualTime: 0, vp: M.ident(),
    _atmoVec: [], _detailVec: [], chunks: [], tuftChunks: [],
    vfx: { update() {}, emitEnvFx() {}, visualPos() { return { active: false }; }, statusFx: new Map() },
    envFx: { update() { return []; } },
    fx: { ground: { n: 0 }, glow: { n: 1 }, xray: { n: 1 } },
    meshP: { u: {} }, fxP: { p: {}, u: {} },
    _renderPos(e) { return { x: e.x, y: e.y }; },
    _stepReach() {}, _detectTallFocus() {}, _stepTallFocus() {}, _stepShake() {}, _updateCamera() {},
    _resolveFrameProfile() { return { shadow: false, bloom: false, props: 0, foliage: 0, windScale: 1 }; },
    _ingestHeroSkills() {},
    _state(e) { state.set(e.id, { x: e.x, y: e.y, gy: 0, yaw: 0, fade: 1,
      hidden: !!e.hidden, spawnT: e.spawnT ?? 1 }); },
    _drawGround() {}, _drawCloudSea() {}, _draw() {}, _flat() {}, _ringArc() {},
    _drawMapAtmosphereFx() {}, _effects() {}, _presentBattlePass() {}, _overlay() {},
    _useMesh(value) { mode = value; },
    _flush(buffer, additive) {
      if (buffer === this.fx.xray) decalStates.push([func, write, blend]);
      if (additive) glowStates.push([func, write, blend]);
      buffer.n = 0;
    },
    _unit(e, st, p, T, fa, dt, quality, xray) {
      draws.push({ id: e.id, xray: !!xray, mode, func, write, blend, dt, poseDt: xray?.dt });
      if (xray) {
        assert.equal(mode, 1); assert.equal(func, gl.GREATER);
        assert.equal(write, false); assert.equal(blend, true);
        assert.equal(xray.alpha, XRAY_ALPHA);
      } else {
        assert.equal(mode, 0); assert.equal(func, gl.LEQUAL);
        assert.equal(write, true); assert.equal(blend, false);
      }
      // The fixture depths for xray fragments include a small camera pull.
      // Test actual pass state and the real Bayer mask, not arbitrary pixel tolerances.
      for (const z of [e.front, e.back]) for (let i = 0; i < depth.length; i++) {
        const d = xray ? z - .05 : z;
        if (xray && !xrayDitherMask(i % 4, Math.floor(i / 4), xray.alpha)) continue;
        if (depthTest && !(func === gl.GREATER ? d > depth[i] : d <= depth[i])) continue;
        if (xray) xrayWrites.push({ id: e.id, pixel: i });
        color[i] = `${xray ? 'xray' : 'opaque'}:${e.id}`;
        if (write) depth[i] = d;
      }
      return 1;
    },
  });
  return { r, world, depth, color, draws, xrayWrites, decalStates, glowStates,
    run() { r.draw(world, { dt: 1 / 60, quality: 'high' }); return this; } };
};

test('r262: a visible multi-surface hero receives no xray overdraw, even on rear surfaces', () => {
  const f = fixture([hero(1)], Array(16).fill(.9)).run();
  assert.deepEqual(f.color, Array(16).fill('opaque:1'));
  assert.equal(f.xrayWrites.length, 0, 'own rear surfaces are not terrain occlusion');
  assert.deepEqual(f.draws.map(d => [d.id, d.xray]), [[1, true], [1, false]]);
  assert.equal(f.draws[0].poseDt, 1 / 60);
  assert.deepEqual(f.decalStates, [['greater', false, true]]);
  assert.deepEqual(f.glowStates, [['lequal', false, true]]);
});

test('r262: wall-occluded pixels keep the exact Bayer silhouette; visible pixels remain opaque', () => {
  const terrain = Array.from({ length: 16 }, (_, i) => i < 8 ? .2 : .9);
  const f = fixture([hero(1)], terrain).run();
  for (let i = 0; i < 16; i++) {
    const masked = xrayDitherMask(i % 4, Math.floor(i / 4), XRAY_ALPHA);
    assert.equal(f.color[i], i >= 8 ? 'opaque:1' : masked ? 'xray:1' : 'scenery', `pixel ${i}`);
    assert.equal(f.depth[i], i >= 8 ? .35 : .2, `depth ${i}: xray never writes`);
  }
  assert.ok(f.xrayWrites.length > 0, 'occluded silhouette must not be disabled');
  assert.ok(f.xrayWrites.every(w => w.pixel < 8));
});

test('r262: a visible foreground hero covers xray behind it; structures remain occluders', () => {
  const front = hero(1, { front: .25, back: .3 });
  const rear = hero(2, { front: .7, back: .8 });
  const tower = hero(3, { type: 'tower', front: .5, back: .55 });
  const f = fixture([front, rear, tower], Array(16).fill(.9)).run();
  assert.ok(f.xrayWrites.some(w => w.id === 2), 'the structure occludes the rear hero');
  assert.ok(!f.xrayWrites.some(w => w.id === 1), 'the foreground hero is not occluded');
  assert.deepEqual(f.color, Array(16).fill('opaque:1'));
  assert.deepEqual(f.draws.map(d => [d.id, d.xray]), [[3, false], [1, true], [2, true], [1, false], [2, false]]);
});

test('r262: logic-hidden, stealth enemy, dead, spawning and renderer-hidden units never enter xray', () => {
  const units = [hero(1), hero(2, { team: 'red', visibleTo: { blue: false } }),
    hero(3, { team: 'red', invisibleTimer: 1 }), hero(4, { alive: false }),
    hero(5, { spawnT: .5 }), hero(6, { hidden: true }), hero(7, { team: 'red' })];
  const f = fixture(units, Array(16).fill(.2)).run();
  assert.deepEqual(f.draws.filter(d => d.xray).map(d => d.id), [1, 7]);
});

test('r262: the xray prepass predicts the same frame dt without mutating live hero pose state', () => {
  const frames = [];
  const r = Object.assign(Object.create(Renderer3D.prototype), {
    time: 1, rootMatrix: M.ident(), partMatrix: M.ident(),
    vfx: { visualPos() { return { active: false }; }, spinAuras: new Map() },
    _hero() { return { rig: 'humanoid16', worldScale: 1 }; },
    _drawModel(model, root, pose, tint, add, flash, team, mix, outline) {
      frames.push({ dt: pose.clothDt, attachId: pose.attachId, outline, tint });
      // Model evaluation mutates solver buffers and pose-blend state in real rendering.
      pose.cloth[0].p[0][0] += 1;
      pose.cloth.palette[0] += 1;
      pose.blendState.action = 'next';
      return 1;
    },
  });
  const e = hero(1), dt = 1 / 60, T = 1;
  const st = { x: 0, y: 0, gy: 0, yaw: 0, lastClothTime: .99, lastFlashStart: -99,
    spawnT: 1, cape: { 0: { p: [[2, 3, 4]] }, palette: new Float32Array([5]) },
    blendState: { action: 'idle' } };
  const before = structuredClone(st);
  assert.equal(r._unit(e, st, e, T, null, 0, 'high', { alpha: XRAY_ALPHA, rgb: [0, 0, 1], dt }), 1);
  assert.deepEqual(st, before, 'xray must not mutate the real solver or pose-blend state');
  assert.deepEqual(frames[0], { dt, attachId: null, outline: false, tint: [0, 0, 0, XRAY_ALPHA] });
  assert.equal(r._unit(e, st, e, T, null, dt, 'high'), 1);
  assert.equal(st.cape[0].p[0][0], 3);
  assert.equal(st.cape.palette[0], 6);
  assert.equal(st.blendState.action, 'next');
  assert.deepEqual(frames[1], { dt, attachId: 1, outline: true, tint: null });
});

test('r262: contract constants unchanged', () => {
  assert.equal(MAP_TRIANGLE_BUDGET, 90000);
  assert.equal(HEROES.find(h => h.id === 'fighter').stats.speed, 6.3);
});
