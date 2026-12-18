import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  Renderer,
  MAX_FRAME_DT,
  CAMERA_FOLLOW_OFFSET_Y,
  clampFrameDt,
  drawMinimap,
} from '../dist/render.js';

const near = (actual, expected, tol = 1e-9, msg = '') => {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg ? msg + ': ' : ''}${actual} != ${expected}`);
};

function mockCtx(log = null) {
  const grad = { addColorStop() {} };
  const record = (name, args, target) => { if (log) log.push({ name, args, strokeStyle: target.strokeStyle }); };
  return new Proxy({
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    imageSmoothingEnabled: true,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: '',
    shadowBlur: 0,
    createRadialGradient: () => grad,
    createLinearGradient: () => grad,
  }, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return (...args) => record(String(prop), args, target);
    },
  });
}

function makeRenderer(overrides = {}) {
  const ctx = mockCtx();
  const vfxCalls = [];
  const r = Object.create(Renderer.prototype);
  Object.assign(r, {
    canvas: { width: 960, height: 540, getContext: () => ctx },
    ctx,
    width: 960,
    height: 540,
    dpr: 1,
    scale: 24,
    originX: 480,
    originY: 540 * 0.51,
    bound: 57.5,
    worldExtent: 68,
    terrain: {},
    riverMarks: [],
    miniTerrain: {},
    decorations: [],
    previous: new Map(),
    fieldModels: new Map(),
    time: 0,
    frame: 0,
    hasCamera: false,
    manualTime: 0,
    camera: { x: -47, y: 47 },
    cameraShake: { enabled: true, trauma: 0, time: 0, offset: { x: 0, y: 0, roll: 0 } },
    delayedShakes: [],
    minimap: null,
    minimapFrame: 0,
    vfx: {
      update(_world, dt, quality, team) { vfxCalls.push({ dt, quality, team }); },
      visualPos: e => ({ x: e.x, y: e.y, lift: 0 }),
      orbitShields: new Map(),
      critAuras: new Map(),
      spinAuras: new Map(),
      ribbons: [],
      shapes: [],
      particles: [],
      castCircles: [],
      decals: [],
    },
    _drawVfxGround() {},
    _drawVfxAir() {},
    _drawFloatingTexts() {},
  }, overrides);
  if (!overrides.rig) r.rig = { focus: r.camera };
  return { r, vfxCalls };
}

function makeWorld(playerPos = { x: 0, y: 0 }, extra = {}) {
  const player = { id: 'p1', type: 'hero', heroId: 'fighter', team: 'blue', alive: true, x: playerPos.x, y: playerPos.y, hp: 1000, maxHp: 1000, mp: 300, maxMp: 300, level: 1, facing: 0 };
  return {
    time: 12,
    player,
    entities: [player],
    effects: [],
    ...extra,
  };
}

test('GAP-404: render.js uses frame dt for delayed shakes without wall-clock timers', () => {
  const src = fs.readFileSync(new URL('../dist/render.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\bsetTimeout\s*\(/, 'render.js must not use setTimeout');
  assert.doesNotMatch(src, /\bsetInterval\s*\(/, 'render.js must not use setInterval');

  const { r } = makeRenderer();
  const world = makeWorld({ x: 10, y: 20 });
  r.resetCamera(world.player);

  // Schedule two staggered delayed shakes via scheduleShake and 4th arg of shake()
  assert.equal(r.scheduleShake(0.3, 0.4), true);
  assert.equal(r.shake(0.25, null, null, 1.0), true);
  assert.equal(r.cameraShake.trauma, 0, 'delayed shake does not trigger immediately');
  assert.equal(r.delayedShakes.length, 2);

  // Frozen / paused frames (dt = 0) never advance delayed shakes
  for (let i = 0; i < 10; i++) r.draw(world, { dt: 0 });
  assert.equal(r.cameraShake.trauma, 0);
  assert.equal(r.delayedShakes.length, 2);

  // 0.2s elapsed -> still waiting
  r.draw(world, { dt: 0.1 });
  r.draw(world, { dt: 0.1 });
  assert.equal(r.cameraShake.trauma, 0);
  assert.equal(r.delayedShakes.length, 2);

  // 0.3s elapsed -> first shake fires on this exact frame (0.4 - 0.1 * 2.4 = 0.16)
  r.draw(world, { dt: 0.1 });
  near(r.cameraShake.trauma, 0.16, 1e-9, 'first delayed shake fires at 0.3s and decays in same frame');
  assert.ok(Math.hypot(r.getCameraShakeOffset().x, r.getCameraShakeOffset().y) > 0);
  assert.equal(r.delayedShakes.length, 1);

  // Advance 6 more 0.1s frames (total 0.9s) -> second shake still pending, first decayed to 0
  for (let i = 0; i < 6; i++) r.draw(world, { dt: 0.1 });
  assert.equal(r.cameraShake.trauma, 0);
  assert.equal(r.delayedShakes.length, 1);

  // 10th 0.1s frame (1.0s despite IEEE-754 drift) -> second shake triggers cleanly
  r.draw(world, { dt: 0.1 });
  near(r.cameraShake.trauma, 0.01, 1e-9, 'second delayed shake fires at 1.0s');
  assert.ok(Math.hypot(r.getCameraShakeOffset().x, r.getCameraShakeOffset().y) > 0);
  assert.equal(r.delayedShakes.length, 0);
});

test('GAP-404: delayed shakes cancel on clearShake, disable, and resetCamera; immediate on non-positive delay', () => {
  const { r } = makeRenderer();
  assert.equal(r.scheduleShake(0, 0.3), true);
  near(r.cameraShake.trauma, 0.3);
  r.clearShake();
  assert.equal(r.cameraShake.trauma, 0);

  // clearShake clears pending queue
  assert.equal(r.scheduleShake(0.5, 0.4), true);
  assert.equal(r.delayedShakes.length, 1);
  r.clearShake();
  assert.equal(r.delayedShakes.length, 0);

  // setCameraShake(false) cancels pending shakes and rejects new ones; re-enabling does not fire stale entries
  assert.equal(r.scheduleShake(0.2, 0.5), true);
  r.setCameraShake(false);
  assert.equal(r.delayedShakes.length, 0);
  assert.equal(r.scheduleShake(0.1, 0.5), false);
  r.setCameraShake(true);
  for (let i = 0; i < 5; i++) r._stepShake(0.1);
  assert.equal(r.cameraShake.trauma, 0);

  // resetCamera cancels pending delayed shakes
  assert.equal(r.scheduleShake(0.2, 0.5), true);
  r.resetCamera({ x: 5, y: 6 });
  assert.equal(r.delayedShakes.length, 0);

  // Non-positive or NaN amount rejected
  assert.equal(r.scheduleShake(0.2, 0), false);
  assert.equal(r.scheduleShake(0.2, -0.3), false);
  assert.equal(r.scheduleShake(0.2, NaN), false);
});

test('GAP-405: frame dt clamps to [0, 0.1] across camera follow, manualTime, shake, delayed shakes, and vfx', () => {
  assert.equal(MAX_FRAME_DT, 0.1);
  near(clampFrameDt(), 1 / 60);
  assert.equal(clampFrameDt(0), 0);
  assert.equal(clampFrameDt(-0.25), 0);
  assert.equal(clampFrameDt(NaN), 0);
  assert.equal(clampFrameDt(-Infinity), 0);
  near(clampFrameDt(0.04), 0.04);
  near(clampFrameDt(0.1), 0.1);
  near(clampFrameDt(0.15), 0.1);
  near(clampFrameDt(0.8), 0.1);
  near(clampFrameDt(Infinity), 0.1);

  const { r, vfxCalls } = makeRenderer();
  const world = makeWorld({ x: 10, y: 0 });
  r.camera = { x: 0, y: CAMERA_FOLLOW_OFFSET_Y };
  r.rig = { focus: r.camera };
  r.hasCamera = true;
  r.scheduleShake(0.25, 0.5);
  r.shake(0.5);

  // Oversized frame dt = 0.5 must clamp to 0.1 everywhere in draw()
  r.draw(world, { dt: 0.5 });
  const expectedSmooth = 1 - Math.exp(-0.1 * 9);
  near(r.camera.x, 10 * expectedSmooth, 1e-9, 'camera follow uses clamped dt=0.1');
  near(r.cameraShake.trauma, 0.5 - 0.1 * 2.4, 1e-9, 'shake decay uses clamped dt=0.1');
  assert.equal(r.delayedShakes.length, 1, '0.25s delayed shake does not fire on single clamped 0.5s frame');
  near(r.delayedShakes[0].remaining, 0.15, 1e-9, 'delayed shake decrements by clamped 0.1s');
  assert.equal(vfxCalls.length, 1);
  near(vfxCalls[0].dt, 0.1, 1e-9, 'vfx.update receives clamped dt=0.1');

  // manualTime also clamps to 0.1 decrement per frame
  r.panTo(5, 5);
  r.draw(world, { dt: 2.0 });
  near(r.manualTime, 3.4, 1e-9, 'manualTime decreases by clamped 0.1s');

  // Negative / NaN dt clamps to 0
  const camBefore = { ...r.camera };
  const manualBefore = r.manualTime;
  r.draw(world, { dt: -1 });
  r.draw(world, { dt: NaN });
  assert.deepEqual(r.camera, camBefore);
  assert.equal(r.manualTime, manualBefore);
  assert.equal(vfxCalls.at(-1).dt, 0);
});

test('GAP-406: shake distance attenuation uses rig.focus (2D and 3D forms) with camera fallback', () => {
  // Custom 2D rig.focus distinct from camera
  const { r } = makeRenderer();
  r.camera = { x: 0, y: 0 };
  r.rig = { focus: { x: 20, y: 0 } };

  near(r.shakeAttenuation(20, 0), 1);
  near(r.shakeAttenuation(32, 0), 1);
  near(r.shakeAttenuation(42, 0), 0.5);
  near(r.shakeAttenuation(52, 0), 0);

  assert.equal(r.shake(0.4, 20, 0), true);
  near(r.cameraShake.trauma, 0.4, 1e-9, 'at rig.focus -> full strength despite camera at origin');
  r.clearShake();
  assert.equal(r.shake(0.4, 0, 0), true);
  near(r.cameraShake.trauma, 0.4 * (1 - (20 - 12) / 20), 1e-9, 'at camera origin -> attenuated by dist=20 from rig.focus');

  // 3D-style rig.focus { x, y: 0, z }
  r.clearShake();
  r.rig = { focus: { x: 0, y: 0, z: 30 } };
  assert.equal(r.shake(0.4, 0, 30), true);
  near(r.cameraShake.trauma, 0.4, 1e-9, '3D rig.focus uses (x, z) ground plane');
  r.clearShake();
  assert.equal(r.shake(0.4, 0, 8), true);
  near(r.cameraShake.trauma, 0.2, 1e-9, 'dist=22 along z attenuates to 0.5x');
  r.panTo(40, -10);
  assert.deepEqual(r.rig.focus, { x: 40, y: 0, z: -10 }, 'panTo preserves 3D rig.focus shape and syncs (x, z)');

  // Delayed shake evaluates attenuation against current 2D rig.focus at trigger time (after panTo)
  const { r: r2 } = makeRenderer();
  const world = makeWorld({ x: 0, y: 0 });
  r2.resetCamera(world.player);
  r2.scheduleShake(0.1, 0.4, 40, 0);
  r2.panTo(40, 0);
  assert.deepEqual(r2.rig.focus, { x: 40, y: 0 });
  r2.draw(world, { dt: 0.1 });
  near(r2.cameraShake.trauma, 0.4 - 0.1 * 2.4, 1e-9, 'delayed shake uses live panned rig.focus at trigger time');

  // Bare prototype mock without rig falls back to camera
  const bare = Object.create(Renderer.prototype);
  bare.camera = { x: 0, y: 0 };
  bare.cameraShake = { enabled: true, trauma: 0, time: 0, offset: { x: 0, y: 0, roll: 0 } };
  assert.equal(bare.shake(0.4, 22, 0), true);
  near(bare.cameraShake.trauma, 0.2);
});

test('GAP-407: per-frame minimap refresh interface supports canvas, custom drawer, callback, and per-frame overrides', () => {
  const { r } = makeRenderer();
  const world = makeWorld({ x: 4, y: 8 }, { time: 25.5, ping: { x: 1, y: 2, t0: 25 }, alerts: [{ x: 3, y: 4, t0: 25 }] });
  r.resetCamera(world.player);

  // 1. Bound canvas + custom drawer refreshes every single draw() frame (no 0.1s throttle)
  const miniCanvas = { width: 172, height: 172, getContext: () => mockCtx() };
  const calls = [];
  r.setMinimap(miniCanvas, (canvas, w, renderer, markers) => {
    calls.push({ canvas, w, renderer, markers, camX: renderer.camera.x, corners: renderer.viewCorners() });
  });
  for (let i = 0; i < 10; i++) {
    world.player.x += 0.5;
    r.draw(world, { dt: 1 / 60 });
  }
  assert.equal(calls.length, 10, 'refreshes on every single frame at 60 Hz');
  assert.equal(r.minimapFrame, 10);
  assert.equal(calls[0].canvas, miniCanvas);
  assert.equal(calls[0].renderer, r);
  assert.deepEqual(calls[0].markers, { now: 25.5, ping: world.ping, alerts: world.alerts });
  assert.ok(calls[9].camX > calls[0].camX, 'minimap sees post-camera-update position each frame');
  assert.equal(calls[9].corners.length, 4);

  // 2. Per-frame suppression with minimap: false skips refresh without unbinding
  r.draw(world, { dt: 1 / 60, minimap: false });
  assert.equal(calls.length, 10);

  // 3. Per-frame override with direct callback and explicit null markers
  const overrideCalls = [];
  r.draw(world, {
    dt: 1 / 60,
    minimap: (w, renderer, markers) => overrideCalls.push({ w, renderer, markers }),
    minimapMarkers: null,
  });
  assert.equal(overrideCalls.length, 1);
  assert.equal(overrideCalls[0].markers, null);
  assert.equal(calls.length, 10);

  // 4. Built-in Canvas2D minimap draw via setMinimap(canvas) works without custom drawer
  const drawLog = [];
  const rawCanvas = { width: 128, height: 128, getContext: () => mockCtx(drawLog) };
  const previousDocument = globalThis.document;
  try {
    globalThis.document = {
      createElement: () => ({ getContext: () => mockCtx() }),
    };
    r.setMinimap(rawCanvas);
    r.draw(world, { dt: 1 / 60 });
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
  assert.ok(drawLog.some(c => c.name === 'stroke' && c.strokeStyle === 'rgba(255,255,255,.85)'), 'built-in drawMinimap draws viewport frame');

  // 5. Unbinding stops automatic refreshes; safe false returns on missing inputs
  r.setMinimap(null);
  const frameBefore = r.minimapFrame;
  r.draw(world, { dt: 1 / 60 });
  assert.equal(r.minimapFrame, frameBefore);
  assert.equal(r.refreshMinimap(world), false);
  assert.equal(r.drawMinimap(null, world), false);
  assert.equal(drawMinimap(rawCanvas, world, null), false);
});

test('GAP-408: 2D resetCamera, far snap, and smooth follow all unify on -1.65 Y offset', () => {
  assert.equal(CAMERA_FOLLOW_OFFSET_Y, -1.65);

  const { r } = makeRenderer();
  const world = makeWorld({ x: 12, y: -8 });

  // resetCamera applies -1.65 directly and keeps rig.focus synced
  r.resetCamera(world.player);
  near(r.camera.x, 12);
  near(r.camera.y, -8 - 1.65);
  near(r.rig.focus.x, 12);
  near(r.rig.focus.y, -8 - 1.65);

  // Immediate draw with stationary player produces zero drift
  r.draw(world, { dt: 1 / 60 });
  near(r.camera.x, 12);
  near(r.camera.y, -8 - 1.65);

  // Smooth follow converges to player.y - 1.65
  world.player.y = 0;
  for (let i = 0; i < 120; i++) r.draw(world, { dt: 0.05 });
  near(r.camera.x, 12, 1e-6);
  near(r.camera.y, -1.65, 1e-6);

  // Far teleport (> 45 units -> dx^2 + dy^2 > 2025) snaps straight to player.y - 1.65
  world.player.x = -40;
  world.player.y = 40;
  r.draw(world, { dt: 1 / 60 });
  near(r.camera.x, -40);
  near(r.camera.y, 40 - 1.65);
  near(r.rig.focus.x, -40);
  near(r.rig.focus.y, 40 - 1.65);
});

test('Canvas red-side yaw mirrors the ground and painter depth, never inverts sprites', () => {
  const calls=[];
  const { r }=makeRenderer();
  r.ctx=mockCtx(calls);
  r.viewSign=-1;
  const world=makeWorld({x:12,y:-8});
  r.resetCamera(world.player);
  assert.ok(r.camera.y>world.player.y);
  r.cameraShake.offset={x:.16,y:.24,roll:.02};
  const w={x:18,y:-14}, p=r.worldToScreen(w.x,w.y), roundTrip=r.screenToWorld(p.x,p.y);
  assert.ok(Math.abs(roundTrip.x-w.x)<1e-9);
  assert.ok(Math.abs(roundTrip.y-w.y)<1e-9);
  assert.ok(p.x<r.originX&&p.y>r.originY);
  const near={...world.player,id:'near',y:-10}, far={...world.player,id:'far',y:-5};
  world.entities=[near,far];
  r._entity=(_ctx,e)=>calls.push({name:'entity',args:[e.id]});
  r._healthbar=()=>{};
  r.draw(world,{dt:0});
  const scales=calls.filter(c=>c.name==='scale').map(c=>c.args);
  assert.ok(scales[0][0]<0&&scales[0][1]<0,'terrain rotated 180°');
  assert.ok(scales.slice(1).every(([x,y])=>x>0&&y>0),'sprites upright');
  assert.deepEqual(calls.filter(c=>c.name==='entity').map(c=>c.args[0]),['far','near']);
});
