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
const displayRuntime =
  section('function setDisplayQuality(', 'function resize(){') +
  section('function fpsClass(', 'function frame(');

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
      dataset: {}, classList: { toggle() {} }, setAttribute() {}, querySelector() {},
      addEventListener(event, callback) { this[event] = callback; },
    });
    return elements.get(id);
  };
  const ctx = {
    $, DisplayPerformance, resolveDisplayTier, world, renderer, canvas, screen: 'battle', battleMsaaOverride: undefined,
    modalType: null, pauseForModal: false, heldScoreboard: false, pressed: new Set(),
    displayPerformance: new DisplayPerformance(), lastBattleDraw: 1000, battleDisplayDirty: false, battleScaleDirty: false,
    settings: { quality: 'high' }, window: { devicePixelRatio: 3 }, navigator: { webdriver: false },
    battle: { getBoundingClientRect: () => ({ width: 640, height: 360 }) },
    SETTINGS_KEY: 'sf-rebuild-settings', storage: { write: (key, value) => saved.push([key, value.quality]) },
    escape: String, syncBattleState() {}, clickSound() {}, autoBuyNote: () => ({ text: '', warn: false }),
  };
  runInNewContext(
    displayRuntime + section('function showModal(', "$('#overlay').addEventListener") +
    section('const DISPLAY_QUALITY_HINTS', 'function showQuit('), ctx,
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

test('battle RAF applies bidirectional DPR hysteresis only across continuous gameplay draws', () => {
  const resizes = [], draws = [], fps = {};
  const world = {
    time: 0, player: { heroId: 'fighter' }, paused: false, winner: null,
    step(dt) { this.time += dt; },
  };
  const renderer = {
    is3D: true, dpr: 2,
    resize(width, height, dpr, overlayDpr, tier) {
      this.dpr = dpr;
      resizes.push([dpr, overlayDpr, tier.msaaSamples, tier.groundDetail]);
    },
    draw(match, options) { draws.push([match, options.quality, this.dpr]); },
  };
  const ctx = {
    DisplayPerformance, resolveDisplayTier, world, renderer, screen: 'battle', battleMsaaOverride: undefined,
    displayPerformance: null, lastBattleDraw: null, battleDisplayDirty: false, battleScaleDirty: false,
    settings: { quality: 'high' }, window: { devicePixelRatio: 3 }, navigator: { webdriver: false },
    battle: { getBoundingClientRect: () => ({ width: 640, height: 360 }), classList: { contains: () => false } },
    document: { hidden: false }, frozen: false, modalType: null, aimSlot: null, pointerSeen: false,
    lastFrame: 0, accumulator: 0, hudTime: 0, renderTime: 0, pressed: new Set(), autoAttackHeld: false,
    audio: { tickBattleSounds() {}, update() {} }, battleLocked: () => false,
    battleState: () => ({ inputBlocked: false }), moveVector: () => ({ x: 0, y: 0 }),
    clamp: (x, lo, hi) => Math.min(hi, Math.max(lo, x)), getHero: () => ({}), drainHitShakes: () => 0,
    peek: { step() {} }, moveRipples: new Map(), updateGuideArrow() {}, updateHUD() {}, drawMinimap() {},
    minimap: {}, requestAnimationFrame() {}, $: id => id === '#fps' ? fps : null,
    SETTINGS_KEY: 'sf-rebuild-settings', storage: { write() {} },
  };
  runInNewContext(displayRuntime + section('function frame(', '\nrequestAnimationFrame(frame);'), ctx);
  ctx.resetBattlePerformance();
  let now = 0;
  const frames = (count, interval) => {
    for (let n = 0; n < count; n++) ctx.frame(now += interval);
  };
  ctx.frame(now);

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
    const present = renderer._presentBattlePass;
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
    renderer._presentBattlePass = function () {
      present.call(this);
      window.tierProbe.presentError = gl.getError();
    };
    document.querySelector('#pause-button').click();
  });

  for (const [quality, dpr, requested, detail] of [
    ['high', 2, 4, 2], ['medium', 1.5, 2, 1], ['low', 1, 0, 0], ['high', 2, 4, 2],
  ]) {
    await page.selectOption('#setting-quality', quality);
    await page.waitForFunction(quality => window.tierProbe.quality === quality, quality);
    const current = await page.evaluate(() => {
      const game = window.__starfall, r = game.renderer, probe = window.tierProbe;
      return {
        worldIntact: game.world === probe.world && game.world.time === probe.time,
        rendererIntact: r === probe.renderer,
        paused: game.world.paused,
        detail: probe.detail, requested: probe.requested, actual: probe.actual,
        supported: probe.supported, usesTarget: probe.usesTarget, presentError: probe.presentError,
        dpr: r.dpr, width: r.width, height: r.height,
        canvasSize: [r.canvas.width, r.canvas.height], overlaySize: [r.overlay.width, r.overlay.height],
      };
    });
    assert.ok(current.worldIntact && current.rendererIntact && current.paused);
    assert.deepEqual([current.dpr, current.requested, current.detail], [dpr, requested, detail]);
    assert.deepEqual(current.canvasSize, [Math.round(current.width * dpr), Math.round(current.height * dpr)]);
    assert.deepEqual(current.overlaySize, [Math.round(current.width * 2), Math.round(current.height * 2)]);
    const actual = Math.max(0, ...current.supported.filter(n => n >= 2 && n <= requested));
    assert.equal(current.actual, actual);
    assert.equal(current.usesTarget, actual > 0);
    assert.equal(current.presentError, 0);
  }
  assert.deepEqual(errors, []);
});
