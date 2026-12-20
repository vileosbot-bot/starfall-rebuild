import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { Renderer } from '../dist/render.js';
import { Renderer3D } from '../dist/render3d.js';
import { M } from '../dist/glkit.js';

const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');

function section(start, end) {
  const a = app.indexOf(start), b = app.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return app.slice(a, b);
}

function battleFrames() {
  const draws = [], shakes = [], minimaps = [], peeks = [];
  const world = { player: { x: 0, y: 0 }, winner: 'blue', time: 0, ping: {}, alerts: [] };
  const renderer = {
    camera: { x: 0, y: 0 },
    draw(_, { dt }) { draws.push(dt); },
    shake(strength) { shakes.push(strength); },
  };
  const state = {
    screen: 'battle', screenRevision: 0, world, renderer, peek: { step(dt) { peeks.push(dt); } },
    renderTime: 0, lastFrame: 0, frameCount: 0, fpsTime: 0, hudTime: 0,
    modalType: null, aimSlot: null, pointerSeen: false, frozen: false,
    moveRipples: new Map(), settings: {}, displayOptions: {}, document: { hidden: false, body: { dataset: {} } },
    fps: 60,
    minimap: {}, resultShown: true, resultTimer: null,
    $: () => ({}), getHero() {}, drainHitShakes: () => 0, clearMusicReturnTimer() {},
    clearResultTimer() {}, syncBattleState() {}, updateGuideArrow() {}, updateHUD() {},
    audio: { syncAreaSounds() {}, setTrack() {}, update() {} }, requestAnimationFrame() {},
    drawStars() {},
    drawMinimap(canvas, currentWorld, currentRenderer, markers) {
      assert.strictEqual(canvas, state.minimap);
      assert.strictEqual(currentWorld, world);
      assert.strictEqual(currentRenderer, renderer);
      assert.equal(markers.now, world.time);
      assert.strictEqual(markers.ping, world.ping);
      assert.strictEqual(markers.alerts, world.alerts);
      minimaps.push([world.player.x, renderer.camera.x, draws.length]);
    },
  };
  const frame = runInNewContext([
    section('const delayedShakes =', 'const portraits ='),
    section('function shakeStrengthForPos(', 'function hitShakeAmount('),
    section('function changeScreen(', 'function showModal('),
    section('function fpsClass(', 'requestAnimationFrame(frame);\nwindow'),
    '({frame, queueShake, changeScreen, shakeStrengthForPos})',
  ].join('\n'), state);
  let now = 0;
  return {
    state, world, renderer, draws, shakes, minimaps, peeks, ...frame,
    tick(ms) { frame.frame(now += ms); },
  };
}

test('GAP-404/405: delayed shake counts only capped render time and keeps running after victory', () => {
  const { state, world, renderer, draws, peeks, shakes, queueShake, tick } = battleFrames();
  queueShake({ x: 0, y: 0 }, .4, .2);

  state.frozen = true;
  tick(1000);
  assert.equal(draws.at(-1), 0);
  state.frozen = false;
  for (const [obj, key] of [[state.document, 'hidden'], [world, 'paused'], [renderer, 'lost']]) {
    obj[key] = true;
    tick(1000);
    obj[key] = false;
  }
  assert.deepEqual(shakes, []);

  tick(1000);
  assert.equal(draws.at(-1), .1);
  assert.equal(peeks.at(-1), .1);
  assert.deepEqual(shakes, []);

  tick(99);
  assert.deepEqual(shakes, []);
  tick(1);
  assert.deepEqual(shakes, [.4]);
  tick(100);
  assert.deepEqual(shakes, [.4]);
});

test('GAP-404/406: pending shakes use the focus of the due frame and are cleared on exit', () => {
  const { state, renderer, shakes, queueShake, tick, changeScreen } = battleFrames();
  queueShake({ x: 40, y: -3 }, .4, .1);
  renderer.draw = () => Object.assign(renderer, { targetX: 40, targetZ: -1, groundOffset: 2 });
  tick(100);
  assert.deepEqual(shakes, [.4]);

  queueShake({ x: 40, y: -3 }, .2, .1);
  changeScreen('home');
  assert.equal(state.screenRevision, 1, 'actual screen changes invalidate the old loading revision');
  state.screen = 'battle';
  tick(100);
  assert.deepEqual(shakes, [.4]);
  changeScreen('battle');
  assert.equal(state.screenRevision, 1, 'same screen does not invalidate the revision again');
});

test('GAP-406: attenuation starts at the unshaken ground focus in both renderers', () => {
  const { state, renderer, shakeStrengthForPos: strength } = battleFrames();
  const check = (x, y) => {
    for (const [distance, expected] of [[12, .4], [22, .2], [32, 0], [33, 0]]) {
      assert.ok(Math.abs(strength({ x: x + distance, y }, .4) - expected) < 1e-10);
    }
  };
  Object.assign(renderer.camera, { x: 6, y: -4 });
  check(6, -4);

  const r = state.renderer = Object.assign(Object.create(Renderer3D.prototype), {
    camera: { x: 6, y: -4 }, bound: 57.5, lead: -2.87, groundOffset: 1.2, distance: 27.5,
    reachX: 3, reachZ: 1, view: M.ident(), vp: M.ident(), ivp: M.ident(), proj: M.ident(),
    cameraShake: { offset: { x: .3, y: -.2, roll: .02 } },
  });
  r._updateCamera();
  check(9, -5.87);
  r.panTo(80, 10);
  check(57.5, 10);
});

test('GAP-407: each frame reads fresh camera and player data before the next HUD refresh', () => {
  const { state, world, renderer, minimaps, draws, tick } = battleFrames();
  state.updateHUD = () => assert.fail('HUD refreshed during sub-100 ms test');
  renderer.draw = (_, { dt }) => {
    draws.push(dt);
    renderer.camera.x += 2;
  };
  world.player.x = 1;
  tick(16);
  world.player.x = 3;
  tick(16);
  state.modalType = 'shop';
  world.player.x = 4;
  tick(16);
  assert.deepEqual(minimaps, [[1, 2, 1], [3, 4, 2], [4, 4, 2]]);
});

test('GAP-408: 2D reset, first frame, smoothing and teleport share the same Y target', () => {
  const r = Object.assign(Object.create(Renderer.prototype), {
    camera: { x: 0, y: 0 }, width: 960, height: 540,
    cameraShake: { enabled: true, trauma: .5, time: 1 },
  });
  const p = { x: 12, y: -8 };
  const stop = new Error('stop after camera update');
  r.vfx = { update() { throw stop; } };
  const draw = () => assert.throws(() => r.draw({ player: p }, { dt: .1 }), e => e === stop);
  r.resetCamera(p);
  assert.deepEqual(r.camera, { x: 12, y: -9.65 });
  draw();
  assert.deepEqual(r.camera, { x: 12, y: -9.65 });

  p.y += 2;
  draw();
  assert.ok(Math.abs(r.camera.y - (-9.65 + 2 * (1 - Math.exp(-.9)))) < 1e-12);

  p.y = 50;
  draw();
  assert.deepEqual(r.camera, { x: 12, y: 48.35 });
});
