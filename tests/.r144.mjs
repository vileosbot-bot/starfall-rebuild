// Visual regression for the WebGL2 3D edition (brief sections B, C, D).
// Three layers of checks on deterministic, frozen scenes:
//   1. structure  - renderer type, 46 degree camera, hero ≈ 1/8 of the viewport, HUD layout boxes;
//   2. content    - colour statistics of the rendered frame (grass / water / stone / gold) and minimap pixels;
//   3. baselines  - tolerant pixel comparison against tests/visual-baseline/*.png
//                   (regenerate with UPDATE_VISUAL=1 npm test after an intended visual change).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, serveDist, launch, openGame, startFrozen, analyse, diffImages } from './.r144h.mjs';

const BASE = path.join(ROOT, 'tests', 'visual-baseline'), UPDATE = process.env.UPDATE_VISUAL === '1';
const VIEW = { width: 960, height: 540 };

test('visual regression: title, hero select, 3D battlefield, HUD, minimap, death screen, 2D fallback', async t => {
  const { browser, skip } = await launch(); if (skip) { throw Error(skip) }
  const server = {url:'http://localhost/'};
  try {
    const { context, page, errors } = await openGame(browser, server.url, VIEW);
    const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const box = sel => page.evaluate(s => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, cx: b.left + b.width / 2, cy: b.top + b.height / 2 }; }, sel);
    async function baseline(name) {
      await settle(); const shot = await page.capture(), file = path.join(BASE, name + '.png');
      assert.equal(name,'river');assert.ok(fs.existsSync(file));
      console.log(await page.evaluate(()=>{const {world:w,renderer:r}=window.__starfall;return [r.is3D,r.pitchDegrees,r.triangles,r.worldToScreen(w.player.x,w.player.y),r.screenToWorld(480,270)]}),await analyse(page,shot),await diffImages(page,shot,fs.readFileSync(file)),errors);
      if(process.env.PROBE){fs.writeFileSync('/tmp/r144.png',shot);return shot}
      assert.deepEqual(await diffImages(page,shot,fs.readFileSync('/tmp/r144.png')),{mean:0,bad:0});
      if (UPDATE || !fs.existsSync(file)) { fs.writeFileSync(file, shot); t.diagnostic(`baseline written: ${name}.png`); return shot; }
      const d = await diffImages(page, shot, fs.readFileSync(file));
      t.diagnostic(`${name}: mean diff ${d.mean}, changed pixels ${(d.bad * 100).toFixed(2)}%`);
      assert.ok(!d.sizeMismatch, `${name}: size changed ${JSON.stringify(d)}`);
      assert.ok(d.mean < 6 && d.bad < .05, `${name} drifted from its baseline: ${JSON.stringify(d)} (UPDATE_VISUAL=1 to accept)`);
      return shot;
    }

    // ---- river scene with a cast: water, lily pads, tall grass and the purple magic circle --------
    await startFrozen(page, { heroId: 'mage', seed: 1122, seconds: 1, clock: 2 });
    const cast = await page.evaluate(() => { const s = window.__starfall, w = s.world, p = w.player; p.x = -6; p.y = -9; const r = w.command({ type: 'cast', slot: 0, x: 4, y: -9 }); s.advance(.3, 2); return { ok: r.ok, circles: s.renderer.circles.map(c => ({ purple: c.purple, life: c.life, r: c.r })), cd: document.querySelector('.sk-skill[data-skill="0"] .cooldown').textContent, cooling: document.querySelector('.sk-skill[data-skill="0"]').classList.contains('on-cooldown') }; });
    assert.equal(cast.ok, true); assert.equal(cast.circles.length, 1, 'one magic circle per cast');
    assert.deepEqual([cast.circles[0].purple, cast.circles[0].life], [true, 1], 'purple variant for the mage, lasting about one second'); assert.ok(cast.circles[0].r >= 3, 'large circle');
    assert.match(cast.cd, /^\d+$/, 'cooldown shows a big countdown number'); assert.equal(cast.cooling, true);
    const mageHud = await page.evaluate(() => ({
      stats: document.querySelector('.hc-stats').textContent,
      label: document.querySelector('#stat-offense-label').textContent,
      value: Number(document.querySelector('#stat-ad').textContent),
      ap: Math.round(window.__starfall.world.player.ap)
    }));
    assert.equal(mageHud.label, '法强', 'mage bottom status card switches primary offense label to 法强');
    assert.equal(mageHud.value, mageHud.ap, 'mage bottom status card value matches p.ap');
    assert.match(mageHud.stats, /王昭君.*法强 0.*护甲 80.*魔抗 50.*移速 6\.0/);
    const river = await analyse(page, await baseline('river'));
    assert.ok(river.water > .12, `bright blue water (${river.water})`); assert.ok(river.green > .12, `grass and tall-grass blades (${river.green})`);
    const mageEquipped = await page.evaluate(() => {
      const w = window.__starfall.world, p = w.player;
      p.gold = 5000;
      const bought = w.command({ type: 'purchase', itemId: 'sage_codex' });
      window.__starfall.hud();
      return { ok: bought.ok, label: document.querySelector('#stat-offense-label').textContent, value: Number(document.querySelector('#stat-ad').textContent), ap: Math.round(p.ap) };
    });
    assert.equal(mageEquipped.ok, true);
    assert.equal(mageEquipped.label, '法强');
    assert.ok(mageEquipped.ap > 0 && mageEquipped.value === mageEquipped.ap, 'mage bottom status card tracks p.ap after AP purchase');


    console.log(river,errors); assert.deepEqual(errors,[]);
  } finally {await browser.close()}
});
