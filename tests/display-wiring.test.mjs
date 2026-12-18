import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { DisplayPerformance, resolveDisplayTier } from '../dist/display.js';
import { Renderer3D } from '../dist/render3d.js';
import { World } from '../dist/sim.js';
import { launch, openGame, serveDist } from './browser-harness.mjs';

const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
const section = (start, end) => {
  const from = app.indexOf(start);
  const to = app.indexOf(end, from);
  assert.ok(from >= 0 && to > from, start);
  return app.slice(from, to);
};
const pauseRuntime = section('function syncMatchPause(', 'function changeScreen(') +
  section('// GAP-497: orig-ref X8', "$('#overlay').addEventListener");
const displayRuntime =
  'let displayOptions;\nlet fps = 60;\n' +
  section('function setDisplayQuality(', "window.addEventListener('resize',resize);") +
  section('function fpsClass(', 'function frame(') +
  section('function shakeStrengthForPos(', 'function hitShakeAmount(');
assert.match(displayRuntime, /function stepDelayedShakes\(/);

test('in-match settings explain each quality and preserve the paused match when changing tiers', () => {
  const world = new World({ heroId: 'fighter', autoBuy: false });
  assert.ok(world.command({ type: 'purchase', itemId: 'boots' }).ok);
  world.step(1/30);
  world.player.cooldowns[0] = 3;
  const player = world.player, entities = world.entities;
  const matchState = () => JSON.stringify({
    time: world.time, score: world.score, events: world.events,
    hp: player.hp, gold: player.gold, items: player.items, cooldowns: player.cooldowns,
  });
  const before = matchState();
  const detailWrites = [];
  let cameraUpdates = 0;
  const renderer = Object.assign(Object.create(Renderer3D.prototype), {
    is3D: true, canvas: {}, overlay: {}, ground: {}, groundP: { u: { uDetail: 'detail' } }, stoneTex: {},
    gl: {
      useProgram() {}, uniformMatrix4fv() {}, uniform1f() {}, uniform2f() {}, uniform3fv() {},
      activeTexture() {}, bindTexture() {}, bindVertexArray() {}, drawArrays() {},
      uniform1i(location, value) { if (location === 'detail') detailWrites.push(value); },
    },
    _syncMsaaTarget() {}, _updateCamera() { cameraUpdates++; },
  });
  const canvas = renderer.canvas;
  canvas.focus = () => {};
  const saved = [];
  const elements = new Map();
  const $ = id => {
    if (!elements.has(id)) elements.set(id, {
      dataset: {}, classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, querySelector() {},
      focus() {},
      prepend() {},
      addEventListener(event, callback) { this[event] = callback; },
    });
    return elements.get(id);
  };
  const ctx = {
    $, setTimeout, clearTimeout, DisplayPerformance, resolveDisplayTier, world, renderer, canvas, screen: 'battle', battleMsaaOverride: undefined,
    modalType: null, pauseForModal: false, pausedMatch: null, heldScoreboard: false, scoreboardPinned: false, pressed: new Set(),
    document: {
      hidden: false, addEventListener() {},
      createElement: () => ({
        width: 0, height: 0,
        addEventListener(event, callback) { this[event] = callback; },
        getContext: () => ({
          createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
          putImageData() {}, fillRect() {}, clearRect() {}, drawImage() {},
          createLinearGradient: () => ({ addColorStop() {} }),
          createRadialGradient: () => ({ addColorStop() {} }),
        }),
      }),
    }, battleLayoutDirty: false,
    displayPerformance: new DisplayPerformance(), lastBattleDraw: 1000, battleDisplayDirty: false, battleScaleDirty: false,
    settings: { quality: 'high' }, window: { devicePixelRatio: 3 }, navigator: { webdriver: false },
    battle: { getBoundingClientRect: () => ({ width: 640, height: 360 }) },
    SETTINGS_KEY: 'sf-rebuild-settings', storage: { write: (key, value) => saved.push([key, value.quality]) },
    escape: String, syncBattleState() {}, clickSound() {}, autoBuyNote: () => ({ text: '', warn: false }),
  };
  runInNewContext(
    displayRuntime + pauseRuntime + section('const DISPLAY_QUALITY_HINTS', 'function showQuit('), ctx,
  );
  for (let frame = 0; frame < 90; frame++) ctx.displayPerformance.sampleFrame(.05);
  assert.ok(ctx.displayPerformance.resolutionScale < 1);

  ctx.openSettings();
  const markup = $('#modal').innerHTML, select = $('#setting-quality');
  assert.match(markup, /aria-describedby="setting-quality-note setting-adaptive-note"/);
  assert.match(markup, /id="setting-quality-note"[^>]*>[^<]+4×/);
  assert.match(markup, /3D 战场会随帧率自动降低或恢复分辨率/);
  for (const [quality, dpr, samples, detail, note] of [
    ['medium', 1.5, 2, 1, /2× 抗锯齿/], ['low', 1, 0, 0, /关闭抗锯齿/], ['high', 2, 4, 2, /4× 抗锯齿/],
  ]) {
    ctx.battleDisplayDirty = false;
    ctx.battleScaleDirty = true;
    select.change({ target: { value: quality } });
    assert.match($('#setting-quality-note').textContent, note);
    assert.strictEqual(ctx.world, world);
    assert.strictEqual(world.player, player);
    assert.strictEqual(world.entities, entities);
    assert.strictEqual(ctx.renderer, renderer);
    assert.strictEqual(renderer.canvas, canvas);
    assert.equal(matchState(), before);
    assert.equal(world.paused, true);
    assert.equal(ctx.battleDisplayDirty, true);
    assert.equal(ctx.battleScaleDirty, false);
    assert.equal(ctx.displayPerformance.resolutionScale, 1);
    assert.equal(ctx.lastBattleDraw, null);
    assert.equal(renderer.displayTier.msaaSamples, samples);
    assert.deepEqual([canvas.width, canvas.height], [640 * dpr, 360 * dpr]);
    assert.deepEqual(renderer.overlay, { width: 1280, height: 720 });
    renderer._drawGround(0);
    assert.equal(detailWrites.at(-1), detail);
  }
  assert.equal(cameraUpdates, 1, 'same-size tier switches preserve camera projection');
  assert.deepEqual(saved, ['medium', 'low', 'high'].map(quality => ['sf-rebuild-settings', quality]));

  ctx.battleMsaaOverride = 0;
  select.change({ target: { value: 'medium' } });
  assert.equal(renderer.displayTier.msaaSamples, 0);
  assert.equal(renderer.displayTier.groundDetail, 1);
  $('#settings-done').click();
  assert.equal(world.paused, false);
  assert.equal(matchState(), before);
  world.step(1/30);
  assert.ok(world.time > 1/30);
  assert.ok(player.cooldowns[0] < 3);
});

function battleFrameHarness() {
  const resizes = [], draws = [], minimaps = [], fps = {}, elements = new Map();
  const box = { width: 640, height: 360 };
  const battleClasses = new Set();
  const listeners = {};
  const setupStarsCalls = [], layoutTasks = [];
  let voiceStops = 0, joystickResets = 0, captureReleases = 0, fullscreenUpdates = 0;
  const skillButton = {
    hasPointerCapture: () => true,
    releasePointerCapture() { captureReleases++; },
  };
  const world = {
    time: 0, player: { heroId: 'fighter' }, paused: false, winner: null,
    step(dt) { this.time += dt; },
  };
  const renderer = {
    is3D: true, dpr: 2,
    resize(width, height, dpr, overlayDpr, tier) {
      Object.assign(this, { width, height, dpr });
      resizes.push([dpr, overlayDpr, tier.msaaSamples, tier.groundDetail]);
    },
    draw(match, options) { draws.push([match, options.quality, this.dpr]); },
  };
  const ctx = {
    setTimeout, clearTimeout, DisplayPerformance, resolveDisplayTier, world, renderer, screen: 'battle', battleMsaaOverride: undefined,
    displayPerformance: null, lastBattleDraw: null, battleDisplayDirty: false, battleScaleDirty: false,
    delayedShakes: [], shakeTime: 0,
    battleLayoutDirty: false, viewportResizePending: false,
    settings: { quality: 'high' }, navigator: { webdriver: false },
    window: {
      devicePixelRatio: 3,
      queueMicrotask: task => layoutTasks.push(task),
      addEventListener: (event, callback) => { listeners[event] = callback; },
      visualViewport: { addEventListener: (event, callback) => { listeners.visualResize = callback; } },
    },
    battle: {
      dataset: {},
      getBoundingClientRect: () => box,
      classList: {
        contains: key => battleClasses.has(key),
        toggle: (key, enabled) => enabled ? battleClasses.add(key) : battleClasses.delete(key),
      },
    },
    document: { hidden: false, addEventListener: (event, callback) => { listeners[event] = callback; } },
    ResizeObserver: class {
      constructor(callback) { listeners.containerResize = callback; }
      observe() {}
    },
    setupStars: () => setupStarsCalls.push(true),
    syncFullscreenButton() { fullscreenUpdates++; },
    frozen: false, modalType: null, pauseForModal: false, pausedMatch: null, heldScoreboard: false, scoreboardPinned: false,
    aimSlot: null, aimDragging: false, aimCancel: false, flashAim: false, pointerSeen: false,
    syncAimCancel() {}, joystick: { reset() { joystickResets++; } },
    skillPresses: [{ btn: skillButton, press: { pointerId: 3 } }],
    lastFrame: 0, accumulator: 0, hudTime: 0, renderTime: 0, pressed: new Set(), autoAttackHeld: false,
    audio: { tickBattleSounds() {}, syncAreaSounds() {}, update() {}, voice: { stop() { voiceStops++; } } },
    battleState: () => ({ inputBlocked: world.paused, isOver: !!world.winner }),
    moveVector: () => ({ x: 0, y: 0 }),
    clamp: (x, lo, hi) => Math.min(hi, Math.max(lo, x)), getHero: () => ({}), drainHitShakes: () => 0,
    peek: { step() {} }, moveRipples: new Map(), updateGuideArrow() {}, updateHUD() {},
    drawMinimap: (_minimap, _world, r) => minimaps.push([r.width, r.height]),
    minimap: {}, requestAnimationFrame() {}, canvas: { focus() {} }, escape: String,
    $: id => {
      if (id === '#fps') return fps;
      if (!elements.has(id)) elements.set(id, { setAttribute() {}, querySelector() {}, addEventListener() {},
        focus() {}, classList: { add() {}, remove() {} } });
      return elements.get(id);
    },
    SETTINGS_KEY: 'sf-rebuild-settings', storage: { write() {} },
  };
  runInNewContext(
    displayRuntime + section('function battleLocked(', 'function syncMatchPause(') + pauseRuntime +
    section('function onVisibilityChange(', 'const starCanvas') +
    section("document.addEventListener('fullscreenchange'", 'const quickButton') +
    section("window.addEventListener('resize',resize);", 'function fpsClass(') +
    section('function frame(', '\nrequestAnimationFrame(frame);'),
    ctx,
  );
  ctx.resetBattlePerformance();
  let now = 0;
  const frames = (count, interval) => {
    for (let n = 0; n < count; n++) ctx.frame(now += interval);
  };
  ctx.frame(now);
  return {
    ctx, world, renderer, frames, resizes, draws, fps, box, listeners, setupStarsCalls, minimaps, layoutTasks,
    get voiceStops() { return voiceStops; },
    get joystickResets() { return joystickResets; },
    get captureReleases() { return captureReleases; },
    get fullscreenUpdates() { return fullscreenUpdates; },
  };
}

test('battle RAF applies bidirectional DPR hysteresis only across continuous gameplay draws', () => {
  const { ctx, world, renderer, frames, resizes, draws, fps } = battleFrameHarness();
  for (const [owner, key, value] of [
    [ctx, 'modalType', 'shop'], [world, 'paused', true], [ctx.document, 'hidden', true],
    [ctx, 'frozen', true], [renderer, 'lost', true],
  ]) {
    frames(16, 200); // Two slow windows. Simulation dt is capped at 150 ms.
    const original = owner[key];
    owner[key] = value;
    frames(24, 200);
    assert.equal(ctx.displayPerformance.resolutionScale, 1, key);
    assert.equal(ctx.lastBattleDraw, null, key);
    owner[key] = original;
    frames(1, 200); // Prime the clock after the gap.
  }

  frames(23, 200);
  assert.equal(fps.textContent, '5 FPS');
  assert.equal(resizes.length, 0);
  assert.equal(ctx.displayPerformance.resolutionScale, 1);
  frames(1, 200);
  assert.equal(ctx.displayPerformance.resolutionScale, .85);
  assert.equal(draws.at(-1)[2], 2, 'the completed sampling frame still uses the old buffer');
  assert.equal(resizes.length, 0);
  frames(1, 25);
  assert.deepEqual(resizes, [[1.7, 2, 4, 2]]);
  assert.deepEqual(draws.at(-1), [world, 'high', 1.7]);
  frames(59, 25); // Complete the neutral window.
  frames(225, 20); // Three 50 FPS windows.
  frames(60, 25); // A 40 FPS window breaks the streak.
  frames(299, 20);
  assert.equal(ctx.displayPerformance.resolutionScale, .85);
  assert.equal(resizes.length, 1);
  frames(1, 20);
  assert.equal(ctx.displayPerformance.resolutionScale, 1);
  assert.equal(fps.textContent, '50 FPS');
  assert.equal(resizes.length, 1);
  frames(1, 20);
  assert.deepEqual(resizes, [[1.7, 2, 4, 2], [2, 2, 4, 2]]);
  assert.deepEqual(draws.at(-1), [world, 'high', 2]);
  assert.equal(ctx.settings.quality, 'high');

  world.paused = true;
  ctx.modalType = 'settings';
  const pausedTime = world.time;
  ctx.setDisplayQuality('medium');
  frames(1, 16);
  assert.deepEqual(resizes.at(-1), [1.5, 2, 2, 1]);
  assert.deepEqual(draws.at(-1), [world, 'medium', 1.5], 'manual quality redraws immediately while paused');
  assert.equal(world.time, pausedTime);
});

test('the RAF downshifts strictly below 26 FPS after three full windows', () => {
  const { ctx, frames, resizes, fps } = battleFrameHarness();
  const below = 1000 / 25.9;
  frames(78, below); // Two 39-frame windows below 26 FPS.
  frames(39, 1000 / 26); // Exactly 26 FPS breaks the streak.
  frames(116, below);
  assert.equal(fps.textContent, '26 FPS');
  assert.equal(ctx.displayPerformance.resolutionScale, 1);
  assert.equal(resizes.length, 0);
  frames(1, below);
  assert.equal(ctx.displayPerformance.resolutionScale, .85);
  assert.equal(resizes.length, 0);
  frames(1, below);
  assert.deepEqual(resizes, [[1.7, 2, 4, 2]]);
});

test('backgrounding clears held input and resumes the same match only when its pauses are released', () => {
  const game = battleFrameHarness();
  const { ctx, world, frames, draws, listeners } = game;
  const visibility = hidden => {
    ctx.document.hidden = hidden;
    listeners.visibilitychange();
  };
  frames(16, 200); // Two slow windows before the background interruption.
  frames(1, 5);
  const time = world.time, drawCount = draws.length;
  ctx.pressed.add('d');
  ctx.autoAttackHeld = true;
  ctx.aimSlot = 0;
  ctx.aimDragging = ctx.aimCancel = ctx.flashAim = true;
  world.input = { x: 1, y: 1 };

  visibility(true);
  assert.equal(world.paused, true);
  assert.equal(ctx.battle.dataset.matchState, 'paused');
  assert.ok(ctx.battle.classList.contains('is-locked'));
  assert.equal(ctx.pressed.size, 0);
  assert.deepEqual([world.input.x, world.input.y], [0, 0]);
  assert.deepEqual([ctx.aimSlot, ctx.aimDragging, ctx.aimCancel, ctx.flashAim, ctx.autoAttackHeld],
    [null, false, false, false, false]);
  // Joystick reset is idempotent; assert the cleanup effect, not its call count.
  assert.ok(game.joystickResets >= 1, 'visibility interruption resets joystick input');
  assert.deepEqual([game.captureReleases, game.voiceStops], [1, 1]);
  assert.equal(ctx.accumulator, 0);
  assert.equal(ctx.lastBattleDraw, null);
  frames(3, 30000);
  assert.equal(world.time, time);
  assert.equal(draws.length, drawCount);

  visibility(false);
  assert.equal(world.paused, false);
  assert.equal(ctx.battle.dataset.matchState, 'running');
  assert.equal(ctx.battle.classList.contains('is-locked'), false);
  frames(1, 30000);
  assert.equal(world.time, time, 'first foreground frame starts a fresh clock');
  assert.strictEqual(draws.at(-1)[0], world);
  frames(8, 200);
  assert.ok(world.time > time);
  assert.equal(ctx.displayPerformance.resolutionScale, 1, 'pre-hide slow windows were discarded');

  ctx.showModal('settings', '', { pause: true });
  visibility(true);
  visibility(false);
  assert.equal(ctx.modalType, 'settings');
  assert.equal(world.paused, true);
  visibility(true);
  ctx.closeModal();
  assert.equal(world.paused, true, 'closing settings in the background preserves the visibility pause');
  visibility(false);
  assert.equal(world.paused, false);

  world.paused = true;
  visibility(true);
  visibility(false);
  assert.equal(world.paused, true, 'an existing pause stays in effect');
  world.paused = false;
  world.winner = 'blue';
  visibility(true);
  visibility(false);
  assert.equal(world.paused, false);
  assert.equal(ctx.battle.dataset.matchState, 'finished');
});

test('viewport and container events reflow a paused battle on the next drawable frame', () => {
  const game = battleFrameHarness();
  const { ctx, world, renderer, frames, resizes, draws, box, listeners, setupStarsCalls, minimaps } = game;
  let msaaSyncs = 0;
  const recordResize = renderer.resize;
  Object.setPrototypeOf(renderer, Renderer3D.prototype);
  Object.assign(renderer, {
    camera: { x: 4, y: 9 }, bound: 57.5,
    view: new Float32Array(16), vp: new Float32Array(16), ivp: new Float32Array(16),
    canvas: {}, overlay: {},
    _syncMsaaTarget() { msaaSyncs++; },
    resize(...args) {
      Renderer3D.prototype.resize.apply(this, args);
      recordResize.apply(this, args);
    },
  });
  ctx.resizeBattle();
  frames(1, 16);
  const firstProjection = renderer.proj;
  const firstFootprint = renderer.viewCorners();
  ctx.showModal('settings', '', { pause: true });
  const time = world.time;
  const priorDraws = draws.length;

  Object.assign(box, { width: 0, height: 0 });
  listeners.resize();
  listeners.visualResize();
  listeners.orientationchange();
  listeners.fullscreenchange();
  listeners.containerResize();
  assert.equal(game.fullscreenUpdates, 1);
  assert.equal(resizes.length, 1, 'event handlers defer measurement');
  frames(1, 16);
  assert.equal(resizes.length, 1, 'empty layout preserves existing buffers');
  assert.equal(draws.length, priorDraws);
  assert.equal(setupStarsCalls.length, 6,
    'setupStars invocation count for the current viewport-event burst');

  for (let n = 0; n < 90; n++) ctx.displayPerformance.sampleFrame(.05);
  ctx.battleScaleDirty = true;
  Object.assign(box, { width: 360, height: 640 });
  ctx.window.devicePixelRatio = 1.5;
  frames(1, 16);
  assert.equal(resizes.length, 2, 'layout and pending adaptive DPR share a resize');
  assert.equal(msaaSyncs, 2);
  assert.deepEqual(resizes.at(-1), [1.275, 1.5, 4, 2]);
  assert.equal(draws.length, priorDraws + 1);
  assert.deepEqual(draws.at(-1), [world, 'high', 1.275]);
  assert.deepEqual(renderer.canvas, { width: 459, height: 816 });
  assert.deepEqual(renderer.overlay, { width: 540, height: 960 });
  assert.notStrictEqual(renderer.proj, firstProjection);
  const footprint = renderer.viewCorners();
  assert.ok(footprint.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)));
  assert.notDeepEqual(footprint, firstFootprint);
  assert.deepEqual(renderer.camera, { x: 4, y: 9 });
  assert.deepEqual(minimaps.at(-1), [360, 640], 'minimap uses the new projection on the redraw');
  assert.equal(world.time, time);
  assert.equal(world.paused, true);
  frames(1, 16);
  assert.equal(resizes.length, 2);

  Object.assign(box, { width: 700, height: 400 });
  listeners.containerResize();
  frames(1, 16);
  assert.equal(resizes.length, 3, 'container-only changes trigger a reflow');
  assert.deepEqual(minimaps.at(-1), [700, 400]);

  Object.assign(box, { width: 800, height: 450 });
  listeners.resize();
  ctx.setDisplayQuality('medium'); // The setting can consume the pending layout before RAF.
  assert.equal(resizes.length, 4);
  assert.deepEqual(minimaps.at(-1), [700, 400]);
  frames(1, 16);
  assert.equal(resizes.length, 4);
  assert.deepEqual(minimaps.at(-1), [800, 450]);
});

test('WebGL MSAA allocates the requested supported count and releases superseded buffers', () => {
  const storage = [], deleted = [];
  const gl = {
    drawingBufferWidth: 960, drawingBufferHeight: 540,
    FRAMEBUFFER: 'framebuffer', RENDERBUFFER: 'renderbuffer', FRAMEBUFFER_COMPLETE: 'complete',
    RGBA8: 'rgba8', DEPTH_COMPONENT24: 'depth24', SAMPLES: 'samples',
    createFramebuffer: () => ({}), createRenderbuffer: () => ({}),
    deleteFramebuffer: obj => deleted.push(obj), deleteRenderbuffer: obj => deleted.push(obj),
    getInternalformatParameter: () => new Int32Array([4, 2]),
    bindFramebuffer() {}, bindRenderbuffer() {}, framebufferRenderbuffer() {},
    renderbufferStorageMultisample: (...args) => storage.push(args.slice(1)),
    checkFramebufferStatus: () => 'complete',
  };
  const renderer = Object.assign(Object.create(Renderer3D.prototype), { gl });

  function select(msaaSamples) {
    renderer.displayTier = { msaaSamples };
    renderer._syncMsaaTarget();
    return renderer._msaaTarget;
  }

  const medium = select(2);
  assert.equal(medium.samples, 2);
  assert.deepEqual(storage, [[2, gl.RGBA8, 960, 540], [2, gl.DEPTH_COMPONENT24, 960, 540]]);
  assert.strictEqual(select(2), medium);
  assert.equal(storage.length, 2);

  const high = select(4);
  assert.equal(high.samples, 4);
  assert.deepEqual(deleted, [medium.framebuffer, medium.color, medium.depth]);
  gl.drawingBufferWidth = 800;
  const resized = select(4);
  assert.equal(resized.width, 800);
  assert.notStrictEqual(resized.framebuffer, high.framebuffer);
  assert.deepEqual(storage.slice(-2), [[4, gl.RGBA8, 800, 540], [4, gl.DEPTH_COMPONENT24, 800, 540]]);

  const low = select(0);
  assert.equal(low.samples, 0);
  assert.equal(low.framebuffer, null);
  assert.deepEqual(deleted.slice(-6), [high.framebuffer, high.color, high.depth, resized.framebuffer, resized.color, resized.depth]);
  assert.equal(storage.length, 6);

  gl.getInternalformatParameter = () => new Int32Array([4]);
  assert.equal(select(2).samples, 0);
  assert.equal(storage.length, 6);
});

test('battle settings apply all three tiers to the next draw without replacing the match', async t => {
  const { browser, skip } = await launch();
  if (!browser) return t.skip(skip);
  t.after(() => browser.close());
  const server = await serveDist();
  t.after(() => server.close());
  const { page, errors } = await openGame(browser, server.url, { width: 640, height: 360 });
  await page.evaluate(async () => {
    Object.defineProperty(window, 'devicePixelRatio', { value: 3 });
    const game = window.__starfall;
    game.freeze(true);
    await game.start({ heroId: 'fighter', seed: 1122 });
    const renderer = game.renderer;
    const gl = renderer.gl;
    const ground = renderer._drawGround;
    const draw = renderer.draw;
    window.tierProbe = { world: game.world, renderer, time: game.world.time };
    renderer._drawGround = function (cloudShadow) {
      ground.call(this, cloudShadow);
      const target = gl.getParameter(gl.FRAMEBUFFER_BINDING);
      Object.assign(window.tierProbe, {
        quality: game.settings.quality,
        detail: gl.getUniform(this.groundP.p, this.groundP.u.uDetail),
        requested: this.displayTier.msaaSamples,
        actual: gl.getParameter(gl.SAMPLES),
        supported: Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA8, gl.SAMPLES))
          .filter(n => gl.getInternalformatParameter(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, gl.SAMPLES).includes(n)),
        usesTarget: target !== null,
      });
    };
    renderer.draw = function (...args) {
      while (gl.getError() !== gl.NO_ERROR) {}
      draw.apply(this, args);
      const drawErrors = [];
      let error;
      while ((error = gl.getError()) !== gl.NO_ERROR) drawErrors.push(error);
      window.tierProbe.drawErrors = [...(window.tierProbe.drawErrors || []), ...drawErrors];
      window.tierProbe.quality = args[1]?.quality ?? game.settings.quality;
    };
    document.querySelector('#pause-button').click();
    if (!document.querySelector('#setting-quality')) {
      throw new Error('in-match settings did not expose #setting-quality');
    }
    // Stop background RAF rendering while the test performs its explicit tier draws.
    // The match remains paused by the settings modal; visibility is restored before
    // the viewport-reflow portion below.
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  });

  const tiers = [
    ['high', 2, 4, 2], ['medium', 1.5, 2, 1], ['low', 1, 0, 0], ['high', 2, 4, 2],
  ];
  const snapshots = await page.evaluate(tiers => {
    const game = window.__starfall;
    const select = document.querySelector('#setting-quality');
    if (!select) throw new Error('in-match quality selector disappeared');
    return tiers.map(([quality]) => {
      // Dispatch the real settings change synchronously, then perform exactly one
      // renderer draw. No Playwright action wait or two-draw game.advance() wrapper.
      select.value = quality;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      if (game.settings.quality !== quality) {
        throw new Error(`quality change did not apply: expected ${quality}, got ${game.settings.quality}`);
      }
      const renderer = game.renderer;
      renderer.draw(game.world, {
        ...renderer.displayTier, quality, fps: 60, fpsTier: 'high', dt: 0, alpha: 1,
      });
      const probe = window.tierProbe;
      return {
        worldIntact: game.world === probe.world && game.world.time === probe.time,
        rendererIntact: renderer === probe.renderer,
        paused: game.world.paused,
        quality: probe.quality,
        detail: probe.detail,
        requested: probe.requested,
        actual: probe.actual,
        supported: probe.supported,
        usesTarget: probe.usesTarget,
        drawErrors: [...(probe.drawErrors || [])],
        dpr: renderer.dpr,
        width: renderer.width,
        height: renderer.height,
        canvasSize: [renderer.canvas.width, renderer.canvas.height],
        overlaySize: [renderer.overlay.width, renderer.overlay.height],
      };
    });
  }, tiers);

  for (let i = 0; i < tiers.length; i++) {
    const [quality, dpr, requested, detail] = tiers[i];
    const current = snapshots[i];
    assert.ok(current.worldIntact && current.rendererIntact && current.paused);
    assert.equal(current.quality, quality, 'probe records the quality used by the completed draw');
    assert.deepEqual([current.dpr, current.requested, current.detail], [dpr, requested, detail]);
    assert.deepEqual(current.canvasSize, [Math.round(current.width * dpr), Math.round(current.height * dpr)]);
    assert.deepEqual(current.overlaySize, [Math.round(current.width * 2), Math.round(current.height * 2)]);
    const actual = Math.max(0, ...current.supported.filter(n => n >= 2 && n <= requested));
    assert.equal(current.actual, actual);
    // Bloom keeps an offscreen target bound even when MSAA is unavailable.
    assert.equal(current.usesTarget, quality === 'medium' || quality === 'high');
    assert.deepEqual(current.drawErrors, []);
  }

  await page.evaluate(() => {
    delete document.hidden;
    const renderer = window.__starfall.renderer;
    const draw = renderer.draw;
    renderer.draw = function (...args) {
      draw.apply(this, args);
      window.tierProbe.viewport = [this.width, this.height];
    };
  });
  await page.setViewportSize({ width: 820, height: 460 });
  await page.waitForFunction(
    () => window.tierProbe.viewport?.join() === '820,460',
    null,
    { timeout: 5000 },
  );
  const resized = await page.evaluate(() => {
    const { world, renderer } = window.__starfall;
    const probe = window.tierProbe;
    return {
      sameMatch: world === probe.world && renderer === probe.renderer && world.time === probe.time,
      paused: world.paused,
      canvas: [renderer.canvas.width, renderer.canvas.height],
      overlay: [renderer.overlay.width, renderer.overlay.height],
      viewport: probe.viewport,
    };
  });
  assert.deepEqual(resized, {
    sameMatch: true, paused: true,
    canvas: [1640, 920], overlay: [1640, 920], viewport: [820, 460],
  });
  assert.deepEqual(errors, []);
});


test('battle viewport commits before the next frame, without drawing or advancing a paused match', () => {
  const { ctx, world, renderer, frames, resizes, draws, box, listeners, layoutTasks } = battleFrameHarness();
  ctx.resizeBattle();
  ctx.showModal('settings', '', { pause: true });
  const prior = { time: world.time, draws: draws.length, sizes: resizes.length };
  Object.assign(box, { width: 390, height: 844 });
  listeners.resize();
  listeners.visualResize();
  listeners.orientationchange();
  listeners.containerResize();
  assert.equal(layoutTasks.length, 1, 'coalesce repeated visibility/layout signals within the task');
  assert.equal(resizes.length, prior.sizes);
  layoutTasks.shift()();
  assert.deepEqual([renderer.width,renderer.height],[390,844]);
  assert.equal(resizes.length, prior.sizes + 1);
  assert.equal(draws.length, prior.draws, 'layout is not a scene draw');
  assert.equal(world.time, prior.time);
  frames(1, 16);
  assert.equal(resizes.length, prior.sizes + 1, 'first frame presents the existing viewport, not a second allocation');
  assert.equal(draws.length, prior.draws + 1);
  assert.equal(world.time, prior.time);
});


test('Canvas2D viewport still reflows on the existing paint frame', () => {
  const { ctx, renderer, frames, box, listeners, layoutTasks, resizes, draws } = battleFrameHarness();
  renderer.is3D = false;
  ctx.resizeBattle();
  const prior = { sizes: resizes.length, draws: draws.length };
  Object.assign(box, { width: 390, height: 844 });
  listeners.resize();
  listeners.containerResize();
  assert.equal(layoutTasks.length, 0);
  assert.equal(resizes.length, prior.sizes);
  frames(1, 16);
  assert.deepEqual([renderer.width,renderer.height],[390,844]);
  assert.equal(resizes.length, prior.sizes + 1);
  assert.equal(draws.length, prior.draws + 1);
});

test('frozen WebGL repaints changed views once and commits portrait before MSAA validation', () => {
  const { ctx, renderer, world, draws, frames, box, listeners, layoutTasks } = battleFrameHarness();
  ctx.frozen = true;
  ctx.window.devicePixelRatio = 1;
  const syncs = [];
  Object.setPrototypeOf(renderer, Renderer3D.prototype);
  delete renderer.resize;
  Object.assign(renderer, {
    canvas: {}, overlay: {}, camera: { x: 0, y: 0 }, bound: 57.5,
    view: new Float32Array(16), vp: new Float32Array(16), ivp: new Float32Array(16),
    _syncMsaaTarget() { syncs.push([this.width, this.height]); },
  });
  Object.assign(box, { width: 1812, height: 2176 });
  ctx.resizeBattle();
  const time = world.time, prior = draws.length;
  frames(15, 200);
  assert.equal(draws.length, prior + 1);
  ctx.settings.cameraDistance = 'near';
  frames(15, 200);
  assert.equal(draws.length, prior + 2);
  const before = renderer.viewCorners();
  Object.assign(box, { width: 390, height: 844 });
  listeners.resize();
  layoutTasks.shift()();
  assert.deepEqual([renderer.width, renderer.height], [390, 844]);
  assert.deepEqual([renderer.canvas.width, renderer.canvas.height], [390, 844]);
  assert.notDeepEqual(renderer.viewCorners(), before);
  assert.equal(world.time, time);
  assert.deepEqual(syncs, [[1812, 2176]]);
  // Stop at the first scene access after the actual draw prologue.
  const stop = new Error('scene reached');
  assert.throws(() => Renderer3D.prototype.draw.call(renderer, {
    get player() { throw stop; },
  }), error => error === stop);
  assert.deepEqual(syncs, [[1812, 2176], [390, 844]]);
  frames(15, 200);
  assert.equal(draws.length, prior + 3);
  assert.equal(world.time, time);
  ctx.frozen = false;
  frames(3, 16);
  assert.equal(draws.length, prior + 6);
});
