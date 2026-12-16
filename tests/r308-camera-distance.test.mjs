import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { M } from '../dist/glkit.js';
import { CAMERA_DISTANCE_ORDER, Renderer3D, computeCameraLens, normalizeCameraDistance } from '../dist/render3d.js';
import { Renderer, CAMERA_FOLLOW_OFFSET_Y } from '../dist/render.js';
import { launch, serveDist, startFrozen } from './browser-harness.mjs';

const presets = ['near', 'medium', 'far'];
const close = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) < tolerance, `${a} expected ${b}`);
const increasing = ([a, b, c]) => assert.ok(a < b && b < c, `${a} < ${b} < ${c}`);
function area(points) {
  return Math.abs(points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + p.x * q.y - p.y * q.x;
  }, 0)) / 2;
}
function camera(Type = Renderer3D) {
  const r = Object.assign(Object.create(Type.prototype), {
    canvas: {}, camera: { x: 0, y: 0 }, bound: 57.5, manualTime: 0,
    view: M.ident(), vp: M.ident(), ivp: M.ident(), cameraShake: { offset: { x: 0, y: 0, roll: 0 } },
  });
  r.resize(1280, 720);
  return r;
}

test('r308 legacy lens is exact and portrait half-spans stay distinct', () => {
  for (const bad of ['ultra', null, 123, undefined, '__proto__']) assert.equal(normalizeCameraDistance(bad), 'medium');
  for (const aspect of [16/9, 2.56, .83, 9/16, .39, 1, .65]) {
    let fov = 32 * Math.PI / 180, distance = 27.5;
    const need = 7.5 / aspect;
    if (distance * Math.tan(fov / 2) < need) {
      fov = Math.min(44 * Math.PI / 180, 2 * Math.atan(need / distance));
      distance = need / Math.tan(fov / 2);
    }
    assert.deepEqual(computeCameraLens(aspect), { fov, distance });
    assert.deepEqual(computeCameraLens(aspect, 'medium'), computeCameraLens(aspect));
    const lenses = presets.map(p => computeCameraLens(aspect, p));
    increasing(lenses.map(l => l.distance));
    const spans = lenses.map(l => aspect * l.distance * Math.tan(l.fov / 2));
    increasing(spans);
    if (aspect < 1) {
      assert.ok(spans[1] >= spans[0] * 1.15 && spans[2] >= spans[1] * 1.15);
      spans.forEach((span, i) => close(span, [6.2, 7.5, 9][i]));
    }
  }
});

test('r308 exponential zoom, epic focus, resize, reset and frozen frames', () => {
  const r = camera();
  assert.equal(r.getCameraDistance(), 'medium');
  assert.equal(r.distance, 27.5);
  close(r.pitchDegrees, 46); close(r.fov * 180 / Math.PI, 32); close(r.lead, -2.87);
  r.setCameraDistance('far');
  assert.equal(r.distance, 27.5);
  const step = dt => { r._stepCameraLens(dt); r._updateCamera(); };
  step(.1);
  close(r.distance, 35 - 7.5 / Math.E);
  step(.5);
  close(r.distance, 35, .02); close(r.pitchDegrees, 50, .011); close(r.lead, -3.5, .002);
  step(0);
  assert.equal(r.distance, 35);
  r.tallK = 1; r._updateCamera(); close(r.distance, 37.8);
  r.tallK = 0;
  r.setCameraDistance('near', { immediate: true });
  assert.equal(r.distance, 22); close(r.pitchDegrees, 43);
  r.setCameraDistance('far'); r.resize(344, 882);
  close(r.pitchDegrees, 57); close(r.lead, -7.5);
  close(r.distance, computeCameraLens(344/882, 'far').distance);
  r.setCameraDistance('near'); r.resetCamera();
  close(r.pitchDegrees, 51); close(r.lead, -5.1);
});

test('r308 3D and 2D projection, hero size and minimap footprint', () => {
  for (const Type of [Renderer3D, Renderer]) {
    const r = camera(Type);
    if (Type === Renderer) {
      r.resetCamera({ x: 0, y: 0 });
      assert.equal(r.camera.y, CAMERA_FOLLOW_OFFSET_Y);
      assert.equal(r.camera.y, -1.65);
      assert.equal(r.scale, 720 / 23);
      r.setCameraDistance('far'); r._stepCameraLens(.1);
      assert.ok(r.scale > 720 / 23 * .78 && r.scale < 720 / 23);
    }
    const sizes = [], areas = [];
    for (const preset of presets) {
      r.setCameraDistance(preset, { immediate: true });
      const screen = r.worldToScreen(2, -3), point = r.screenToWorld(screen.x, screen.y);
      close(point.x, 2, .05); close(point.y, -3, .05);
      sizes.push(r.heroScreenFraction?.() ?? r.scale);
      areas.push(area(r.viewCorners()));
    }
    increasing(sizes.reverse()); increasing(areas);
  }
});

test('r308 reduced motion applies the lens without a draw', t => {
  const original = globalThis.matchMedia;
  t.after(() => {
    if (original) globalThis.matchMedia = original;
    else delete globalThis.matchMedia;
  });
  globalThis.matchMedia = query => ({ matches: query === '(prefers-reduced-motion: reduce)' });
  const r = camera(), flat = camera(Renderer);
  r.setCameraDistance('far'); flat.setCameraDistance('near');
  assert.equal(r.distance, 35);
  close(flat.scale, 720 / 23 * 1.22);
});

test('r308 actual settings handlers migrate old saves and keep one storage key', () => {
  const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
  const section = (start, end) => app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start)));
  let stored = '{"cameraDistance":"invalid","muted":true}';
  const group = () => ({
    children: presets.map(value => ({ value, setAttribute(k,v){ this[k]=v; } }))
  });
  const zoom = group(), setting = group();
  const ctx = {
    CAMERA_DISTANCE_ORDER, normalizeCameraDistance, renderer:camera(),
    localStorage: {
      getItem(key) { assert.equal(key, 'sf-rebuild-settings'); return stored; },
      setItem(key, value) { assert.equal(key, 'sf-rebuild-settings'); stored = value; },
    },
    $: id => ({ '#camera-zoom':zoom, '#setting-camera-distance':setting }[id] ?? {}),
    audio:{ setVolumes(){}, setMuted(){}, setMusic(){} }, clickSound(){}, notify(){}, syncObjectiveHints(){},
  };
  const code = section('const clamp =', 'const fmt =') + section('const storage =', 'const audio = new GameAudio') +
    section('function saveSettings()', '// GAP-289') + section('function validateSavedSettings(', 'function openSaveSlots(') +
    '({settings, cycleCameraDistance, chooseCameraDistance, validateSavedSettings})';
  const api = runInNewContext(code, ctx);
  assert.equal(api.settings.cameraDistance, 'medium');
  const old = { ...api.settings };
  delete old.cameraDistance;
  assert.equal(api.validateSavedSettings(old).cameraDistance, 'medium');
  assert.throws(() => api.validateSavedSettings({ ...old, quality:'bad' }), /损坏/);
  const checkSaved = preset => {
    assert.equal(ctx.renderer.getCameraDistance(), preset);
    for (const ui of [zoom, setting]) {
      assert.deepEqual(ui.children.map(b => b['aria-pressed']), presets.map(p => String(p === preset)));
    }
    assert.equal(JSON.parse(stored).muted, true);
    assert.equal(runInNewContext(code, { ...ctx }).settings.cameraDistance, preset);
  };
  for (const preset of ['far','near','medium']) {
    api.cycleCameraDistance();
    checkSaved(preset);
  }
  for (const preset of ['near','far','far','medium']) {
    api.chooseCameraDistance(preset);
    checkSaved(preset);
  }
});

// The simulation is frozen in both UI modes, but app.js still continuously
// renders (including Canvas2D). Leave a real task/input window after each
// self-rescheduling callback; one-shot paint witnesses and startFrozen still
// run natively. No renderer/quality/geometry or event is mocked.
function paceRecurringFrames() {
  const request = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  const deferred = new Map();
  let running, nextId = -1;
  function run(callback, time) {
    running = callback;
    try { callback.call(window, time); }
    finally { running = undefined; }
  }
  window.requestAnimationFrame = callback => {
    if (callback !== running) return request(time => run(callback, time));
    const id = nextId--;
    const task = { timer: setTimeout(() => {
      task.frame = request(time => {
        deferred.delete(id);
        run(callback, time);
      });
    }, 200) };
    deferred.set(id, task);
    return id;
  };
  window.cancelAnimationFrame = id => {
    const task = deferred.get(id);
    if (!task) return cancel(id);
    clearTimeout(task.timer);
    if (task.frame != null) cancel(task.frame);
    deferred.delete(id);
  };
}

test('r314 camera harness yields between recurring frames but preserves one-shot RAF and cancellation', () => {
  let next = 0, recurring = 0, once = 0, handle;
  const frames = new Map(), timers = new Map();
  const window = {
    requestAnimationFrame(fn) { frames.set(++next, fn); return next; },
    cancelAnimationFrame(id) { frames.delete(id); }
  };
  runInNewContext(`(${paceRecurringFrames})()`, {
    window,
    setTimeout(fn, delay) { assert.equal(delay, 200); timers.set(++next, fn); return next; },
    clearTimeout(id) { timers.delete(id); }
  });
  function drain(queue) {
    for (const [id, fn] of [...queue]) {
      if (queue.delete(id)) fn(16);
    }
  }
  function frame() { recurring++; handle = window.requestAnimationFrame(frame); }
  window.requestAnimationFrame(frame);
  window.requestAnimationFrame(() => once++);
  drain(frames);
  assert.deepEqual([recurring, once, frames.size, timers.size], [1, 1, 0, 1]);
  drain(timers);
  drain(frames);
  assert.deepEqual([recurring, once, frames.size, timers.size], [2, 1, 0, 1]);
  window.cancelAnimationFrame(handle); // cancel before the native frame was requested
  drain(timers);
  drain(frames);
  assert.equal(recurring, 2);
  window.requestAnimationFrame(frame);
  drain(frames);
  drain(timers);
  window.cancelAnimationFrame(handle); // cancel after native RAF was requested
  drain(frames);
  assert.deepEqual([recurring, once, frames.size, timers.size], [3, 1, 0, 0]);
});

function zoomReadiness({ id, preset }) {
  const button = document.querySelector(`#camera-zoom button[value="${preset}"]`);
  if (!button) { delete window.r308ZoomProbe; return false; }
  const { x, y, width, height } = button.getBoundingClientRect();
  const style = getComputedStyle(button);
  const after = {
    x, y, width, height,
    visible: width > 0 && height > 0 && style.visibility === 'visible' && style.display !== 'none',
    enabled: !button.disabled && !button.closest('[inert]'),
    hit: button.contains(document.elementFromPoint(x + width / 2, y + height / 2))
  };
  const now = performance.now();
  const previous = window.r308ZoomProbe;
  window.r308ZoomProbe = { id, button, time: now, sample: after };
  if (previous?.id !== id || previous.button !== button ||
      !after.visible || !after.enabled || !after.hit) return false;
  if (JSON.stringify(previous.sample) !== JSON.stringify(after)) return false;
  if (now - previous.time < 50) {
    // Timer polling can fire fractionally early; retain the first
    // stable observation rather than resetting its elapsed time.
    window.r308ZoomProbe = previous;
    return false;
  }
  return { before: previous.sample, after };
}

test('r314 zoom probe requires a fresh visible, enabled, stable hit pair', () => {
  let now = 0, attached = false, blocked = false, x = 20, inert = false;
  const button = {
    getBoundingClientRect: () => ({ x, y: 20, width: 30, height: 30 }),
    disabled: false, closest: () => inert ? {} : null, contains: target => target === button
  };
  const ctx = {
    window: {}, performance: { now: () => now },
    document: {
      querySelector: () => attached ? button : null,
      elementFromPoint: () => blocked ? null : button
    },
    getComputedStyle: () => ({ visibility: 'visible', display: 'grid' })
  };
  const sample = runInNewContext(`(${zoomReadiness})`, ctx);
  const at = (time, id = 1) => { now = time; return sample({ id, preset: 'far' }); };
  assert.equal(at(0), false); // missing DOM
  attached = true;
  assert.equal(at(1), false); // first observation
  assert.equal(at(50), false); // less than 50ms apart
  x = 21;
  assert.equal(at(51), false); // geometry changed
  blocked = true;
  assert.equal(at(101), false); // overlay hits instead
  blocked = false;
  assert.equal(at(151), false); // recover, but need a second real hit
  inert = true;
  assert.equal(at(201), false);
  inert = false;
  assert.equal(at(251), false);
  const stable = at(301);
  assert.deepEqual(stable.before, stable.after);
  assert.equal(stable.after.hit && stable.after.enabled && stable.after.visible, true);
  assert.equal(at(351, 2), false); // a new click cannot reuse old samples
});

const views = [[1280,720], [844,390], [882,344], [640,320], [1812,2176], [390,844], [344,882], [320,780]];
// Capture the actual hide in the mutation microtask, before the next software
// draw. A timer poll can miss that window even when the HUD closed on time.
function observeLoadingClose(attempt) {
  const panel = document.querySelector('#match-loading');
  const probe = window.r315LoadingProbe = { attempt, started: performance.now() };
  return new Promise(resolve => {
    const observer = new MutationObserver(sample);
    function sample() {
      const state = {
        screen: window.__starfall.screen,
        signalHidden: document.querySelector('#loading').hidden,
        hidden: panel.hidden, closing: panel.classList.contains('is-closing'),
        native: document.querySelector('#loading-progress').value,
        text: document.querySelector('#loading-percent').textContent,
        meter: document.querySelector('#loading-track').style.getPropertyValue('--loaded')
      };
      Object.assign(probe, state, { sampled: performance.now() });
      if (state.hidden) {
        observer.disconnect();
        resolve(state);
      }
    }
    observer.observe(panel, { attributes: true, attributeFilter: ['hidden', 'class'] });
    observer.observe(document.querySelector('#loading-track'), { attributes: true, attributeFilter: ['style'] });
    sample();
  });
}

for (const mode of ['webgl2', 'canvas2d']) test('r308 controls, layout and saved preference in ' + mode, async t => {
  const { browser, skip } = await launch();
  if (skip) return t.skip(skip);
  let server;
  try {
    server = await serveDist();
    // openGame seeds storage on every navigation. Keep real storage across reloads here.
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    // Both frozen renderers can compete with the loading close tasks and
    // protocol polling. This fixture tests camera geometry, not live FPS.
    await page.addInitScript(paceRecurringFrames);
    await page.goto(server.url + (mode === 'canvas2d' ? '?renderer=2d' : ''));
    const zoom = page.locator('#camera-zoom');
    const check = async preset => {
      assert.equal(await zoom.getAttribute('aria-label'), '战场视角');
      const active = zoom.locator('button[aria-pressed="true"]');
      assert.equal(await active.getAttribute('value'), preset);
      assert.equal(await active.textContent(), { near:'近', medium:'中', far:'远' }[preset]);
      assert.equal(await page.evaluate(() => window.__starfall.renderer.getCameraDistance()), preset);
    };
    let loadingAttempt = 0;
    const waitForLoading = async () => {
      const attempt = ++loadingAttempt;
      let result;
      try {
        result = await page.waitForFunction(observeLoadingClose, attempt, { timeout: 7000 });
      } catch (error) {
        // A stalled page must not turn timeout diagnostics into another
        // unbounded protocol wait. This does not extend the 7s readiness cap.
        let timer;
        const evidence = await Promise.race([
          page.evaluate(() => window.r315LoadingProbe).catch(e => String(e)),
          new Promise(resolve => { timer = setTimeout(() => resolve('probe unavailable'), 1000); })
        ]).finally(() => clearTimeout(timer));
        throw new Error(`${mode} loading not hidden: ${error.message}; last probe: ${JSON.stringify(evidence)}`, { cause: error });
      }
      const state = await result.jsonValue();
      await result.dispose();
      assert.deepEqual(state, { screen: 'battle', signalHidden: true, hidden: true,
        closing: false, native: 100, text: '100%', meter: '100%' });
    };
    const startReadyFrozen = async () => {
      if (mode === 'canvas2d') return startFrozen(page, { beforeAdvance: waitForLoading });
      await startFrozen(page);
      await waitForLoading();
    };
    let probe = 0;
    const clickZoom = async (width, height, expected) => {
      // Avoid locator.evaluate's separate attaching/selector wait and its
      // nested page-side 30s loop. One bounded, timer-polled readiness probe
      // checks two actual DOM hit/geometry samples, then uses real input.
      let handle;
      try {
        handle = await page.waitForFunction(zoomReadiness, { id: ++probe, preset: expected }, { polling: 50, timeout: 30000 });
      } catch (error) {
        throw new Error(`zoom not ready in ${mode} ${width}x${height} before switching to ${expected}: ${error.message}`, { cause: error });
      }
      const { before, after } = await handle.jsonValue();
      await handle.dispose();
      assert.deepEqual(after, before, 'zoom geometry changed before click');
      assert.ok(after.visible && after.enabled && after.hit, JSON.stringify(after));
      await page.mouse.click(after.x + after.width / 2, after.y + after.height / 2);
    };
    await startReadyFrozen();
    assert.equal(await page.locator('#battle').getAttribute('data-renderer'), mode);
    await check('medium');
    for (const [width, height] of views) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(() => window.__starfall.renderer.width === innerWidth &&
        window.__starfall.renderer.height === innerHeight, null, { polling: 50 });
      assert.ok(await zoom.isVisible());
      const issues = await zoom.evaluate(button => {
        const rect = button.getBoundingClientRect(), problems = [];
        const bg = getComputedStyle(button).backgroundColor;
        if (!(Number(bg.match(/[.0-9]+/g)?.[3]) < .65)) problems.push(bg);
        if (rect.left < 0 || rect.top < 0 || rect.right > innerWidth || rect.bottom > innerHeight ||
            rect.right > button.closest('.mini-wrap').getBoundingClientRect().right + .1) problems.push('bounds');
        if (!button.contains(document.elementFromPoint(rect.x + rect.width/2, rect.y + rect.height/2))) problems.push('hit');
        for (const node of document.querySelectorAll('#shop-bag,#camera-follow,#objective,#hud-autobuy,#quick-buy,#hero-card,#joystick')) {
          const b = node.getBoundingClientRect();
          if (b.width && b.height && rect.left < b.right && rect.right > b.left && rect.top < b.bottom && rect.bottom > b.top) problems.push(node.id);
        }
        return problems;
      });
      assert.deepEqual(issues, [], width + 'x' + height);
      const metrics = {};
      for (const preset of ['far', 'near', 'medium']) {
        await clickZoom(width, height, preset);
        await check(preset);
        metrics[preset] = await page.evaluate(() => {
          const r = window.__starfall.renderer;
          window.__starfall.advance(0, 1.5);
          return { size: r.heroScreenFraction?.() ?? r.scale, corners: r.viewCorners() };
        });
        if (process.env.R308_SHOTS) await page.screenshot({
          path: `${process.env.R308_SHOTS}/${mode}-${width}x${height}-${preset}.png`, animations: 'disabled'
        });
      }
      increasing(presets.map(p => area(metrics[p].corners)));
      increasing(presets.map(p => metrics[p].size).reverse());
    }
    await page.setViewportSize({ width:1280, height:720 });
    for (const preset of ['far','near','medium','far']) {
      await page.keyboard.press('v');
      await check(preset);
    }
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('sf-rebuild-settings')).cameraDistance), 'far');
    await page.reload(); await startReadyFrozen(); await check('far');
    await page.keyboard.press('Escape');
    const setting = page.locator('#setting-camera-distance');
    const selected = setting.locator('button[aria-pressed="true"]');
    assert.equal(await selected.getAttribute('value'), 'far');
    await setting.locator('button[value="near"]').click(); await check('near');
    assert.equal(await selected.getAttribute('value'), 'near');
    await page.click('#settings-reset'); await check('medium');
    assert.equal(await selected.getAttribute('value'), 'medium');
    await page.evaluate(() => localStorage.setItem('sf-rebuild-settings', JSON.stringify({ cameraDistance:'invalid' })));
    await page.reload(); await startReadyFrozen(); await check('medium');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server?.close();
  }
});
