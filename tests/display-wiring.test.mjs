import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { DisplayPerformance, resolveDisplayTier } from '../dist/display.js';
import { Renderer3D } from '../dist/render3d.js';
import { launch, openGame, serveDist } from './browser-harness.mjs';

test('the in-match quality handler resizes the existing renderer and updates its ground pass', () => {
  const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
  const world = { paused: true };
  const detailWrites = [];
  const renderer = Object.assign(Object.create(Renderer3D.prototype), {
    is3D: true, canvas: {}, overlay: {}, ground: {}, groundP: { u: { uDetail: 'detail' } }, stoneTex: {},
    gl: {
      useProgram() {}, uniformMatrix4fv() {}, uniform1f() {}, uniform2f() {}, uniform3fv() {},
      activeTexture() {}, bindTexture() {}, bindVertexArray() {}, drawArrays() {},
      uniform1i(location, value) { if (location === 'detail') detailWrites.push(value); },
    },
    _syncMsaaTarget() {}, _updateCamera() {},
  });
  const saved = [];
  const ctx = {
    DisplayPerformance, resolveDisplayTier, world, renderer, screen: 'battle', battleMsaaOverride: undefined,
    displayPerformance: new DisplayPerformance(), lastBattleDraw: 1000, battleDisplayDirty: false,
    settings: { quality: 'high' }, window: { devicePixelRatio: 3 }, navigator: { webdriver: false },
    battle: { getBoundingClientRect: () => ({ width: 640, height: 360 }) },
    saveSettings: () => saved.push(ctx.settings.quality),
  };
  const handler = app.match(/^  \$\('#setting-quality'\)\.addEventListener\('change',.*$/m)?.[0];
  assert.ok(handler);
  const select = {
    addEventListener(event, change) {
      assert.equal(event, 'change');
      this.change = value => change({ target: { value } });
    },
  };
  ctx.$ = id => id === '#setting-quality' ? select : {};

  const readSection = (start, end) => app.slice(app.indexOf(start), app.indexOf(end));
  runInNewContext(
    readSection('function setDisplayQuality(', 'function resize(){') +
    readSection('function fpsClass(', 'function frame(') + handler, ctx,
  );
  for (let frame = 0; frame < 90; frame++) ctx.displayPerformance.sampleFrame(.05);
  assert.ok(ctx.displayPerformance.resolutionScale < 1);
  for (const [quality, dpr, samples, detail] of [
    ['medium', 1.5, 2, 1], ['low', 1, 0, 0], ['high', 2, 4, 2],
  ]) {
    ctx.battleDisplayDirty = false;
    select.change(quality);
    assert.strictEqual(ctx.world, world);
    assert.strictEqual(ctx.renderer, renderer);
    assert.equal(world.paused, true);
    assert.equal(ctx.battleDisplayDirty, true);
    assert.equal(ctx.displayPerformance.resolutionScale, 1);
    assert.equal(ctx.lastBattleDraw, null);
    assert.equal(renderer.displayTier.msaaSamples, samples);
    assert.deepEqual(renderer.canvas, { width: 640 * dpr, height: 360 * dpr });
    assert.deepEqual(renderer.overlay, { width: 1280, height: 720 });
    renderer._drawGround(0);
    assert.equal(detailWrites.at(-1), detail);
  }
  assert.deepEqual(saved, ['medium', 'low', 'high']);

  ctx.battleMsaaOverride = 0;
  select.change('medium');
  assert.equal(renderer.displayTier.msaaSamples, 0);
  assert.equal(renderer.displayTier.groundDetail, 1);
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
