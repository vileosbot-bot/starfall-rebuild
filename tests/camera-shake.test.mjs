import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { M } from '../dist/glkit.js';
import { Renderer3D, CAMERA_FOV, SHAKE_DECAY, stepCameraShake } from '../dist/render3d.js';
import { Renderer } from '../dist/render.js';
import { serveDist, launch, openGame, startFrozen } from './browser-harness.mjs';

test('camera shake math: restrained non-zero offset when enabled, decays to zero in 0.3-0.5s, zero when disabled', () => {
  const state = { enabled: true, trauma: .52, time: 0, offset: { x: 0, y: 0, roll: 0 } };
  const first = stepCameraShake(state, 1 / 60, .95);
  const firstMag = Math.hypot(first.x, first.y);
  assert.ok(firstMag > .01 && firstMag < .3, `tower shake amplitude is perceptible yet restrained (${firstMag})`);
  assert.ok(Math.abs(first.roll) > 0 && Math.abs(first.roll) < .02, `roll is subtle (${first.roll})`);

  let elapsed = 1 / 60;
  let zeroAt = null;
  for (let i = 0; i < 60; i++) {
    stepCameraShake(state, 1 / 60, .95);
    elapsed += 1 / 60;
    if (state.trauma === 0 && zeroAt === null) zeroAt = elapsed;
  }
  assert.ok(zeroAt !== null && zeroAt >= .15 && zeroAt <= .30, `tower shake decays to zero within 0.15-0.30s (${zeroAt?.toFixed(3)}s, decay=${SHAKE_DECAY})`);
  assert.deepEqual(state.offset, { x: 0, y: 0, roll: 0 }, 'offset returns strictly to zero after decay');

  // Disabled state immediately clears trauma and yields zero offset
  const offState = { enabled: false, trauma: .8, time: 0, offset: { x: .1, y: .1, roll: .01 } };
  const off = stepCameraShake(offState, 1 / 60, 1);
  assert.deepEqual(off, { x: 0, y: 0, roll: 0 });
  assert.equal(offState.trauma, 0);
});

test('both renderers use full trauma squared before decay and clear on the next frame', () => {
  const dt = 1 / 60;
  for (const Ctor of [Renderer3D, Renderer]) {
    const r = Object.create(Ctor.prototype);
    Object.assign(r, { width: 960, height: 540, distance: 26 });
    // Sample the same wave phase at unit strength without advancing time.
    r.cameraShake = { enabled: true, trauma: 1, time: dt };
    const full = r._stepShake(0);
    r.cameraShake = { enabled: true, trauma: .12, time: 0 };
    const first = r._stepShake(dt);
    for (const key of ['x', 'y', 'roll']) {
      assert.ok(Math.abs(first[key] - full[key] * .12 ** 2) < 1e-12, Ctor.name + ' ' + key);
    }
    assert.ok(Math.abs(r.cameraShake.trauma - .08) < 1e-12);
    r._stepShake(.05);
    assert.equal(r.cameraShake.trauma, 0);
    assert.ok(Math.abs(r.getCameraShakeOffset().x) > 0);
    r._stepShake(dt);
    assert.deepEqual(r.getCameraShakeOffset(), { x: 0, y: 0, roll: 0 });
  }
});

test('3D shake moves the eye while the lookAt target stays centered', () => {
  const r = Object.create(Renderer3D.prototype);
  r.width = 960;
  r.height = 540;
  r.distance = 26;
  r.camera = { x: 12, y: -8 };
  r.proj = M.perspective(CAMERA_FOV, r.width / r.height, 1, 160);
  r.view = new Float32Array(16);
  r.vp = new Float32Array(16);
  r.ivp = new Float32Array(16);
  r.cameraShake = { enabled: true, trauma: .12, time: 0 };
  r._updateCamera();
  const before = r.eye;
  const offset = r._stepShake(1 / 60);
  r._updateCamera();
  const shift = Math.hypot(...r.eye.map((v, i) => v - before[i]));
  assert.ok(shift > 0 && Math.abs(shift - Math.hypot(offset.x, offset.y)) < 1e-12);
  const target = r.project(r.camera.x, 1.2, r.camera.y);
  assert.ok(Math.hypot(target.x - r.width / 2, target.y - r.height / 2) < 1e-3);
});

test('Renderer3D and Canvas2D Renderer share setCameraShake / shake / distance attenuation contract', () => {
  for (const [label, Ctor] of [['Renderer3D', Renderer3D], ['Renderer2D', Renderer]]) {
    const r = Object.create(Ctor.prototype);
    r.camera = { x: 0, y: 0 };
    r.width = 960;
    r.height = 540;
    r.distance = 26;
    r.scale = 24;
    r.cameraShake = { enabled: true, trauma: 0, time: 0, offset: { x: 0, y: 0, roll: 0 } };

    assert.equal(r.getCameraShake(), true, `${label}: enabled by default`);
    assert.equal(r.cameraShakeEnabled, true, `${label}: getter matches`);

    // Near vs mid vs far distance attenuation
    assert.equal(r.shake(.4, 5, 0), true, `${label}: near shake accepted`);
    assert.ok(Math.abs(r.cameraShake.trauma - .4) < 1e-9, `${label}: dist<=12 has full strength`);
    r.clearShake();
    assert.equal(r.shake(.4, 22, 0), true, `${label}: mid shake accepted`);
    assert.ok(Math.abs(r.cameraShake.trauma - .2) < 1e-9, `${label}: dist=22 has 0.5x attenuation`);
    r.clearShake();
    assert.equal(r.shake(.4, 40, 0), false, `${label}: dist>=32 attenuates to 0`);
    assert.equal(r.cameraShake.trauma, 0);

    // Turning off clears active trauma and ignores subsequent triggers
    assert.equal(r.shake(.6), true);
    r._stepShake(1 / 60);
    assert.ok(Math.hypot(r.getCameraShakeOffset().x, r.getCameraShakeOffset().y) > 0, `${label}: active offset > 0`);
    r.setCameraShake(false);
    assert.equal(r.getCameraShake(), false);
    assert.equal(r.cameraShake.trauma, 0);
    assert.deepEqual(r.getCameraShakeOffset(), { x: 0, y: 0, roll: 0 });
    assert.equal(r.shake(.6), false, `${label}: shake ignored while disabled`);
    r._stepShake(1 / 60);
    assert.deepEqual(r.getCameraShakeOffset(), { x: 0, y: 0, roll: 0 });
  }
});

test('app.js settings contract includes cameraShake default, ordering after showFps, and renderer wiring', () => {
  const app = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'dist', 'app.js'), 'utf8');
  assert.match(app, /DEFAULT_SETTINGS\s*=\s*\{[^}]*cameraShake:true/, 'DEFAULT_SETTINGS includes cameraShake:true');
  assert.match(app, /cameraShake:typeof saved\.cameraShake==='boolean'\?saved\.cameraShake:DEFAULT_SETTINGS\.cameraShake/, 'reads cameraShake strictly as boolean');
  const fpsIdx = app.indexOf('id="setting-fps"');
  const shakeIdx = app.indexOf('id="setting-camera-shake"');
  assert.ok(fpsIdx > 0 && shakeIdx > fpsIdx, 'camera shake row appears immediately after showFps row');
  assert.match(app, /<strong>镜头震动<\/strong>/, 'uses original 镜头震动 label');
  assert.match(app, /<strong>镜头震动<\/strong><small>[^<]*技能命中[^<]*暴击[^<]*<\/small>/, 'camera shake description covers skill hits and crits');
  assert.match(app, /renderer\?\.setCameraShake\?\.\(settings\.cameraShake\)/, 'syncs cameraShake to renderer on settings update');
  assert.match(app, /world\?\.hitShakes/, 'consumes world.hitShakes channel');
  assert.match(app, /list\.splice\(0\)/, 'drains world.hitShakes via splice(0)');
});

function browserTest(name, run) {
  test(name, async t => {
    const { browser, skip } = await launch();
    if (skip) return t.skip(skip);
    let server;
    try {
      server = await serveDist();
      await run(t, browser, server);
    } finally {
      try { await browser.close(); } finally { await server?.close(); }
    }
  });
}

browserTest('hitShakes channel e2e: tiers, 12..32 attenuation, sum-per-frame, drain, and cameraShake gating (3D + 2D)',
  async (t, browser, server) => {
    for (const mode of [{ name: 'webgl2', query: '' }, { name: 'canvas2d', query: '?renderer=2d' }]) {
      const context = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1, hasTouch: false, isMobile: false });
      const page = await context.newPage(), errors = [];
      page.on('pageerror', e => errors.push(String(e.message || e)));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      await page.addInitScript(() => {
        try { localStorage.removeItem('sf-rebuild-settings'); } catch {}
      });
      await page.goto(server.url + mode.query);
      await page.waitForFunction(() => !!window.__starfall, null, { timeout: 30000 });
      await startFrozen(page, { heroId: 'fighter', seed: 1122, seconds: 2, clock: 1.5 });

      const res = await page.evaluate(() => {
        const s = window.__starfall, w = s.world, r = s.renderer, p = w.player;
        const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red' && e.alive);
        const tower = w.entities.find(e => e.type === 'tower' && e.team === 'red' && e.alive);
        r.resetCamera(p);
        r.panTo(p.x, p.y);
        const cx = r.camera.x, cy = r.camera.y;

        const runCase = (entries) => {
          r.clearShake();
          w.hitShakes = entries.slice();
          s.hud();
          const remaining = w.hitShakes.length;
          const trauma = r.cameraShake.trauma;
          r.draw(w, { quality: s.settings.quality, dt: 1 / 60 });
          const firstOff = r.getCameraShakeOffset();
          let framesToZero = 0;
          if (trauma > 0) {
            for (let i = 0; i < 30; i++) {
              // The first draw exercises integration. Only the shake clock changes during decay.
              r._stepShake(1 / 60);
              framesToZero++;
              const o = r.getCameraShakeOffset();
              if (o.x === 0 && o.y === 0 && o.roll === 0) break;
            }
          }
          const finalOff = r.getCameraShakeOffset();
          return { remaining, trauma, firstMag: Math.hypot(firstOff.x, firstOff.y), framesToZero, finalOff };
        };

        return {
          skillPlayer: runCase([{ x: cx + 4, y: cy, kind: 'skill', critical: false, sourceId: p.id, targetId: enemy.id }]),
          skillOther: runCase([{ x: cx + 4, y: cy, kind: 'skill', critical: false, sourceId: enemy.id, targetId: enemy.id }]),
          critPlayer: runCase([{ x: cx + 4, y: cy, kind: 'basic', critical: true, sourceId: enemy.id, targetId: p.id }]),
          critByPlayer: runCase([{ x: cx + 4, y: cy, kind: 'basic', critical: true, sourceId: p.id, targetId: enemy.id }]),
          critNonPlayer: runCase([{ x: cx + 4, y: cy, kind: 'basic', critical: true, sourceId: enemy.id, targetId: tower.id }]),
          basicPlayer: runCase([{ x: cx + 4, y: cy, kind: 'basic', critical: false, sourceId: enemy.id, targetId: p.id }]),
          towerPlayer: runCase([{ x: cx + 4, y: cy, kind: 'tower', critical: false, sourceId: tower.id, targetId: p.id }]),
          emptyChannel: runCase([]),
          minionNonPlayer: runCase([{ x: cx + 2, y: cy, kind: 'basic', critical: false, sourceId: enemy.id, targetId: tower.id }]),
          towerNonPlayer: runCase([{ x: cx + 2, y: cy, kind: 'tower', critical: false, sourceId: tower.id, targetId: enemy.id }]),
          distNear12: runCase([{ x: cx + 12, y: cy, kind: 'skill', critical: false, sourceId: p.id, targetId: enemy.id }]),
          distMid22: runCase([{ x: cx + 22, y: cy, kind: 'skill', critical: false, sourceId: p.id, targetId: enemy.id }]),
          distFar32: runCase([{ x: cx + 32, y: cy, kind: 'skill', critical: false, sourceId: p.id, targetId: enemy.id }]),
          distFar40: runCase([{ x: cx + 40, y: cy, kind: 'skill', critical: false, sourceId: p.id, targetId: enemy.id }]),
          maxPerFrame: runCase([
            { x: cx + 2, y: cy, kind: 'basic', critical: true, sourceId: p.id, targetId: enemy.id },
            { x: cx + 2, y: cy, kind: 'basic', critical: false, sourceId: enemy.id, targetId: p.id },
            { x: cx + 2, y: cy, kind: 'tower', critical: false, sourceId: tower.id, targetId: p.id },
            { x: cx + 2, y: cy, kind: 'skill', critical: false, sourceId: p.id, targetId: enemy.id }
          ]),
          maxAfterAtten: runCase([
            { x: cx + 22, y: cy, kind: 'skill', critical: false, sourceId: p.id, targetId: enemy.id },
            { x: cx + 2, y: cy, kind: 'tower', critical: false, sourceId: tower.id, targetId: p.id }
          ])
        };
      });

      const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${mode.name}/${label}: expected trauma ${expected}, got ${actual}`);
      // Exact tier checks aligned with original (skill player 0.12 / other 0.06, crit involving player 0.12, tower player 0.10)
      for (const [k, exp] of [['skillPlayer', .12], ['skillOther', .06], ['critPlayer', .12], ['critByPlayer', .12], ['towerPlayer', .1]]) {
        assert.equal(res[k].remaining, 0, `${mode.name}/${k}: hitShakes drained via splice(0)`);
        near(res[k].trauma, exp, k);
        assert.ok(res[k].firstMag > 0, `${mode.name}/${k}: non-zero camera offset when enabled (${res[k].firstMag})`);
        assert.deepEqual(res[k].finalOff, { x: 0, y: 0, roll: 0 }, `${mode.name}/${k}: decays cleanly back to zero`);
      }
      // Non-triggering / empty channel cases (non-crit basic & non-player crit produce zero shake, matching original)
      for (const k of ['emptyChannel', 'basicPlayer', 'critNonPlayer', 'minionNonPlayer', 'towerNonPlayer']) {
        assert.equal(res[k].remaining, 0, `${mode.name}/${k}: drained`);
        near(res[k].trauma, 0, k);
        assert.equal(res[k].firstMag, 0, `${mode.name}/${k}: zero offset`);
      }
      // Distance attenuation 12..32
      near(res.distNear12.trauma, .12, 'dist=12 full strength');
      near(res.distMid22.trauma, .06, 'dist=22 half strength');
      near(res.distFar32.trauma, 0, 'dist=32 zero');
      near(res.distFar40.trauma, 0, 'dist=40 zero');
      assert.equal(res.distFar32.firstMag, 0, `${mode.name}: dist=32 produces zero offset`);
      assert.equal(res.distFar40.firstMag, 0, `${mode.name}: dist=40 produces zero offset`);
      // GAP-124: sum the individually attenuated entries, not their maximum (0.12 + 0 + 0.10 + 0.12 = 0.34).
      near(res.maxPerFrame.trauma, .34, 'same-frame sum takes 0.34');
      assert.equal(res.maxPerFrame.remaining, 0, `${mode.name}/maxPerFrame: drained`);
      // GAP-124: attenuate each hit before summing (0.12 * 0.5 + 0.10 = 0.16).
      near(res.maxAfterAtten.trauma, .16, 'sum after distance attenuation (0.06 + 0.10)');

      // Toggle cameraShake OFF via UI -> hitShakes must drain yet produce strictly zero offset & no delayed shake on re-enable
      await page.click('#pause-button');
      await page.waitForSelector('#setting-camera-shake');
      await page.locator('#setting-camera-shake').scrollIntoViewIfNeeded();
      await page.click('#setting-camera-shake');
      await page.click('#settings-done');

      const offRes = await page.evaluate(() => {
        const s = window.__starfall, w = s.world, r = s.renderer, p = w.player;
        const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red' && e.alive);
        r.resetCamera(p);
        r.panTo(p.x, p.y);
        const baseProj = r.worldToScreen(p.x, p.y);
        w.hitShakes = [
          { x: r.camera.x, y: r.camera.y, kind: 'skill', critical: false, sourceId: p.id, targetId: enemy.id },
          { x: r.camera.x, y: r.camera.y, kind: 'tower', critical: false, sourceId: enemy.id, targetId: p.id }
        ];
        s.hud();
        const remaining = w.hitShakes.length;
        const trauma = r.cameraShake.trauma;
        r.draw(w, { quality: s.settings.quality, dt: 1 / 60 });
        const off = r.getCameraShakeOffset();
        const afterProj = r.worldToScreen(p.x, p.y);
        return { remaining, trauma, off, projDrift: Math.hypot(afterProj.x - baseProj.x, afterProj.y - baseProj.y) };
      });
      assert.equal(offRes.remaining, 0, `${mode.name}/off: hitShakes still drained while disabled`);
      assert.equal(offRes.trauma, 0, `${mode.name}/off: zero trauma while disabled`);
      assert.deepEqual(offRes.off, { x: 0, y: 0, roll: 0 }, `${mode.name}/off: zero offset while disabled`);
      assert.ok(offRes.projDrift < 1e-6, `${mode.name}/off: projection untouched while disabled`);

      // Re-enable cameraShake -> no stale shake fires, and fresh skill hit shakes & decays cleanly
      await page.click('#pause-button');
      await page.waitForSelector('#setting-camera-shake');
      await page.locator('#setting-camera-shake').scrollIntoViewIfNeeded();
      await page.click('#setting-camera-shake');
      await page.click('#settings-done');

      const reOn = await page.evaluate(() => {
        const s = window.__starfall, w = s.world, r = s.renderer, p = w.player;
        s.hud();
        r.draw(w, { quality: s.settings.quality, dt: 1 / 60 });
        const staleOff = r.getCameraShakeOffset();
        w.hitShakes = [{ x: r.camera.x, y: r.camera.y, kind: 'skill', critical: false, sourceId: p.id, targetId: p.id }];
        s.hud();
        r.draw(w, { quality: s.settings.quality, dt: 1 / 60 });
        const freshOff = r.getCameraShakeOffset();
        for (let i = 0; i < 19; i++) r._stepShake(1 / 60);
        r.draw(w, { quality: s.settings.quality, dt: 1 / 60 });
        return { staleOff, freshMag: Math.hypot(freshOff.x, freshOff.y), finalOff: r.getCameraShakeOffset() };
      });
      assert.deepEqual(reOn.staleOff, { x: 0, y: 0, roll: 0 }, `${mode.name}/re-enable: no stale hitShake fires`);
      assert.ok(reOn.freshMag > 0, `${mode.name}/re-enable: fresh hitShake triggers non-zero offset`);
      assert.deepEqual(reOn.finalOff, { x: 0, y: 0, roll: 0 }, `${mode.name}/re-enable: decays back to zero`);

      t.diagnostic(`${mode.name}: hitShakes tiers verified (skillP=0.12 skillO=0.06 critP=0.12 basicP=0 critNonP=0 towerP=0.10, mid22=0.06, far32=0, sameFrameSum=0.34, attenuatedSum=0.16)`);
      assert.deepEqual(errors, [], `${mode.name}: no page errors`);
      await context.close();
    }
  });

browserTest('camera shake e2e: default on, live toggle, reset defaults, event offsets & decay (3D + 2D) and 4 viewports layout',
  async (t, browser, server) => {
    const disjoint = (a, b) => a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
    // ---- 1. Real-time toggle, reset defaults, and event-driven camera offset on WebGL2 (3D) & Canvas2D ----
    for (const mode of [{ name: 'webgl2', query: '' }, { name: 'canvas2d', query: '?renderer=2d' }]) {
      const context = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1, hasTouch: false, isMobile: false });
      const page = await context.newPage(), errors = [];
      page.on('pageerror', e => errors.push(String(e.message || e)));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      await page.addInitScript(() => {
        try {
          if (!sessionStorage.getItem('sf-r12-clean')) {
            localStorage.removeItem('sf-rebuild-settings');
            sessionStorage.setItem('sf-r12-clean', '1');
          }
        } catch {}
      });
      await page.goto(server.url + mode.query);
      await page.waitForFunction(() => !!window.__starfall, null, { timeout: 30000 });
      await startFrozen(page, { heroId: 'fighter', seed: 1122, seconds: 2, clock: 1.5 });

      const init = await page.evaluate(() => ({
        kind: document.querySelector('#battle').dataset.renderer,
        setting: window.__starfall.settings.cameraShake,
        rendererEnabled: window.__starfall.renderer.getCameraShake(),
        offset: window.__starfall.renderer.getCameraShakeOffset()
      }));
      assert.equal(init.kind, mode.name, `${mode.name}: expected renderer active`);
      assert.equal(init.setting, true, `${mode.name}: cameraShake defaults to true`);
      assert.equal(init.rendererEnabled, true, `${mode.name}: renderer starts with cameraShake enabled`);
      assert.deepEqual(init.offset, { x: 0, y: 0, roll: 0 });

      // Open pause settings, toggle 镜头震动 OFF -> renderer updates immediately & persists
      await page.click('#pause-button');
      await page.waitForSelector('#setting-camera-shake');
      assert.equal(await page.evaluate(() => document.querySelector('#setting-camera-shake').checked), true);
      await page.locator('#setting-camera-shake').scrollIntoViewIfNeeded();
      await page.click('#setting-camera-shake');
      const afterOff = await page.evaluate(() => ({
        checked: document.querySelector('#setting-camera-shake').checked,
        setting: window.__starfall.settings.cameraShake,
        rendererEnabled: window.__starfall.renderer.getCameraShake(),
        saved: JSON.parse(localStorage.getItem('sf-rebuild-settings') || '{}').cameraShake
      }));
      assert.deepEqual(afterOff, { checked: false, setting: false, rendererEnabled: false, saved: false }, `${mode.name}: toggling off syncs renderer immediately and persists`);
      await page.click('#settings-done');

      // With cameraShake OFF: trigger tower destruction and player death -> camera offset must stay strictly 0
      const offRun = await page.evaluate(() => {
        const s = window.__starfall, w = s.world, r = s.renderer, p = w.player;
        const tower = w.entities.find(e => e.type === 'tower' && e.team === 'red' && e.alive);
        const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red' && e.alive);
        r.resetCamera(p);
        r.panTo(p.x, p.y);
        const baseProj = r.worldToScreen(p.x, p.y);
        const baseEye = r.eye ? [...r.eye] : null;
        w._kill(tower, p);
        s.hud();
        r.draw(w, { quality: s.settings.quality, dt: 1 / 60 });
        const afterTowerOff = r.getCameraShakeOffset();
        const afterTowerProj = r.worldToScreen(p.x, p.y);

        w._damage(enemy, p, 99999, 'true', 'skill');
        s.hud();
        r.draw(w, { quality: s.settings.quality, dt: 1 / 60 });
        const afterDeathOff = r.getCameraShakeOffset();
        const afterDeathProj = r.worldToScreen(p.x, p.y);
        const afterDeathEye = r.eye ? [...r.eye] : null;
        return { baseProj, baseEye, afterTowerOff, afterTowerProj, afterDeathOff, afterDeathProj, afterDeathEye };
      });
      assert.deepEqual(offRun.afterTowerOff, { x: 0, y: 0, roll: 0 }, `${mode.name}: disabled shake keeps offset 0 on tower destroy`);
      assert.deepEqual(offRun.afterDeathOff, { x: 0, y: 0, roll: 0 }, `${mode.name}: disabled shake keeps offset 0 on player death`);
      assert.ok(Math.hypot(offRun.afterTowerProj.x - offRun.baseProj.x, offRun.afterTowerProj.y - offRun.baseProj.y) < 1e-6, `${mode.name}: projection unchanged when disabled (tower)`);
      assert.ok(Math.hypot(offRun.afterDeathProj.x - offRun.baseProj.x, offRun.afterDeathProj.y - offRun.baseProj.y) < 1e-6, `${mode.name}: projection unchanged when disabled (death)`);
      if (offRun.baseEye) assert.deepEqual(offRun.afterDeathEye, offRun.baseEye, `${mode.name}: 3D eye unchanged when disabled`);

      // Click 恢复默认 -> cameraShake returns to true and renderer updates immediately
      await page.click('#pause-button');
      await page.waitForSelector('#settings-reset');
      await page.click('#settings-reset');
      const afterReset = await page.evaluate(() => ({
        checked: document.querySelector('#setting-camera-shake').checked,
        setting: window.__starfall.settings.cameraShake,
        rendererEnabled: window.__starfall.renderer.getCameraShake(),
        saved: JSON.parse(localStorage.getItem('sf-rebuild-settings') || '{}').cameraShake
      }));
      assert.deepEqual(afterReset, { checked: true, setting: true, rendererEnabled: true, saved: true }, `${mode.name}: reset defaults restores cameraShake=true`);
      await page.click('#settings-done');

      // Start fresh frozen match and verify tower destroy, player death, epic monster kill and core destroy shake & decay
      await startFrozen(page, { heroId: 'fighter', seed: 1122, seconds: 2, clock: 1.5 });
      const onRun = await page.evaluate(async () => {
        const s = window.__starfall, w = s.world, r = s.renderer, p = w.player;
        const measureEvent = async (triggerFn, delayed = false) => {
          r.resetCamera(p);
          r.panTo(p.x, p.y);
          const camBefore = { x: r.camera.x, y: r.camera.y };
          const eyeBefore = r.eye && [...r.eye];
          const projBefore = r.worldToScreen(p.x, p.y);
          triggerFn();
          s.hud();
          if (delayed) {
            // Render real frames while keeping the camera and simulated match fixed.
            const step = w.step;
            w.step = () => {};
            s.freeze(false);
            try {
              for (let i = 0; i < 180 && r.cameraShake.trauma === 0; i++) {
                await new Promise(resolve => requestAnimationFrame(resolve));
              }
            } finally {
              s.freeze(true);
              w.step = step;
            }
          }
          r.draw(w, { quality: s.settings.quality, dt: 1 / 60 });
          const firstOff = r.getCameraShakeOffset();
          const eyeShift = eyeBefore && Math.hypot(...r.eye.map((v, i) => v - eyeBefore[i]));
          const projDuring = r.worldToScreen(p.x, p.y);
          const projShiftPx = Math.hypot(projDuring.x - projBefore.x, projDuring.y - projBefore.y);
          const camDuring = { x: r.camera.x, y: r.camera.y };
          let framesToZero = 0;
          for (let i = 0; i < 45; i++) {
            r._stepShake(1 / 60);
            framesToZero++;
            const o = r.getCameraShakeOffset();
            if (o.x === 0 && o.y === 0 && o.roll === 0) break;
          }
          const finalOff = r.getCameraShakeOffset();
          // Refresh the 3D view at the sampled offset before measuring projection recovery.
          r._updateCamera?.();
          const projAfter = r.worldToScreen(p.x, p.y);
          return {
            firstMag: Math.hypot(firstOff.x, firstOff.y),
            projShiftPx, eyeShift,
            framesToZero,
            decaySec: (framesToZero + 1) / 60,
            finalOff,
            camDrift: Math.hypot(camDuring.x - camBefore.x, camDuring.y - camBefore.y),
            projReturnErr: Math.hypot(projAfter.x - projBefore.x, projAfter.y - projBefore.y)
          };
        };

        const tower = w.entities.find(e => e.type === 'tower' && e.team === 'red' && e.alive);
        p.x = tower.x - 3; p.y = tower.y; w._buildGrid();
        const towerRes = await measureEvent(() => w._kill(tower, p));

        p.x = 20; p.y = 24; w._buildGrid();
        const epicRes = await measureEvent(() => w._event('announce', '我方击败星陨巨灵', 'blue', { key: 'epic_slain', variant: 'star_colossus', monsterName: '星陨巨灵' }), true);

        const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red' && e.alive);
        p.x = 0; p.y = 0; enemy.x = 2; enemy.y = 0; w._buildGrid();
        const deathRes = await measureEvent(() => w._damage(enemy, p, 99999, 'true', 'skill'));

        const core = w.entities.find(e => e.type === 'core' && e.team === 'red');
        p.x = core.x - 3; p.y = core.y; w._buildGrid();
        const coreRes = await measureEvent(() => w._event('victory', '胜利 · 敌方水晶已摧毁', 'blue'));
        return { towerRes, epicRes, deathRes, coreRes };
      });

      for (const [evName, res] of Object.entries(onRun)) {
        const minMag = evName === 'deathRes' ? 0.002 : 0.005, minShift = evName === 'deathRes' ? 0.05 : 0.25;
        assert.ok(res.firstMag > minMag, `${mode.name}/${evName}: non-zero camera shake offset (${res.firstMag})`);
        // With a fixed lookAt target, ground points near it can move by subpixel amounts.
        if (mode.name === 'webgl2') {
          assert.ok(Math.abs(res.eyeShift - res.firstMag) < 1e-9, `${evName}: eye receives the full shake`);
          assert.ok(res.projShiftPx < 20, `${evName}: restrained ground projection shift`);
        } else assert.ok(res.projShiftPx > minShift && res.projShiftPx < 20, `${mode.name}/${evName}: visible restrained screen shift (${res.projShiftPx.toFixed(2)}px)`);
        const minDecay = evName === 'deathRes' ? .03 : .10;
        assert.ok(res.decaySec >= minDecay && res.decaySec <= .35, `${mode.name}/${evName}: decays cleanly within ~${minDecay.toFixed(2)}-0.35s (${res.decaySec.toFixed(3)}s)`);
        assert.deepEqual(res.finalOff, { x: 0, y: 0, roll: 0 }, `${mode.name}/${evName}: decays back to exact zero`);
        assert.ok(res.camDrift < 1e-6, `${mode.name}/${evName}: logical camera focus is untouched (${res.camDrift})`);
        assert.ok(res.projReturnErr < 1e-4, `${mode.name}/${evName}: projection returns cleanly to baseline (${res.projReturnErr})`);
      }
      assert.ok(onRun.coreRes.firstMag > onRun.deathRes.firstMag, `${mode.name}: crystal shake is stronger than player death shake`);
      t.diagnostic(`${mode.name}: tower=${onRun.towerRes.projShiftPx.toFixed(2)}px/${onRun.towerRes.decaySec.toFixed(2)}s death=${onRun.deathRes.projShiftPx.toFixed(2)}px/${onRun.deathRes.decaySec.toFixed(2)}s core=${onRun.coreRes.projShiftPx.toFixed(2)}px/${onRun.coreRes.decaySec.toFixed(2)}s`);
      assert.deepEqual(errors, [], `${mode.name}: no page errors`);
      await context.close();
    }

    // ---- 2. Four viewport layout & clickability audit: 960x540, 1280x720, 844x390, 800x600 ----
    const viewports = [
      { width: 960, height: 540, touch: false },
      { width: 1280, height: 720, touch: false },
      { width: 844, height: 390, touch: true },
      { width: 800, height: 600, touch: false }
    ];
    for (const view of viewports) {
      const tag = `${view.width}x${view.height}`;
      const { context, page, errors } = await openGame(browser, server.url, { ...view, query: '?renderer=2d' });
      await page.evaluate(() => window.__starfall.freeze(true));

      const checkSettingsPanel = async (mode) => {
        const input = page.locator('#setting-camera-shake');
        await input.scrollIntoViewIfNeeded();
        const layout = await page.evaluate(() => {
          const rect = el => {
            const b = el.getBoundingClientRect();
            return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height };
          };
          const modal = document.querySelector('#modal');
          const head = modal.querySelector('.modal-header');
          const body = modal.querySelector('.modal-body');
          const foot = modal.querySelector('.modal-footer');
          const rows = [...body.querySelectorAll('.setting-row')];
          const labels = rows.map(r => r.querySelector('strong')?.textContent);
          const fpsRow = document.querySelector('#setting-fps').closest('.setting-row');
          const shakeRow = document.querySelector('#setting-camera-shake').closest('.setting-row');
          const shakeInput = document.querySelector('#setting-camera-shake');
          const sr = rect(shakeInput);
          const hitEl = document.elementFromPoint(sr.left + sr.w / 2, sr.top + sr.h / 2);
          return {
            vw: innerWidth, vh: innerHeight,
            modal: { ...rect(modal), sw: modal.scrollWidth, cw: modal.clientWidth },
            head: rect(head),
            body: { ...rect(body), sw: body.scrollWidth, cw: body.clientWidth, sh: body.scrollHeight, ch: body.clientHeight },
            foot: rect(foot),
            labels,
            fpsIdx: labels.indexOf('显示帧率'),
            shakeIdx: labels.indexOf('镜头震动'),
            fpsRect: rect(fpsRow),
            shakeRowRect: rect(shakeRow),
            shakeInputRect: sr,
            shakeRowSw: shakeRow.scrollWidth,
            shakeRowCw: shakeRow.clientWidth,
            shakeDesc: shakeRow.querySelector('small')?.textContent || '',
            hitMatches: hitEl === shakeInput || shakeRow.contains(hitEl)
          };
        });

        assert.equal(layout.shakeIdx, layout.fpsIdx + 1, `${tag} ${mode}: 镜头震动 row sits right after 显示帧率`);
        assert.match(layout.shakeDesc, /技能命中.*暴击/, `${tag} ${mode}: camera shake description includes skill hit & crit`);
        assert.ok(layout.shakeRowRect.h <= 76, `${tag} ${mode}: camera shake row height stays compact (${layout.shakeRowRect.h})`);
        assert.ok(layout.modal.left >= -0.5 && layout.modal.top >= -0.5 && layout.modal.right <= layout.vw + 1 && layout.modal.bottom <= layout.vh + 1, `${tag} ${mode}: modal fits within viewport`);
        assert.ok(layout.modal.sw <= layout.modal.cw + 1 && layout.body.sw <= layout.body.cw + 1, `${tag} ${mode}: zero horizontal overflow`);
        assert.ok(layout.shakeRowSw <= layout.shakeRowCw + 1, `${tag} ${mode}: camera shake row has no horizontal overflow`);
        assert.ok(layout.shakeRowRect.top >= layout.body.top - 1 && layout.shakeRowRect.bottom <= layout.body.bottom + 1, `${tag} ${mode}: camera shake row visible inside body without clipping`);
        assert.ok(disjoint(layout.shakeRowRect, layout.head) && disjoint(layout.shakeRowRect, layout.foot), `${tag} ${mode}: camera shake row does not overlap header or footer`);
        assert.ok(layout.shakeRowRect.top >= layout.fpsRect.bottom - 1, `${tag} ${mode}: camera shake row sits below 显示帧率 without overlap`);
        assert.equal(layout.hitMatches, true, `${tag} ${mode}: camera shake toggle is unobstructed at its center`);

        // Click test proves the checkbox is genuinely clickable and toggles cleanly
        const before = await input.isChecked();
        await input.click();
        assert.equal(await input.isChecked(), !before, `${tag} ${mode}: clicking toggle flips state`);
        if (mode === 'match') {
          assert.equal(await page.evaluate(() => window.__starfall.renderer.getCameraShake()), !before, `${tag} ${mode}: in-match click updates renderer live`);
        }
        await input.click();
        assert.equal(await input.isChecked(), before, `${tag} ${mode}: clicking again restores state`);
        t.diagnostic(`viewport ${tag} [${mode}]: modal=${Math.round(layout.modal.w)}x${Math.round(layout.modal.h)} body=${Math.round(layout.body.ch)}/${Math.round(layout.body.sh)} shakeRow=${Math.round(layout.shakeRowRect.w)}x${Math.round(layout.shakeRowRect.h)}@${Math.round(layout.shakeRowRect.left)},${Math.round(layout.shakeRowRect.top)} hit=${layout.hitMatches}`);
      };

      await page.click('[data-action="settings"]');
      await page.waitForSelector('#setting-camera-shake');
      await checkSettingsPanel('menu');
      await page.click('#settings-done');

      await startFrozen(page, { heroId: 'fighter', seed: 1122, seconds: 2, clock: 1.5 });
      await page.click('#pause-button');
      await page.waitForSelector('#setting-camera-shake');
      await checkSettingsPanel('match');
      await page.click('#settings-done');

      assert.deepEqual(errors, [], `${tag}: no page errors`);
      await context.close();
    }
  });
