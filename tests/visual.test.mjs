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
import { ROOT, serveDist, launch, openGame, startFrozen, analyse, diffImages } from './browser-harness.mjs';

const BASE = path.join(ROOT, 'tests', 'visual-baseline'), UPDATE = process.env.UPDATE_VISUAL === '1';
const VIEW = { width: 960, height: 540 };

test('visual regression: title, hero select, 3D battlefield, HUD, minimap, death screen, 2D fallback', async t => {
  const { browser, skip } = await launch(); if (skip) { t.skip(skip); return; }
  const server = await serveDist();
  try {
    const { context, page, errors } = await openGame(browser, server.url, VIEW);
    const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const box = sel => page.evaluate(s => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, cx: b.left + b.width / 2, cy: b.top + b.height / 2 }; }, sel);
    async function baseline(name) {
      await settle();
      const frozenScene = name === 'spawn' || name === 'river';
      const shot = await page.screenshot(frozenScene ? { animations: 'disabled' } : {});
      if (frozenScene) {
        const state = await page.evaluate(() => {
          const { renderer, world } = window.__starfall;
          return { tier: renderer.renderProfile.effectiveTier, fps: document.querySelector('#fps').textContent, clock: renderer.clock, time: world.time };
        });
        t.diagnostic(`${name}: frozen scene ${JSON.stringify(state)}`);
        assert.equal(state.tier, 'high', `${name}: frozen rendering must not depend on measured FPS`);
        assert.equal(state.clock, name === 'spawn' ? 1.5 : 2, `${name}: fixed render clock`);
        assert.ok(Math.abs(state.time - (name === 'spawn' ? 2 : 1.3)) < 1e-6, `${name}: fixed simulation time (${state.time})`);
      }
      const file = path.join(BASE, name + '.png');
      if (UPDATE || !fs.existsSync(file)) { fs.writeFileSync(file, shot); t.diagnostic(`baseline written: ${name}.png`); return shot; }
      const d = await diffImages(page, shot, fs.readFileSync(file));
      t.diagnostic(`${name}: mean diff ${d.mean}, changed pixels ${(d.bad * 100).toFixed(2)}%`);
      assert.ok(!d.sizeMismatch, `${name}: size changed ${JSON.stringify(d)}`);
      assert.ok(d.mean < 6 && d.bad < .05, `${name} drifted from its baseline: ${JSON.stringify(d)} (UPDATE_VISUAL=1 to accept)`);
      return shot;
    }

    // ---- title page: navy starfield, gold serif title -----------------------------------------
    await page.evaluate(() => window.__starfall.freeze(true));
    const title = await analyse(page, await baseline('title'));
    assert.ok(title.dark > .6, `title page is a dark night sky (${title.dark})`);
    assert.ok(title.gold > .01, `gold title and button present (${title.gold})`);
    const titleFont = await page.evaluate(() => getComputedStyle(document.querySelector('.game-title')).fontFamily);
    assert.match(titleFont, /Serif|Song|SimSun/i, 'title uses a Songti/serif face');
    assert.equal(await page.evaluate(() => document.querySelectorAll('.obelisk').length), 2);
    const titleLogo = await box('.home-logo'), titleActions = await box('.home-actions'), titleCaption = await box('.home-caption'), titleFooter = await box('.home-footer');
    assert.ok(titleLogo.y >= 10, `title logo sits cleanly inside viewport (${titleLogo.y})`);
    assert.ok(titleCaption.y >= titleActions.y + titleActions.h + 8, `title caption sits cleanly below actions without overlap (${titleCaption.y} vs ${titleActions.y + titleActions.h})`);
    assert.ok(titleFooter.y >= titleCaption.y + titleCaption.h + 8 && titleFooter.y + titleFooter.h <= VIEW.height, `title footer sits cleanly below caption inside viewport (${titleFooter.y} vs ${titleCaption.y + titleCaption.h})`);

    // ---- hero select: five cards left, 3D hero on the pedestal, skill/stat panel right ---------
    await page.evaluate(() => { window.__starfall.select(); });
    await page.waitForFunction(() => !!window.__starfall.stage, null, { timeout: 30000 });
    await page.evaluate(() => { const s = window.__starfall.stage; s.setHero('fighter'); s.clock = 1; });
    await settle();
    const stage = await box('#hero-stage-canvas'), roster = await box('#roster'), detail = await box('#hero-detail');
    assert.equal(await page.evaluate(() => document.querySelectorAll('#roster .hero-card').length), 5);
    assert.ok(roster.cx < stage.cx && stage.cx < detail.cx, 'roster | stage | detail from left to right');
    assert.deepEqual(await page.evaluate(() => [document.querySelector('#stage-name').textContent, document.querySelector('#stage-role').textContent]), ['程咬金', '战士']);
    assert.match(await page.evaluate(() => document.querySelector('#hero-detail').textContent), /拦腰一斧.*冷却 6\.5~5 秒.*消耗 40~60.*距离 5\.5 米.*220\/275\/330\/385\/440\/495\(\+80%物攻\).*生命3450.*法力430.*物攻172.*攻速0\.90.*护甲104.*魔抗55.*移速6\.3.*射程2\.3/s);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#hero-detail .stat-grid span')].map(s => s.textContent)), ['生命3450', '法力430', '物攻172', '攻速0.90', '护甲104', '魔抗55', '移速6.3', '射程2.3']);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('[data-difficulty]')].map(b => b.textContent)), ['简单', '普通', '困难']);
    const selectShot = await baseline('select');
    const pedestal = await analyse(page, selectShot, { x: Math.round(stage.x), y: Math.round(stage.y + stage.h * .25), w: Math.round(stage.w), h: Math.round(stage.h * .75) });
    assert.ok(pedestal.gold > .01, `hero stage shows the gold-rimmed pedestal and armour (${pedestal.gold})`);

    // ---- battlefield at the spawn: WebGL2, 46 degrees, hero ≈ 1/8, HUD layout -------------------
    await startFrozen(page, { heroId: 'fighter', seed: 1122, seconds: 2, clock: 1.5 });
    // The existing reference images use the original 27.5 lens. Select its new
    // 'near' slot through the actual HUD; do not change the pixel tolerances.
    await page.waitForFunction(() => document.querySelector('#match-loading').hidden);
    await page.click('#camera-zoom');
    assert.equal(await page.evaluate(() => window.__starfall.renderer.getCameraDistance()), 'near');
    await page.evaluate(() => window.__starfall.advance(0, 1.5));
    // The loading lineup and match-start/HUD feedback use wall-clock timers;
    // startFrozen freezes simulation time only, so drain transient overlays first.
    await page.waitForFunction(() => {
      const banner = document.querySelector('#announce-banner-wrap');
      return document.querySelector('#match-loading').hidden &&
        !!banner && banner.hidden &&
        !document.querySelector('#announcement').classList.contains('show') &&
        document.querySelector('#toast').children.length === 0 &&
        document.querySelector('#killfeed').children.length === 0 &&
        document.querySelector('#kill-banner').hidden &&
        document.querySelector('#fps').hidden;
    }, null, { timeout: 30000 });
    const cam = await page.evaluate(() => { const r = window.__starfall.renderer, w = window.__starfall.world, p = w.player, a = r.worldToScreen(p.x, p.y), b = r.worldToScreen(p.x + 1, p.y), c = r.worldToScreen(p.x, p.y - 1), d = r.worldToScreen(p.x, p.y - 6), e = r.worldToScreen(p.x + 1, p.y - 6);
      return { kind: document.querySelector('#battle').dataset.renderer, is3D: !!r.is3D, pitch: r.pitchDegrees, hero: r.heroScreenFraction(), back: r.screenToWorld(a.x, a.y), p: { x: p.x, y: p.y }, a, unitNear: b.x - a.x, unitFar: e.x - d.x, up: a.y - c.y, h: innerHeight, w: innerWidth, tris: r.triangles }; });
    assert.equal(cam.kind, 'webgl2'); assert.equal(cam.is3D, true);
    assert.ok(Math.abs(cam.pitch - 46) < .01, `camera elevation is 46 degrees (${cam.pitch})`);
    // At 16:9, the r89 framing (46° pitch, 32° FOV, distance 27.5, lead -2.87)
    // projects the 2.8-unit hero to 12.42% or 67 px at 540p, matching CI.
    // Allow ±2 reference pixels (~3%) for small framing shifts while guarding zoom both ways.
    assert.ok(cam.hero >= 65 / 540 && cam.hero <= 69 / 540,
      `hero height should be 65–69 px at 540p (${cam.hero * 540} px)`);
    // No lateral lead or spawn clamp. At depth 26.973, (270 / tan 16°) / 26.973
    // gives 34.91 px/unit, so the existing 3 px limit catches even 0.1 unit of drift.
    const dx = cam.a.x - cam.w / 2, dy540 = (cam.a.y - cam.h / 2) * 540 / cam.h;
    assert.ok(Math.abs(dx) < 3, `camera follows the hero horizontally (dx = ${dx} px)`);
    // Lead -2.87 puts the hero south of center, on a 0.28-high spawn dais.
    // (2.87 sin 46° - 0.28 cos 46°) × 34.91 = 65.28 px down. Allow the same
    // ±2 px as for hero height above. Zero and reversed lead give -6.32 and -68.70 px.
    assert.ok(Math.abs(dy540 - 65.28) <= 2,
      `hero should be 65.28 ± 2 px below center at 540p (dy = ${dy540} px)`);
    // A flat/orthographic view would give a far-to-near ratio of 1.0.
    assert.ok(cam.unitFar < cam.unitNear * .90, `ground converges with distance (${cam.unitNear.toFixed(1)} -> ${cam.unitFar.toFixed(1)} px per unit)`);
    assert.ok(cam.up > 0 && cam.up < cam.unitNear, 'north is up-screen and foreshortened by the tilt');
    assert.ok(Math.hypot(cam.back.x - cam.p.x, cam.back.y - cam.p.y) < .35, 'screenToWorld inverts worldToScreen');
    const spawnShot = await baseline('spawn'), spawn = await analyse(page, spawnShot);
    assert.ok(spawn.stone > .15, `grey stone dais and paving dominate the spawn (${spawn.stone})`);
    assert.ok(spawn.gold > .004 && spawn.water > .01, `gold ring and blue crystal/ring visible (${spawn.gold}, ${spawn.water})`);

    const mini = await box('#minimap'), bag = await box('#shop-bag'), score = await box('#scorebar'), card = await box('#hero-card'), stick = await box('#joystick'), cluster = await box('#skill-controls'), top = await box('.hud-top-right'), objective = await box('#objective');
    assert.ok(Math.abs(mini.w - mini.h) < 1.5, 'minimap is square'); assert.ok(mini.x < 30 && mini.y < 30, 'minimap sits top-left');
    assert.ok(mini.w / VIEW.width > .17 && mini.w / VIEW.width < .23, `minimap is about 1/5 of the width (${(mini.w / VIEW.width).toFixed(3)})`);
    const miniStyle = await page.evaluate(() => { const s = getComputedStyle(document.querySelector('#minimap')); return { radius: parseFloat(s.borderTopLeftRadius), border: s.borderTopColor, bw: parseFloat(s.borderTopWidth), transform: s.transform }; });
    assert.ok(miniStyle.radius >= 6 && miniStyle.bw <= 2 && miniStyle.transform === 'none', 'rounded, thin frame, not rotated into a diamond');
    assert.equal(miniStyle.border, 'rgba(226, 182, 78, 0.72)', 'gold frame');
    assert.ok(bag.y >= mini.y + mini.h && bag.x < mini.x + mini.w, 'money-bag shop button hangs below the minimap');
    assert.ok(Math.abs(score.cx - VIEW.width / 2) < 4 && score.y < 20, 'score bar top-centre'); assert.ok(objective.y > score.y + score.h - 2 && Math.abs(objective.cx - VIEW.width / 2) < 4);
    assert.ok(top.x > VIEW.width * .65 && top.y < 20, 'record/gold top-right');
    assert.ok(Math.abs(card.cx - VIEW.width / 2) < 4 && card.y + card.h > VIEW.height - 20, 'hero card bottom-centre');
    assert.ok(stick.cx < VIEW.width * .2 && stick.cy > VIEW.height * .7 && Math.abs(stick.w - stick.h) < 1.5, 'round joystick bottom-left');
    assert.ok(cluster.x + cluster.w > VIEW.width - 30 && cluster.y + cluster.h > VIEW.height - 20, 'skill cluster bottom-right');
    const sk = {}; for (const [k, s] of Object.entries({ attack: '#attack-button', ult: '.sk-skill[data-skill="2"]', flash: '#flash', heal: '#heal', recall: '#recall', move: '.sk-skill[data-skill="1"]', burst: '.sk-skill[data-skill="0"]' })) sk[k] = await box(s + ' .sk-face');
    assert.ok(Object.values(sk).every(b => b.w <= sk.attack.w) && sk.attack.w > sk.ult.w && sk.ult.w > sk.flash.w, 'attack is the largest button, then the ultimate');
    assert.ok(sk.flash.cx < sk.heal.cx && sk.heal.cx < sk.recall.cx, 'outer arc runs left to right from flash through heal to recall');
    assert.ok(sk.flash.cy > sk.heal.cy && sk.heal.cy > sk.recall.cy, 'outer arc rises from flash through heal to recall');
    assert.ok(sk.attack.cx > sk.burst.cx && sk.attack.cy > sk.move.cy && sk.attack.cy > sk.ult.cy, 'attack is bottom right, below dash and ultimate');
    assert.deepEqual(await page.evaluate(() => ['#flash', '#heal', '#recall', '.sk-skill[data-skill="1"]', '.sk-skill[data-skill="2"]', '.sk-skill[data-skill="0"]'].map(s => document.querySelector(s + ' small').textContent)), ['闪现', '疗伤', '回城', '位移', '大招', '爆发']);
    const hud = await page.evaluate(() => ({ time: document.querySelector('#match-time').textContent, wave: document.querySelector('#wave-time').textContent, objective: document.querySelector('#objective').textContent, gold: document.querySelector('#gold').textContent, stats: document.querySelector('.hc-stats').textContent, hp: document.querySelector('#health-text').textContent,
      locked: [...document.querySelectorAll('.sk-skill')].map(b => [b.dataset.skill, b.classList.contains('locked'), getComputedStyle(b.querySelector('.sk-lock')).display]), border: getComputedStyle(document.querySelector('#flash .sk-face')).borderTopColor, round: getComputedStyle(document.querySelector('#flash .sk-face')).borderTopLeftRadius }));
    assert.equal(hud.time, '00:02'); assert.equal(hud.wave, '8秒'); assert.equal(hud.objective, '当前目标小兵 8 秒后出发，先去上路一塔等着');
    assert.equal(hud.gold, '50', '300 starting gold minus 250 for auto-bought boots');
    assert.match(hud.stats, /程咬金.*物攻 172.*护甲 104.*魔抗 55.*移速 6\.8/);
    assert.equal(hud.hp, '3450/3450');
    assert.deepEqual(hud.locked.sort(), [['0', false, 'none'], ['1', true, 'block'], ['2', true, 'block']], 'E and R show the padlock at level 1');
    assert.equal(hud.border, 'rgba(226, 182, 78, 0.82)'); assert.equal(hud.round, '50%');

    // ---- minimap pixels: navy frame ground, green jungle, blue river, sand lanes, team markers ----
    const mm = await page.evaluate(() => { const c = document.querySelector('#minimap'), g = c.getContext('2d'), S = c.width, at = (x, y) => [...g.getImageData(Math.round((x + 57.5) / 115 * S), Math.round((y + 57.5) / 115 * S), 1, 1).data.slice(0, 3)];
      const d = g.getImageData(0, 0, S, S).data; let red = 0, blue = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 200 && d[i + 1] < 110 && d[i + 2] < 100) red++; if (d[i] < 100 && d[i + 1] > 120 && d[i + 2] > 220) blue++; }
      return { size: S, river: at(-12, -12), lane: at(-52, 0), jungle: at(-30, 36), corner: at(-57.4, -57.4), wall: at(-44, 0), red, blue }; });
    const isBlue = c => c[2] > 150 && c[2] > c[0] * 1.5, isSand = c => c[0] > 170 && c[1] > 150 && c[2] > 90 && c[2] < c[0], isGreen = c => c[1] > c[0] * 1.5 && c[1] > c[2] * 1.3;
    assert.ok(isBlue(mm.river), `river is blue ${mm.river}`); assert.ok(isSand(mm.lane), `lane is sand-coloured ${mm.lane}`); assert.ok(isGreen(mm.jungle), `jungle is green ${mm.jungle}`);
    assert.ok(mm.corner[0] < 40 && mm.corner[1] < 40 && mm.corner[2] < 60, `frame ground is near-black navy ${mm.corner}`);
    assert.ok(Math.abs(mm.wall[0] - mm.wall[1]) < 25 && mm.wall[0] > 50, `walls are grey ${mm.wall}`);
    assert.ok(mm.red > 150 && mm.blue > 150, `red and blue structure/hero markers drawn (${mm.red}, ${mm.blue})`);

    // ---- river scene with a cast: water, lily pads, tall grass and the purple magic circle --------
    await startFrozen(page, { heroId: 'mage', seed: 1122, seconds: 1, clock: 2 });
    // The loading lineup closes on a wall-clock timer, independently of frozen simulation time.
    // Capture the playable river scene only after that transient overlay has closed.
    await page.waitForFunction(() => document.querySelector('#match-loading').hidden, null, { timeout: 30000 });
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
    // A frozen match still runs wall-clock HUD timers. Drain them after the cast
    // so any feedback emitted by the cast is included, without advancing the sim or VFX.
    // #objective is persistent (settings/world state); only its coach-yield opacity is transient.
    // Wait for it to be visible again, rather than hiding it or waiting for it to expire.
    await page.waitForFunction(() => {
      const banner = document.querySelector('#announce-banner-wrap');
      const objective = document.querySelector('#objective');
      return document.querySelector('#match-loading').hidden &&
        !!banner && banner.hidden &&
        !document.querySelector('#announcement').classList.contains('show') &&
        document.querySelector('#toast').children.length === 0 &&
        document.querySelector('#killfeed').children.length === 0 &&
        document.querySelector('#kill-banner').hidden &&
        document.querySelector('#fps').hidden &&
        !objective.hidden && !objective.inert && getComputedStyle(objective).opacity === '1';
    }, null, { timeout: 30000 });
    const river = await analyse(page, await baseline('river'));
    t.diagnostic(`river: water ${river.water}, green ${river.green}`);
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

    // ---- death screen -----------------------------------------------------------------------------
    await startFrozen(page, { heroId: 'fighter', seed: 1122, seconds: 40, clock: 2 });
    await page.evaluate(() => { const s = window.__starfall, w = s.world, p = w.player, k = w.entities.find(e => e.type === 'hero' && e.team === 'red' && e.heroId === 'mage'); p.x = 0; p.y = 0; k.x = 3; k.y = 0; w._buildGrid(); w._damage(k, p, 99999, 'true', 'skill'); s.advance(.4, 2); });
    const dead = await page.evaluate(() => ({ shown: !document.querySelector('#respawn').hidden, text: document.querySelector('#respawn').textContent, banner: document.querySelector('#kill-banner').textContent, bannerShown: !document.querySelector('#kill-banner').hidden, faces: document.querySelectorAll('#kill-banner img').length,
      filter: getComputedStyle(document.querySelector('#battlefield')).filter, cluster: document.querySelector('#skill-controls').classList.contains('dead'), bg: getComputedStyle(document.querySelector('#kill-banner')).backgroundImage }));
    assert.equal(dead.shown, true); assert.match(dead.text, /你已阵亡\d+秒后复活击杀者 敌方 王昭君 法师 Lv\.\d+阵亡期间金币照涨，(?:自动出装照买|可以打开商店买装备)。/);
    assert.equal(dead.bannerShown, true); assert.match(dead.banner, /敌方王昭君 击杀了你/); assert.equal(dead.faces, 2, 'both portraits in the banner'); assert.match(dead.bg, /rgba?\(216, 53, 44/, 'red banner');
    assert.match(dead.filter, /grayscale/); assert.equal(dead.cluster, true, 'skill buttons greyed out');
    // The baseline shows the sticky death banner after the wall-clock announcements expire.
    await page.locator('#announce-banner-wrap').waitFor({ state: 'hidden' });
    await page.locator('#killfeed .feed-row').first().waitFor({ state: 'hidden' });
    // central battlefield area only (the minimap and HUD keep their colours)
    const deadShot = await analyse(page, await baseline('dead'), { x: 300, y: 130, w: 360, h: 280 });
    // 河道波光在 grayscale(.92) 下稳态约 0.039 蓝色像素；water 阈值放宽到 0.05，“已灰化”仍由 grey > .2 和 green < .01 保证。
    assert.ok(deadShot.grey > .2 && deadShot.green < .01 && deadShot.water < .05, `battlefield colour is washed out while dead (${JSON.stringify(deadShot)})`);
    assert.deepEqual(errors, [], 'no page errors in WebGL2 mode');
    await context.close();

    // ---- Canvas2D fallback keeps working when WebGL2 is not used ---------------------------------
    const f = await openGame(browser, server.url, { ...VIEW, query: '?renderer=2d' });
    await startFrozen(f.page, { heroId: 'fighter', seed: 1122, seconds: 2 });
    // The fullscreen loading panel closes on a wall-clock timer independently of frozen sim time;
    // wait for it to close and composite before sampling the rendered 2D battlefield.
    await f.page.waitForFunction(() => document.querySelector('#match-loading').hidden, null, { timeout: 30000 });
    await f.page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const fallback = await f.page.evaluate(() => ({ kind: document.querySelector('#battle').dataset.renderer, is3D: !!window.__starfall.renderer.is3D, overlayHidden: document.querySelector('#battle-overlay').hidden, alive: window.__starfall.world.player.alive }));
    assert.deepEqual(fallback, { kind: 'canvas2d', is3D: false, overlayHidden: true, alive: true });
    const flat = await analyse(f.page, await f.page.screenshot()); assert.ok(flat.green > .15, `2D battlefield renders (${flat.green})`);
    assert.deepEqual(f.errors, [], 'no page errors in Canvas2D mode');
    await f.context.close();
  } finally { await browser.close(); await server.close(); }
});

test('selection layout: 960x540, portrait and short-landscape cards and difficulty buttons stay single-line without clipping', async t => {
  const { browser, skip } = await launch(); if (skip) { t.skip(skip); return; }
  const server = await serveDist();
  try {
    for (const view of [
      { width: 960, height: 540, touch: false, portrait: false, expectRoleVisible: true },
      { width: 390, height: 844, touch: true, portrait: true, expectRoleVisible: false },
      { width: 844, height: 390, touch: true, portrait: false, expectRoleVisible: false }
    ]) {
      const { context, page, errors } = await openGame(browser, server.url, { ...view, query: '?renderer=2d' });
      await page.evaluate(() => { window.__starfall.freeze(true); window.__starfall.select(); });
      await page.waitForSelector('#roster .hero-card');
      const m = await page.evaluate(() => ({
        cards: [...document.querySelectorAll('#roster .hero-card')].map(c => {
          const role = c.querySelector('.card-role');
          return {
            sh: c.scrollHeight, ch: c.clientHeight,
            sw: c.scrollWidth, cw: c.clientWidth,
            roleDisplay: getComputedStyle(role).display,
            roleRects: role.getClientRects().length,
            nameH: Math.round(c.querySelector('strong').getBoundingClientRect().height)
          };
        }),
        healTitle: document.querySelector('#hero-detail .detail-skill.mini:last-child')?.getAttribute('title'),
        statCells: [...document.querySelectorAll('#hero-detail .stat-grid span')].map(s => ({ text: s.textContent, sw: s.scrollWidth, cw: s.clientWidth })),
        diffRow: document.querySelector('.difficulty-row').getBoundingClientRect().toJSON(),
        enter: document.querySelector('#enter-match').getBoundingClientRect().toJSON(),
        diffs: [...document.querySelectorAll('.difficulty-seg button')].map(b => {
          const r = b.getBoundingClientRect();
          return { text: b.textContent, w: Math.round(r.width), h: Math.round(r.height), sw: b.scrollWidth, cw: b.clientWidth };
        })
      }));
      assert.equal(m.cards.length, 5);
      assert.equal(m.healTitle, '疗伤', 'hero detail mini heal icon uses 疗伤');
      assert.equal(m.statCells.length, 8, `hero detail stat-grid renders all 8 base stats (${view.width}x${view.height})`);
      assert.ok(m.statCells.some(s => s.text.startsWith('移速')) && m.statCells.some(s => s.text.startsWith('射程')), 'stat-grid includes 移速 and 射程');
      assert.ok(m.statCells.every(s => !s.text.startsWith('法强') && s.sw <= s.cw + 1), `stat-grid omits 法强 and avoids horizontal clipping (${view.width}x${view.height})`);
      for (const c of m.cards) {
        if (view.expectRoleVisible) {
          assert.notEqual(c.roleDisplay, 'none', `960x540 card keeps role badge visible (${view.width}x${view.height})`);
          assert.equal(c.roleRects, 1, `role badge stays single-line without wrapping (${view.width}x${view.height})`);
        } else {
          assert.equal(c.roleDisplay, 'none', `compact card hides inline role badge (${view.width}x${view.height})`);
        }
        assert.ok(c.sh <= c.ch + 1, `hero card does not clip vertically (${c.sh} <= ${c.ch} at ${view.width}x${view.height})`);
        assert.ok(c.sw <= c.cw + 1, `hero card does not clip horizontally (${c.sw} <= ${c.cw} at ${view.width}x${view.height})`);
        assert.ok(c.nameH <= 26, `hero name stays single-line (${c.nameH}px at ${view.width}x${view.height})`);
      }
      if (view.portrait) {
        assert.ok(m.diffRow.width > 300 && m.enter.width > 300, 'portrait difficulty row and start button span full width');
        assert.ok(m.enter.top >= m.diffRow.bottom - 1, 'start button stacks below difficulty row');
      }
      for (const b of m.diffs) {
        assert.ok(b.w > b.h && b.h >= 44 && b.h <= 48 && b.sw <= b.cw + 1, `difficulty button ${b.text} stays horizontal single-line with >=44px hit target (${b.w}x${b.h} at ${view.width}x${view.height})`);
      }
      if (view.width === 960 && view.height === 540) {
        await page.click('[data-detail-skill="2"]');
        assert.match(await page.evaluate(() => document.querySelector('#hero-detail .skill-meta').textContent), /半径 4\.2 米/, 'self-cast fighter R labels range as 半径');
        await page.click('.hero-card[data-hero="tank"]');
        await page.click('[data-detail-skill="1"]');
        assert.match(await page.evaluate(() => document.querySelector('#hero-detail .skill-meta').textContent), /半径 4\.5 米/, 'self-cast tank E labels range as 半径');
        await page.click('[data-detail-skill="0"]');
        assert.match(await page.evaluate(() => document.querySelector('#hero-detail .skill-meta').textContent), /距离 7\.5 米/, 'directional tank Q keeps 距离');
      }
      assert.deepEqual(errors, [], `no page errors at ${view.width}x${view.height}`);
      await context.close();
    }
  } finally { await browser.close(); await server.close(); }
});

test('title layout: caption, bottom actions and footer stay separated without overlap or clipping across viewports', async t => {
  const { browser, skip } = await launch(); if (skip) { t.skip(skip); return; }
  const server = await serveDist();
  try {
    for (const view of [
      { width: 960, height: 540, touch: false, expectCaption: true },
      { width: 1280, height: 720, touch: false, expectCaption: true },
      { width: 800, height: 600, touch: false, expectCaption: true },
      { width: 1024, height: 600, touch: false, expectCaption: true },
      { width: 390, height: 844, touch: true, expectCaption: true },
      { width: 844, height: 390, touch: true, expectCaption: false }
    ]) {
      const { context, page, errors } = await openGame(browser, server.url, { width: view.width, height: view.height, touch: view.touch, query: '?renderer=2d' });
      await page.evaluate(() => window.__starfall.freeze(true));
      const m = await page.evaluate(() => {
        const rect = sel => {
          const el = document.querySelector(sel);
          const b = el.getBoundingClientRect();
          return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, w: b.width, h: b.height, display: getComputedStyle(el).display };
        };
        return { logo: rect('.home-logo'), actions: rect('.home-actions'), caption: rect('.home-caption'), footer: rect('.home-footer'), vw: innerWidth, vh: innerHeight };
      });
      assert.ok(m.logo.top >= 8, `logo does not clip top at ${view.width}x${view.height} (${m.logo.top})`);
      assert.ok(m.footer.bottom <= m.vh + 1, `footer does not clip bottom at ${view.width}x${view.height} (${m.footer.bottom} <= ${m.vh})`);
      if (view.expectCaption) {
        assert.notEqual(m.caption.display, 'none', `caption visible at ${view.width}x${view.height}`);
        assert.ok(m.caption.top >= m.actions.bottom + 8, `caption below actions without overlap at ${view.width}x${view.height} (${m.caption.top} >= ${m.actions.bottom} + 8)`);
        assert.ok(m.footer.top >= m.caption.bottom + 8, `footer below caption without overlap at ${view.width}x${view.height} (${m.footer.top} >= ${m.caption.bottom} + 8)`);
      } else {
        assert.equal(m.caption.display, 'none', `caption hidden on ultra-short landscape ${view.width}x${view.height}`);
        assert.ok(m.footer.top >= m.actions.bottom + 8, `footer below actions at ${view.width}x${view.height}`);
      }
      assert.deepEqual(errors, [], `no page errors at ${view.width}x${view.height}`);
      await context.close();
    }
  } finally { await browser.close(); await server.close(); }
});

test('kill banner and killfeed layout: no overlap with each other, top-right bar or flash button across viewports', async t => {
  const { browser, skip } = await launch(); if (skip) { t.skip(skip); return; }
  const server = await serveDist();
  const disjoint = (a, b) => a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
  try {
    for (const view of [
      { width: 844, height: 390, touch: true },
      { width: 667, height: 375, touch: true },
      { width: 740, height: 360, touch: true },
      { width: 800, height: 600, touch: false },
      { width: 960, height: 540, touch: false },
      { width: 1280, height: 720, touch: false }
    ]) {
      const { context, page, errors } = await openGame(browser, server.url, { ...view, query: '?renderer=2d' });
      await startFrozen(page, { heroId: 'fighter', seed: 1122, seconds: 12, clock: 1.5 });
      const m = await page.evaluate(() => {
        const s = window.__starfall, w = s.world, p = w.player;
        const enemies = w.entities.filter(e => e.type === 'hero' && e.team !== p.team);
        const allies = w.entities.filter(e => e.type === 'hero' && e.team === p.team && e.id !== p.id);
        const allyMage = allies.find(e => e.heroId === 'mage') || allies[0];
        const enemyFighter = enemies.find(e => e.heroId === 'fighter') || enemies[0];
        const enemyMage = enemies.find(e => e.heroId === 'mage') || enemies[1];
        w._kill(enemyFighter, allyMage);
        w._kill(enemies[2], allies[1]);
        w._kill(enemies[3], allies[2]);
        w._kill(enemyMage, p);
        s.hud();
        for (const a of document.getAnimations()) { try { a.finish(); } catch {} }
        const rect = el => { const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height }; };
        const bannerEl = document.querySelector('#kill-banner');
        const feedEl = document.querySelector('#killfeed');
        const banner = rect(bannerEl);
        const feed = rect(feedEl);
        const rows = [...document.querySelectorAll('#killfeed .feed-row')].map(el => ({ text: el.textContent, ...rect(el) }));
        const kbFirst = document.querySelector('#kb-first'), kbText = document.querySelector('#kb-text');
        const savedFirst = kbFirst.hidden, savedText = kbText.textContent;
        kbFirst.hidden = false;
        kbText.textContent = '我方王昭君 击杀了 敌方程咬金';
        const bannerLongest = rect(bannerEl);
        kbFirst.hidden = savedFirst;
        kbText.textContent = savedText;
        return {
          vw: innerWidth, vh: innerHeight,
          bannerHidden: bannerEl.hidden,
          banner, bannerLongest, feed, rows,
          topRight: rect(document.querySelector('.hud-top-right')),
          objective: rect(document.querySelector('#objective')),
          minimap: rect(document.querySelector('#mini-wrap')),
          flash: rect(document.querySelector('#flash'))
        };
      });
      const tag = `${view.width}x${view.height}`;
      assert.equal(m.bannerHidden, false, `kill banner visible at ${tag}`);
      assert.ok(m.banner.w > 0 && m.banner.h > 0 && m.banner.left >= 0 && m.banner.right <= m.vw, `kill banner inside viewport at ${tag}`);
      assert.equal(m.rows.length, 4, `four killfeed rows rendered at ${tag}`);
      assert.ok(m.feed.left >= 0 && m.feed.right <= m.vw && m.feed.top >= 0 && m.feed.bottom <= m.vh, `killfeed inside viewport at ${tag}`);
      assert.ok(disjoint(m.banner, m.feed), `kill banner and killfeed do not overlap at ${tag}: banner=${JSON.stringify(m.banner)} feed=${JSON.stringify(m.feed)}`);
      assert.ok(disjoint(m.bannerLongest, m.feed), `longest first-blood banner and killfeed do not overlap at ${tag}: banner=${JSON.stringify(m.bannerLongest)} feed=${JSON.stringify(m.feed)}`);
      for (const [i, row] of m.rows.entries()) {
        assert.ok(disjoint(m.banner, row), `kill banner does not overlap killfeed row ${i} at ${tag}`);
        assert.ok(disjoint(m.bannerLongest, row), `longest banner does not overlap killfeed row ${i} at ${tag}`);
      }
      assert.ok(disjoint(m.feed, m.topRight), `killfeed clears top-right chrome at ${tag}`);
      assert.ok(disjoint(m.feed, m.flash), `killfeed clears flash skill button at ${tag}: feed=${JSON.stringify(m.feed)} flash=${JSON.stringify(m.flash)}`);
      assert.ok(disjoint(m.banner, m.objective), `kill banner clears objective pill at ${tag}`);
      assert.ok(disjoint(m.banner, m.minimap), `kill banner clears minimap at ${tag}`);
      assert.deepEqual(errors, [], `no page errors at ${tag}`);
      await context.close();
    }
  } finally { await browser.close(); await server.close(); }
});

test('killfeed portraits, assists, sword icon, tower plain row and announce wiring across viewports', async t => {
  const { browser, skip } = await launch(); if (skip) { t.skip(skip); return; }
  const server = await serveDist();
  const disjoint = (a, b) => a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
  try {
    for (const view of [
      { width: 844, height: 390, touch: true },
      { width: 960, height: 540, touch: false },
      { width: 1280, height: 720, touch: false }
    ]) {
      const { context, page, errors } = await openGame(browser, server.url, { ...view, query: '?renderer=2d' });
      await startFrozen(page, { heroId: 'assassin', seed: 1122, seconds: 12, clock: 1.5 });
      // The frozen simulation does not advance the opening banner's real-time dwell/exit timers.
      await page.locator('#announce-banner-wrap').waitFor({ state: 'hidden', timeout: 15000 });
      const res = await page.evaluate(() => {
        const s = window.__starfall, w = s.world, p = w.player;
        const allies = w.entities.filter(e => e.type === 'hero' && e.team === p.team && e.id !== p.id);
        const enemies = w.entities.filter(e => e.type === 'hero' && e.team !== p.team);
        const victim = enemies.find(e => e.heroId === 'marksman') || enemies[0];
        const assistIds = [allies[0].id, allies[1].id];
        // Synthetic tower row (no killer/victim -> plain text, no portraits)
        w._event('tower', '蓝方摧毁红方中路一塔', 'blue');
        // Synthetic kill row with killerId, victimId and assists
        w._event('kill', `首杀 · ${p.name} 击败 ${victim.name}`, p.team, {
          killerId: p.id,
          victimId: victim.id,
          assists: assistIds,
          firstBlood: true
        });
        // Synthetic streak announce event
        w._event('announce', '荆轲 三杀', 'blue', { key: 'triple_kill' });
        s.hud();
        for (const a of document.getAnimations()) { try { a.finish(); } catch {} }
        const rect = el => { const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height }; };
        const rows = [...document.querySelectorAll('#killfeed .feed-row')];
        const killRow = rows[1], towerRow = rows[0];
        const killerImg = killRow.querySelector('.feed-face.killer img');
        const victimImg = killRow.querySelector('.feed-face.victim img');
        const assistImgs = [...killRow.querySelectorAll('.feed-assists .feed-face.assist img')];
        const assistBoxes = [...killRow.querySelectorAll('.feed-assists .feed-face.assist')].map(rect);
        const swordSvg = killRow.querySelector('.feed-ico svg');
        const announceEl = document.querySelector('#announcement');
        const abWrap = document.querySelector('#announce-banner-wrap');
        const abEl = document.querySelector('#announce-banner');
        return {
          rowCount: rows.length,
          killText: killRow.textContent,
          killHasFaces: killRow.classList.contains('has-faces'),
          killIsMe: killRow.classList.contains('is-me'),
          killerAlt: killerImg?.getAttribute('alt'),
          killerBox: killerImg ? rect(killerImg.parentElement) : null,
          victimAlt: victimImg?.getAttribute('alt'),
          victimBox: victimImg ? rect(victimImg.parentElement) : null,
          assistCount: assistImgs.length,
          assistAlts: assistImgs.map(img => img.getAttribute('alt')),
          assistBoxes,
          hasSword: !!swordSvg,
          swordBox: swordSvg ? rect(swordSvg) : null,
          towerText: towerRow.textContent,
          towerFaceCount: towerRow.querySelectorAll('.feed-face, img, svg').length,
          bannerHidden: document.querySelector('#kill-banner').hidden,
          banner: rect(document.querySelector('#kill-banner')),
          feed: rect(document.querySelector('#killfeed')),
          topRight: rect(document.querySelector('.hud-top-right')),
          flash: rect(document.querySelector('#flash')),
          announceText: announceEl.textContent,
          announceShown: announceEl.classList.contains('show'),
          abWrapHidden: abWrap ? abWrap.hidden : true,
          abKey: abEl?.dataset.key || null,
          abTone: abEl?.dataset.tone || null,
          abTitle: document.querySelector('#ab-title')?.textContent || '',
          abBox: abEl ? rect(abEl) : null,
          vw: innerWidth, vh: innerHeight
        };
      });
      const tag = `${view.width}x${view.height}`;
      assert.equal(res.rowCount, 2, `kill and tower rows both rendered at ${tag}`);
      assert.equal(res.killText, '首杀 · 荆轲 击败 李广', `kill text preserved verbatim at ${tag}`);
      assert.equal(res.killHasFaces, true, `kill row flagged with faces at ${tag}`);
      assert.equal(res.killIsMe, true, `player kill row flagged is-me at ${tag}`);
      assert.equal(res.killerAlt, '荆轲', `killer portrait renders 荆轲 at ${tag}`);
      assert.equal(res.victimAlt, '李广', `victim portrait renders 李广 at ${tag}`);
      assert.ok(res.killerBox.w >= 14 && res.killerBox.h >= 14, `killer portrait visible at ${tag}`);
      assert.ok(res.victimBox.w >= 14 && res.victimBox.h >= 14, `victim portrait visible at ${tag}`);
      assert.equal(res.assistCount, 2, `two assist portraits rendered at ${tag}`);
      assert.ok(res.assistBoxes[1].left < res.assistBoxes[0].right, `assist portraits overlap with negative margin at ${tag}`);
      assert.equal(res.hasSword, true, `sword SVG icon rendered at ${tag}`);
      assert.ok(res.swordBox.w >= 10 && res.swordBox.h >= 10, `sword icon visible at ${tag}`);
      assert.equal(res.towerText, '我方摧毁红方中路一塔', `tower row uses player perspective at ${tag}`);
      assert.equal(res.towerFaceCount, 2, `tower row counts one SVG in .feed-ico and one in .feed-tower.is-dead at ${tag}`);
      assert.equal(res.bannerHidden, false, `first-blood kill banner visible at ${tag}`);
      assert.ok(res.feed.left >= 0 && res.feed.right <= res.vw && res.feed.top >= 0 && res.feed.bottom <= res.vh, `killfeed inside viewport at ${tag}`);
      assert.ok(disjoint(res.banner, res.feed), `kill banner and face-rich killfeed do not overlap at ${tag}: banner=${JSON.stringify(res.banner)} feed=${JSON.stringify(res.feed)}`);
      assert.ok(disjoint(res.feed, res.topRight), `killfeed clears top-right bar at ${tag}`);
      assert.ok(disjoint(res.feed, res.flash), `killfeed clears flash button at ${tag}`);
      assert.equal(res.announceText, '', `tower event no longer writes small-text #announcement at ${tag}`);
      assert.equal(res.announceShown, false, `#announcement stays hidden when tower event arrives at ${tag}`);
      assert.equal(res.abWrapHidden, false, `mapped triple_kill announce renders into #announce-banner at ${tag}`);
      assert.equal(res.abKey, 'triple_kill', `announce banner records key triple_kill at ${tag}`);
      assert.equal(res.abTone, 'ally', `blue triple_kill uses ally tone at ${tag}`);
      assert.equal(res.abTitle, '三杀', `triple_kill banner renders title 三杀 at ${tag}`);
      assert.ok(disjoint(res.abBox, res.banner), `announce banner clears kill banner at ${tag}`);
      assert.deepEqual(errors, [], `no page errors at ${tag}`);
      await context.close();
    }
  } finally { await browser.close(); await server.close(); }
});

test('announce banner: 18 mapped keys title/sub/tone, start/tower dedup, unmapped fallback, durations, priority interrupt, endgame modal timing, audio spy and 4-viewport layout', async t => {
  const { browser, skip } = await launch(); if (skip) { t.skip(skip); return; }
  const server = await serveDist();
  const disjoint = (a, b) => a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
  const waitForOpeningBanner = page => page.locator('#announce-banner-wrap').waitFor({ state: 'hidden', timeout: 15000 });
  async function exposeAnnouncementClock(page) {
    // Drive the real browser DOM, CSS, and app timers; pause only the browser
    // clock so the pre/min/exit boundaries are deterministic on slow machines.
    await page.exposeFunction('pauseAnnouncementClock', now => page.clock.pauseAt(now + 1000));
    await page.exposeFunction('advanceAnnouncementClock', (ms, jump = false) => jump
      ? page.clock.fastForward(ms) : page.clock.runFor(ms));
    await page.exposeFunction('resumeAnnouncementClock', () => page.clock.resume());
  }
  try {
    // ---- Functional verification: all 11 keys, ace team copy, neutral tone, unmapped fallback, durations, priority, audio ----
    const { context, page, errors } = await openGame(browser, server.url, { width: 960, height: 540, query: '?renderer=2d', installClock: true });
    await startFrozen(page, { heroId: 'fighter', seed: 1122, seconds: 12, clock: 1.5 });
    await page.exposeFunction('waitForOpeningBanner', () => waitForOpeningBanner(page));
    await exposeAnnouncementClock(page);
    const func = await page.evaluate(async () => {
      const s = window.__starfall, w = s.world, p = w.player;
      const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red' && e.heroId === 'mage');
      const ally = w.entities.find(e => e.type === 'hero' && e.team === 'blue' && e.id !== p.id);
      const played = [];
      const origPlay = s.audio.play.bind(s.audio);
      s.audio.play = (name, team = 'blue') => { played.push({ name, team }); return origPlay(name, team); };

      const readBanner = () => {
        const wrap = document.querySelector('#announce-banner-wrap');
        const el = document.querySelector('#announce-banner');
        const ann = document.querySelector('#announcement');
        return {
          wrapHidden: wrap ? wrap.hidden : true,
          count: wrap ? wrap.querySelectorAll('.announce-banner').length : 0,
          key: el?.dataset.key || null,
          tone: el?.dataset.tone || null,
          tier: el ? Number(el.dataset.tier) : null,
          duration: el ? Number(el.dataset.duration) : null,
          priority: el ? Number(el.dataset.priority) : null,
          raysCount: el ? el.querySelectorAll('.ab-rays').length : 0,
          sparksCount: el ? el.querySelectorAll('.ab-spark').length : 0,
          classes: el ? [...el.classList] : [],
          exiting: !!el?.classList.contains('is-out'),
          exitDuration: el?.classList.contains('is-out') ? getComputedStyle(el).animationDuration : null,
          title: document.querySelector('#ab-title')?.textContent || '',
          sub: document.querySelector('#ab-sub')?.textContent || '',
          annText: ann.textContent,
          annShown: ann.classList.contains('show')
        };
      };

      const resetMatch = async () => {
        await s.start({ heroId: 'fighter', seed: 1122 });
        s.freeze(true);
        s.advance(1, 1.5);
        await window.waitForOpeningBanner();
        played.length = 0;
      };

      const fireOne = async (text, team, extra) => {
        await resetMatch();
        const cw = s.world;
        cw._event('announce', text, team, extra);
        s.hud();
        return { banner: readBanner(), sounds: [...played] };
      };

      const cases = {};
      cases.first_blood = await fireOne('程咬金 · 首杀', 'blue', { key: 'first_blood', killerId: p.id, victimId: enemy.id });
      cases.double_kill = await fireOne('程咬金 · 双杀', 'blue', { key: 'double_kill' });
      cases.triple_kill = await fireOne('程咬金 · 三杀', 'blue', { key: 'triple_kill' });
      cases.quadra_kill = await fireOne('程咬金 · 四杀', 'blue', { key: 'quadra_kill' });
      cases.penta_kill = await fireOne('程咬金 · 五杀·星陨降临', 'blue', { key: 'penta_kill' });
      cases.killing_spree = await fireOne('程咬金 · 星芒乍现', 'blue', { key: 'killing_spree' });
      cases.unstoppable_foe = await fireOne('王昭君 · 星火燎原', 'red', { key: 'unstoppable' });
      cases.legendary = await fireOne('程咬金 · 星陨传说', 'blue', { key: 'legendary', streak: 7 });
      cases.legendary8 = await fireOne('程咬金 · 星陨传说', 'blue', { key: 'legendary', streak: 8 });
      cases.shutdown_foe = await fireOne('王昭君 终结了 程咬金 的连杀', 'red', { key: 'shutdown' });
      cases.ace_ally = await fireOne('团灭', 'blue', { key: 'ace' });
      cases.ace_foe = await fireOne('团灭', 'red', { key: 'ace' });
      cases.tower_ally = await fireOne('', 'blue', { key: 'tower_destroyed', lane: 'mid', tier: 1 });
      cases.tower_ally_hero = await fireOne('', 'blue', { key: 'tower_destroyed', lane: 'top', tier: 2, killerId: ally.id });
      cases.tower_foe = await fireOne('', 'red', { key: 'tower_destroyed', lane: 'bot', tier: 3 });
      cases.match_start = await fireOne('对战开始', 'neutral', { key: 'match_start' });
      cases.minions_spawn = await fireOne('小兵出发', 'neutral', { key: 'minions_spawn' });
      cases.super_minions_ally = await fireOne('我方超级兵出击', 'blue', { key: 'super_minions', lane: 'mid' });
      cases.super_minions_foe = await fireOne('敌方超级兵出击', 'red', { key: 'super_minions', lane: 'top' });
      cases.epic_spawn_drake = await fireOne('河道巨龙已刷新', 'neutral', { key: 'epic_spawn', monsterName: '河道巨龙', variant: 'abyss_drake' });
      cases.epic_spawn_colossus = await fireOne('星陨巨灵已刷新', 'neutral', { key: 'epic_spawn', monsterName: '星陨巨灵', variant: 'star_colossus' });
      cases.epic_spawn_fallback = await fireOne('', 'neutral', { key: 'epic_spawn' });
      cases.epic_slain_ally = await fireOne('我方击败河道巨龙', 'blue', { key: 'epic_slain', monsterName: '河道巨龙', variant: 'abyss_drake', killerId: p.id });
      cases.epic_slain_foe = await fireOne('敌方夺得星陨巨灵', 'red', { key: 'epic_slain', monsterName: '星陨巨灵', variant: 'star_colossus' });
      cases.epic_slain_fallback = await fireOne('', 'blue', { key: 'epic_slain' });
      cases.victory = await fireOne('敌方水晶已摧毁', 'blue', { key: 'victory' });
      cases.defeat = await fireOne('我方水晶被摧毁', 'red', { key: 'defeat' });
      cases.neutral_tone = await fireOne('中立首杀', 'neutral', { key: 'first_blood' });
      cases.unmapped_key = await fireOne('未映射小字提示', 'blue', { key: 'unmapped_custom' });
      cases.no_key = await fireOne('无键小字提示', 'blue', {});

      // Dedup check: start event alone and with match_start announce produces no small-text #announcement.
      await resetMatch();
      let cw = s.world;
      document.querySelector('#announcement').textContent = '';
      document.querySelector('#announcement').classList.remove('show');
      cw._event('start', '星陨战场 · 战斗开始', 'blue');
      cw._event('announce', '对战开始', 'neutral', { key: 'match_start' });
      s.hud();
      const startDedup = { banner: readBanner(), sounds: [...played] };

      // Dedup check: tower event + tower_destroyed announce in same frame -> banner is sole broadcast, tower sfx still plays.
      await resetMatch();
      cw = s.world;
      document.querySelector('#announcement').textContent = '';
      document.querySelector('#announcement').classList.remove('show');
      cw._event('tower', '我方摧毁中路1塔', 'blue', { lane: 'mid', tier: 1 });
      cw._event('announce', '敌方中路一塔告破', 'blue', { key: 'tower_destroyed', lane: 'mid', tier: 1, killerId: p.id });
      s.hud();
      const towerDedup = { banner: readBanner(), sounds: [...played] };

      // Cross-tick priority: check 1 ms before/at minStay, and 1 ms before/at exit completion.
      await resetMatch();
      await window.pauseAnnouncementClock(Date.now());
      const preemptionWindow = async minStay => {
        const queued = readBanner();
        await window.advanceAnnouncementClock(minStay - 1);
        const beforeMinimum = readBanner();
        await window.advanceAnnouncementClock(1);
        const startsExit = readBanner();
        await window.advanceAnnouncementClock(239);
        const beforeSwitch = readBanner();
        await window.advanceAnnouncementClock(1);
        return { queued, beforeMinimum, startsExit, beforeSwitch, switched: readBanner() };
      };
      cw = s.world;
      cw._event('announce', '程咬金 · 星芒乍现', 'blue', { key: 'killing_spree' });
      s.hud();
      const afterLow = readBanner();
      cw._event('announce', '团灭', 'blue', { key: 'ace' });
      s.hud();
      const acePreemption = await preemptionWindow(1250);
      cw._event('announce', '程咬金 · 双杀', 'blue', { key: 'double_kill' });
      s.hud();
      const afterLowerIgnored = readBanner();
      cw._event('announce', '敌方水晶已摧毁', 'blue', { key: 'victory' });
      s.hud();
      const terminalPreemption = await preemptionWindow(2100);
      const prioSounds = [...played];
      await window.resumeAnnouncementClock();

      // Same-batch visual priority: penta_kill wins; the muted audio spy still records both attempts.
      await resetMatch();
      cw = s.world;
      cw._event('announce', '程咬金 · 双杀', 'blue', { key: 'double_kill' });
      cw._event('announce', '程咬金 · 五杀·星陨降临', 'blue', { key: 'penta_kill' });
      s.hud();
      const sameBatch = readBanner();
      const sameBatchSounds = [...played];

      // Natural auto-dismiss is the full 2400 ms plus the same 240 ms exit.
      await resetMatch();
      await window.pauseAnnouncementClock(Date.now());
      cw = s.world;
      cw._event('announce', '程咬金 · 双杀', 'blue', { key: 'double_kill' });
      s.hud();
      const dismissalStart = readBanner();
      await window.advanceAnnouncementClock(2399);
      const beforeDismiss = readBanner();
      await window.advanceAnnouncementClock(1);
      const dismissing = readBanner();
      await window.advanceAnnouncementClock(239);
      const beforeDismissComplete = readBanner();
      await window.advanceAnnouncementClock(1);
      const afterDismiss = readBanner();
      await window.resumeAnnouncementClock();

      // Endgame timing check: victory/defeat banner renders unobstructed before result modal opens, with zero audio double-trigger.
      const waitUntil = async (fn, timeoutMs = 8000) => {
        const deadline = performance.now() + timeoutMs;
        while (!fn() && performance.now() < deadline) await new Promise(r => setTimeout(r, 50));
        return fn();
      };
      const runEndgameFlow = async (winner, key, openShopFirst = false) => {
        await resetMatch();
        await window.pauseAnnouncementClock(Date.now());
        cw = s.world;
        if (openShopFirst) document.querySelector('#shop-bag').click();
        played.length = 0;
        cw.winner = winner;
        cw._event('announce', key === 'victory' ? '敌方水晶已摧毁' : '我方水晶被摧毁', winner, { key });
        s.hud();
        // Let the real result gate see the winner and close any open shop.
        await window.advanceAnnouncementClock(17);
        const bannerEl = document.querySelector('#announce-banner');
        const box = bannerEl?.getBoundingClientRect();
        let hitEl = null;
        if (bannerEl && box) {
          const prevPE = bannerEl.style.pointerEvents;
          bannerEl.style.pointerEvents = 'auto';
          try { hitEl = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); }
          finally { bannerEl.style.pointerEvents = prevPE; }
        }
        const during = {
          banner: readBanner(),
          overlayHidden: document.querySelector('#overlay').hidden,
          hitInsideBanner: !!(hitEl && bannerEl && (hitEl === bannerEl || bannerEl.contains(hitEl))),
          sounds: [...played]
        };
        const snapshot = () => ({ banner: readBanner(), overlayHidden: document.querySelector('#overlay').hidden });
        await window.advanceAnnouncementClock(2999 - 17);
        const beforeNaturalExit = snapshot();
        await window.advanceAnnouncementClock(1);
        const startsExit = snapshot();
        await window.advanceAnnouncementClock(239);
        const beforeExitComplete = snapshot();
        await window.advanceAnnouncementClock(1);
        const exitComplete = snapshot();
        // The first battle frame after the real timer callback opens the result.
        await window.advanceAnnouncementClock(17);
        const after = {
          ...snapshot(),
          modalHasResult: !!document.querySelector('#modal.result-modal'),
          resultHeading: document.querySelector('#modal .result-hero h2')?.textContent || '',
          sounds: [...played]
        };
        await window.resumeAnnouncementClock();
        return { during, beforeNaturalExit, startsExit, beforeExitComplete, exitComplete, after };
      };
      const endgameVictory = await runEndgameFlow('blue', 'victory', true);
      const endgameDefeat = await runEndgameFlow('red', 'defeat', false);

      // Compatibility check: world.winner without endgame announce still opens result modal promptly.
      await resetMatch();
      cw = s.world;
      played.length = 0;
      cw.winner = 'blue';
      await waitUntil(() => !document.querySelector('#overlay').hidden, 6000);
      const winnerNoAnnounce = {
        overlayHidden: document.querySelector('#overlay').hidden,
        modalHasResult: !!document.querySelector('#modal.result-modal'),
        sounds: [...played]
      };

      return { cases, startDedup, towerDedup, afterLow, acePreemption, afterLowerIgnored, terminalPreemption, prioSounds,
        sameBatch, sameBatchSounds, dismissalStart, beforeDismiss, dismissing, beforeDismissComplete, afterDismiss,
        endgameVictory, endgameDefeat, winnerNoAnnounce };
    });

    // Assert every mapped key's data-key, title, sub, tone, tier, priority, duration, and audio play name
    const expectCase = (c, { key, title, tone, tier, priority, duration, sound, soundTeam = 'blue', subMatch }) => {
      assert.equal(c.banner.wrapHidden, false, `${sound}: banner visible`);
      assert.equal(c.banner.count, 1, `${sound}: single banner node`);
      if (key) assert.equal(c.banner.key, key, `${sound}: data-key`);
      assert.equal(c.banner.title, title, `${sound}: title`);
      assert.equal(c.banner.tone, tone, `${sound}: tone`);
      assert.ok(c.banner.classes.includes(`is-${tone}`), `${sound}: has class is-${tone}`);
      if (tier !== undefined) {
        assert.equal(c.banner.tier, tier, `${sound}: tier`);
        assert.ok(c.banner.classes.includes(`is-t${tier}`), `${sound}: has class is-t${tier}`);
      }
      if (priority !== undefined) assert.equal(c.banner.priority, priority, `${sound}: priority`);
      assert.equal(c.banner.duration, duration, `${sound}: duration`);
      if (subMatch) assert.match(c.banner.sub, subMatch, `${sound}: sub`);
      assert.deepEqual(c.sounds.filter(x => x.name.startsWith('ann_')), [{ name: sound, team: soundTeam }], `${sound}: audio call`);
    };

    expectCase(func.cases.first_blood, { title: '首杀', tone: 'ally', duration: 3000, sound: 'ann_first_blood', subMatch: /击杀了/ });
    expectCase(func.cases.double_kill, { title: '双杀', tone: 'ally', duration: 2400, sound: 'ann_double_kill', subMatch: /程咬金/ });
    expectCase(func.cases.triple_kill, { title: '三杀', tone: 'ally', duration: 2400, sound: 'ann_triple_kill', subMatch: /程咬金/ });
    expectCase(func.cases.quadra_kill, { title: '四杀', tone: 'ally', duration: 3000, sound: 'ann_quadra_kill', subMatch: /程咬金/ });
    expectCase(func.cases.penta_kill, { title: '五杀·星陨降临', tone: 'ally', duration: 3000, sound: 'ann_penta_kill', subMatch: /程咬金/ });
    expectCase(func.cases.killing_spree, { title: '星芒乍现', tone: 'ally', duration: 2000, sound: 'ann_killing_spree', subMatch: /程咬金已连续击杀 3 人/ });
    expectCase(func.cases.unstoppable_foe, { title: '星火燎原', tone: 'foe', duration: 2400, sound: 'ann_unstoppable', soundTeam: 'red', subMatch: /王昭君已连续击杀 5 人/ });
    expectCase(func.cases.legendary, { title: '星陨传说', tone: 'ally', duration: 3000, sound: 'ann_legendary', subMatch: /已连续击杀 7 人/ });
    expectCase(func.cases.legendary8, { title: '星陨传说·8连杀', tone: 'ally', duration: 3000, sound: 'ann_legendary', subMatch: /已连续击杀 8 人/ });
    expectCase(func.cases.shutdown_foe, { title: '终结', tone: 'foe', duration: 2000, sound: 'ann_shutdown', soundTeam: 'red', subMatch: /终结了.*连杀/ });
    expectCase(func.cases.ace_ally, { title: '团灭', tone: 'ally', duration: 3000, sound: 'ann_ace', subMatch: /^敌方全员阵亡，趁现在推塔！$/ });
    expectCase(func.cases.ace_foe, { title: '团灭', tone: 'foe', duration: 3000, sound: 'ann_ace', soundTeam: 'red', subMatch: /^我方全员阵亡，守住水晶！$/ });
    expectCase(func.cases.tower_ally, { title: '敌方中路一塔告破', tone: 'ally', duration: 2000, sound: 'ann_tower_destroyed', subMatch: /^我方小兵拆掉了这座塔$/ });
    expectCase(func.cases.tower_ally_hero, { title: '敌方上路二塔告破', tone: 'ally', duration: 2000, sound: 'ann_tower_destroyed', subMatch: /拆掉了这座塔$/ });
    expectCase(func.cases.tower_foe, { key: 'tower_destroyed', title: '我方下路高地塔失守', tone: 'foe', duration: 2000, sound: 'ann_tower_destroyed', soundTeam: 'red', subMatch: /^被敌方拆掉了，注意防守$/ });
    expectCase(func.cases.match_start, { key: 'match_start', title: '对战开始', tone: 'neutral', duration: 1600, sound: 'ann_match_start', subMatch: /^摧毁敌方水晶就赢$/ });
    expectCase(func.cases.minions_spawn, { key: 'minions_spawn', title: '小兵出发', tone: 'neutral', duration: 1600, sound: 'ann_minions_spawn', subMatch: /^跟着小兵去打架更安全$/ });
    expectCase(func.cases.super_minions_ally, { key: 'super_minions', title: '我方超级兵出击', tone: 'ally', duration: 1600, sound: 'ann_super_minions', subMatch: /^敌方高地塔已破，这一路的兵更强了$/ });
    expectCase(func.cases.super_minions_foe, { key: 'super_minions', title: '敌方超级兵出击', tone: 'foe', duration: 1600, sound: 'ann_super_minions', soundTeam: 'red', subMatch: /^我方高地塔被破，注意回防$/ });
    expectCase(func.cases.epic_spawn_drake, { key: 'epic_spawn', title: '河道巨龙已刷新', tone: 'neutral', duration: 1600, sound: 'ann_epic_spawn', subMatch: /全队每人 \+90 金币、\+160 经验.*别一个人去/ });
    expectCase(func.cases.epic_spawn_colossus, { key: 'epic_spawn', title: '星陨巨灵已刷新', tone: 'neutral', duration: 1600, sound: 'ann_epic_spawn', subMatch: /80 秒内伤害 \+15%.*别一个人去/ });
    expectCase(func.cases.epic_spawn_fallback, { key: 'epic_spawn', title: '史诗野怪已刷新', tone: 'neutral', duration: 1600, sound: 'ann_epic_spawn', subMatch: /全队都有奖励.*别一个人去/ });
    expectCase(func.cases.epic_slain_ally, { key: 'epic_slain', title: '我方击败河道巨龙', tone: 'ally', duration: 2400, sound: 'ann_epic_slain', subMatch: /你拿下 ·全队 \+90 金币 \+160 经验/ });
    expectCase(func.cases.epic_slain_foe, { key: 'epic_slain', title: '敌方夺得星陨巨灵', tone: 'foe', duration: 2400, sound: 'ann_epic_slain', soundTeam: 'red', subMatch: /敌方全队 80 秒内更强，先避一避/ });
    expectCase(func.cases.epic_slain_fallback, { key: 'epic_slain', title: '我方击败史诗野怪', tone: 'ally', duration: 2400, sound: 'ann_epic_slain', subMatch: /^全队获得奖励$/ });
    expectCase(func.cases.victory, { key: 'victory', title: '敌方水晶已摧毁', tone: 'ally', tier: 4, priority: 100, duration: 3000, sound: 'ann_victory', soundTeam: 'blue', subMatch: /^我方获胜$/ });
    assert.equal(func.cases.victory.banner.raysCount, 1, 'victory tier4 renders rays');
    assert.equal(func.cases.victory.banner.sparksCount, 4, 'victory tier4 renders 4 sparks');
    expectCase(func.cases.defeat, { key: 'defeat', title: '我方水晶被摧毁', tone: 'foe', tier: 4, priority: 100, duration: 3000, sound: 'ann_defeat', soundTeam: 'red', subMatch: /^敌方获胜$/ });
    assert.equal(func.cases.defeat.banner.raysCount, 1, 'defeat tier4 renders rays');
    assert.equal(func.cases.defeat.banner.sparksCount, 4, 'defeat tier4 renders 4 sparks');
    expectCase(func.cases.neutral_tone, { key: 'first_blood', title: '首杀', tone: 'neutral', duration: 3000, sound: 'ann_first_blood', soundTeam: 'blue' });

    // Start / tower dedup checks: big banner is sole broadcast, #announcement small text stays hidden
    assert.equal(func.startDedup.banner.wrapHidden, false, 'match_start banner visible alongside start event');
    assert.equal(func.startDedup.banner.key, 'match_start');
    assert.equal(func.startDedup.banner.annShown, false, 'start event no longer shows small-text #announcement');
    assert.equal(func.startDedup.banner.annText, '', 'start event does not populate #announcement');
    assert.equal(func.towerDedup.banner.wrapHidden, false, 'tower_destroyed banner visible alongside tower event');
    assert.equal(func.towerDedup.banner.key, 'tower_destroyed');
    assert.equal(func.towerDedup.banner.annShown, false, 'tower event no longer shows small-text #announcement');
    assert.equal(func.towerDedup.banner.annText, '', 'tower event does not populate #announcement');
    assert.ok(func.towerDedup.sounds.some(x => x.name === 'tower'), 'tower event preserves tower collapse audio');
    assert.ok(func.towerDedup.sounds.some(x => x.name === 'ann_tower_destroyed'), 'tower_destroyed plays announce cue');

    // Unmapped & keyless announce events fall back to #announcement small text and never open #announce-banner
    assert.equal(func.cases.unmapped_key.banner.wrapHidden, true, 'unmapped key does not open big banner');
    assert.equal(func.cases.unmapped_key.banner.annText, '未映射小字提示');
    assert.equal(func.cases.unmapped_key.banner.annShown, true);
    assert.deepEqual(func.cases.unmapped_key.sounds.filter(x => x.name.startsWith('ann_')), []);
    assert.equal(func.cases.no_key.banner.wrapHidden, true, 'keyless announce does not open big banner');
    assert.equal(func.cases.no_key.banner.annText, '无键小字提示');
    assert.equal(func.cases.no_key.banner.annShown, true);

    // No early exit, no overlap, and no delayed swap after the exact exit boundary.
    const expectPreemption = ({ queued, beforeMinimum, startsExit, beforeSwitch, switched }, from, to) => {
      for (const snap of [queued, beforeMinimum, startsExit, beforeSwitch]) {
        assert.equal(snap.key, from, `${from} stays mounted until its exit completes`);
        assert.equal(snap.wrapHidden, false);
        assert.equal(snap.count, 1, 'no duplicate overlapping banners on interrupt');
      }
      assert.equal(queued.exiting, false);
      assert.equal(beforeMinimum.exiting, false, `${from} does not exit before minStay`);
      assert.equal(startsExit.exiting, true, `${from} starts exit at minStay`);
      assert.equal(startsExit.exitDuration, '0.24s');
      assert.equal(beforeSwitch.exiting, true);
      assert.equal(switched.key, to, `higher-priority ${to} begins after the exit of ${from}`);
      assert.equal(switched.count, 1);
      assert.equal(switched.exiting, false);
    };
    assert.equal(func.afterLow.key, 'killing_spree');
    expectPreemption(func.acePreemption, 'killing_spree', 'ace');
    assert.equal(func.afterLowerIgnored.key, 'ace', 'lower-priority double_kill does not interrupt active ace');
    assert.equal(func.afterLowerIgnored.exiting, false);
    expectPreemption(func.terminalPreemption, 'ace', 'victory');
    assert.equal(func.terminalPreemption.switched.priority, 100);
    assert.deepEqual(func.prioSounds.filter(x => x.name.startsWith('ann_')).map(x => x.name), ['ann_killing_spree', 'ann_ace', 'ann_double_kill', 'ann_victory'], 'muted rejected cues reserve no audio time (GAP-493)');
    assert.equal(func.sameBatch.key, 'penta_kill', 'same-batch higher priority penta_kill beats double_kill');
    assert.equal(func.sameBatch.count, 1);
    assert.deepEqual(func.sameBatchSounds.filter(x => x.name.startsWith('ann_')).map(x => x.name), ['ann_penta_kill', 'ann_double_kill'], 'muted rejected penta_kill lets the next candidate be attempted immediately (GAP-493)');

    // Auto-dismiss must be visible before and during the real CSS exit.
    for (const snap of [func.dismissalStart, func.beforeDismiss, func.dismissing, func.beforeDismissComplete]) {
      assert.equal(snap.key, 'double_kill');
      assert.equal(snap.wrapHidden, false);
    }
    assert.equal(func.beforeDismiss.exiting, false);
    assert.equal(func.dismissing.exiting, true);
    assert.equal(func.dismissing.exitDuration, '0.24s');
    assert.equal(func.beforeDismissComplete.exiting, true);
    assert.equal(func.afterDismiss.wrapHidden, true, 'double_kill banner auto-dismisses after duration + exit animation');

    // Endgame banner & result modal timing checks (victory with shop open first, defeat, and no-announce fallback)
    for (const { beforeNaturalExit, startsExit, beforeExitComplete, exitComplete } of [func.endgameVictory, func.endgameDefeat]) {
      for (const snap of [beforeNaturalExit, startsExit, beforeExitComplete]) {
        assert.equal(snap.banner.wrapHidden, false, 'terminal banner stays visible through its exit');
        assert.equal(snap.overlayHidden, true, 'result does not cover the terminal banner while it is exiting');
      }
      assert.equal(beforeNaturalExit.banner.exiting, false);
      assert.equal(startsExit.banner.exiting, true);
      assert.equal(startsExit.banner.exitDuration, '0.24s');
      assert.equal(beforeExitComplete.banner.exiting, true);
      assert.equal(exitComplete.banner.wrapHidden, true, 'terminal clears exactly after the 240ms exit');
    }
    assert.equal(func.endgameVictory.during.banner.wrapHidden, false, 'victory banner visible during endgame window');
    assert.equal(func.endgameVictory.during.banner.key, 'victory');
    assert.equal(func.endgameVictory.during.banner.tier, 4);
    assert.equal(func.endgameVictory.during.banner.priority, 100);
    assert.equal(func.endgameVictory.during.overlayHidden, true, 'result modal waits (and open shop closes) so victory banner is uncovered');
    assert.equal(func.endgameVictory.during.hitInsideBanner, true, 'victory banner is top hit-test target while showing');
    assert.deepEqual(func.endgameVictory.during.sounds.map(x => x.name), ['ann_victory'], 'only ann_victory plays during banner window');
    assert.equal(func.endgameVictory.after.banner.wrapHidden, true, 'victory banner clears before result modal shows');
    assert.equal(func.endgameVictory.after.overlayHidden, false, 'result modal opens after victory banner completes');
    assert.equal(func.endgameVictory.after.modalHasResult, true);
    assert.equal(func.endgameVictory.after.resultHeading, '胜利');
    assert.deepEqual(func.endgameVictory.after.sounds.map(x => x.name), ['ann_victory', 'victory'], 'settlement victory sound plays after ann_victory without overlap');

    assert.equal(func.endgameDefeat.during.banner.wrapHidden, false, 'defeat banner visible during endgame window');
    assert.equal(func.endgameDefeat.during.banner.key, 'defeat');
    assert.equal(func.endgameDefeat.during.banner.tone, 'foe');
    assert.equal(func.endgameDefeat.during.banner.tier, 4);
    assert.equal(func.endgameDefeat.during.banner.priority, 100);
    assert.equal(func.endgameDefeat.during.overlayHidden, true, 'result modal waits so defeat banner is uncovered');
    assert.equal(func.endgameDefeat.during.hitInsideBanner, true, 'defeat banner is top hit-test target while showing');
    assert.deepEqual(func.endgameDefeat.during.sounds, [{ name: 'ann_defeat', team: 'red' }], 'only ann_defeat plays during banner window');
    assert.equal(func.endgameDefeat.after.banner.wrapHidden, true, 'defeat banner clears before result modal shows');
    assert.equal(func.endgameDefeat.after.overlayHidden, false, 'result modal opens after defeat banner completes');
    assert.equal(func.endgameDefeat.after.modalHasResult, true);
    assert.equal(func.endgameDefeat.after.resultHeading, '失败');
    assert.deepEqual(func.endgameDefeat.after.sounds.map(x => x.name), ['ann_defeat', 'defeat'], 'settlement defeat sound plays after ann_defeat without overlap');

    assert.equal(func.winnerNoAnnounce.overlayHidden, false, 'world.winner without endgame announce opens result modal immediately');
    assert.equal(func.winnerNoAnnounce.modalHasResult, true);
    assert.deepEqual(func.winnerNoAnnounce.sounds.map(x => x.name), ['victory']);

    assert.deepEqual(errors, [], 'no page errors during announce banner functional tests');
    await context.close();

    // ---- 4-viewport layout clearance check: 960x540, 1280x720, 844x390, 800x600 ----
    // GAP-552: a terminal banner owns its match. Measure both outcomes in separate matches.
    for (const [view, terminalKey] of [
      { width: 960, height: 540, touch: false },
      { width: 1280, height: 720, touch: false },
      { width: 844, height: 390, touch: true },
      { width: 800, height: 600, touch: false }
    ].flatMap(view => ['victory', 'defeat'].map(key => [view, key]))) {
      const v = await openGame(browser, server.url, { ...view, query: '?renderer=2d', installClock: true });
      await startFrozen(v.page, { heroId: 'fighter', seed: 1122, seconds: 12, clock: 1.5 });
      await waitForOpeningBanner(v.page);
      await exposeAnnouncementClock(v.page);
      const layout = await v.page.evaluate(async terminalKey => {
        await window.pauseAnnouncementClock(Date.now());
        const s = window.__starfall, w = s.world, p = w.player;
        const enemies = w.entities.filter(e => e.type === 'hero' && e.team !== p.team);
        const allies = w.entities.filter(e => e.type === 'hero' && e.team === p.team && e.id !== p.id);
        const rect = el => { const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height, cx: b.left + b.width / 2 }; };
        const measureKey = async (text, team, extra) => {
          const previous = document.querySelector('#announce-banner');
          if (previous) {
            // Finish the previous natural life and exit in separate clock steps.
            await window.advanceAnnouncementClock(Number(previous.dataset.duration), true);
            await window.advanceAnnouncementClock(240, true);
          }
          // Repopulate through real events: feed and personal kill banner can expire
          // while the previous announcement lives. Check both in THIS snapshot.
          w._event('kill', `首杀 · ${p.name} 击败 ${enemies[0].name}`, p.team, { killerId: p.id, victimId: enemies[0].id, assists: [allies[0].id], firstBlood: true });
          w._event('kill', `${allies[0].name} 击败 ${enemies[1].name}`, p.team, { killerId: allies[0].id, victimId: enemies[1].id, assists: [] });
          w._event('kill', `${allies[1].name} 击败 ${enemies[2].name}`, p.team, { killerId: allies[1].id, victimId: enemies[2].id, assists: [] });
          w._event('kill', `${allies[2].name} 击败 ${enemies[3].name}`, p.team, { killerId: allies[2].id, victimId: enemies[3].id, assists: [] });
          w._event('announce', text, team, extra);
          s.hud();
          for (const a of document.getAnimations()) { try { a.finish(); } catch {} }
          const el = document.querySelector('#announce-banner'), killBanner = document.querySelector('#kill-banner');
          const killfeed = document.querySelector('#killfeed');
          return { key: el?.dataset.key || null, ...rect(el), killBanner: rect(killBanner),
            killBannerHidden: killBanner.hidden, killfeed: rect(killfeed), feedCount: killfeed.children.length };
        };
        const minionsSpawnRect = await measureKey('小兵出发', 'neutral', { key: 'minions_spawn' });
        const superMinionsRect = await measureKey('我方超级兵出击', 'blue', { key: 'super_minions', lane: 'mid' });
        const matchStartRect = await measureKey('对战开始', 'neutral', { key: 'match_start' });
        const epicSpawnRect = await measureKey('星陨巨灵已刷新', 'neutral', { key: 'epic_spawn', monsterName: '星陨巨灵', variant: 'star_colossus' });
        const epicSlainRect = await measureKey('我方击败星陨巨灵', 'blue', { key: 'epic_slain', monsterName: '星陨巨灵', variant: 'star_colossus', killerId: p.id });
        const pentaRect = await measureKey('程咬金 · 五杀·星陨降临', 'blue', { key: 'penta_kill', killerId: p.id, victimId: enemies[0].id });
        const aceRect = await measureKey('团灭', 'blue', { key: 'ace' });
        const terminalRect = terminalKey === 'victory'
          ? await measureKey('敌方水晶已摧毁', 'blue', { key: 'victory' })
          : await measureKey('我方水晶被摧毁', 'red', { key: 'defeat' });
        if (terminalKey === 'victory') w._event('announce', '我方水晶被摧毁', 'red', { key: 'defeat' });
        else w._event('announce', '敌方水晶已摧毁', 'blue', { key: 'victory' });
        s.hud();
        const conflictingTerminalRect = { key: document.querySelector('#announce-banner')?.dataset.key };
        return {
          vw: innerWidth, vh: innerHeight,
          minionsSpawnRect, superMinionsRect, matchStartRect, epicSpawnRect, epicSlainRect, pentaRect, aceRect, terminalRect, conflictingTerminalRect,
          heroCard: rect(document.querySelector('#hero-card')),
          minimap: rect(document.querySelector('#mini-wrap')),
          skills: rect(document.querySelector('#skill-controls')),
          objective: rect(document.querySelector('#objective')),
          scorebar: rect(document.querySelector('#scorebar')),
          topRight: rect(document.querySelector('.hud-top-right'))
        };
      }, terminalKey);
      const tag = `${view.width}x${view.height} (${terminalKey})`;
      assert.equal(layout.conflictingTerminalRect.key, terminalKey, `terminal banner cannot be replaced in the same match at ${tag}`);
      for (const [label, b] of [
        ['minions_spawn', layout.minionsSpawnRect],
        ['super_minions', layout.superMinionsRect],
        ['match_start', layout.matchStartRect],
        ['epic_spawn', layout.epicSpawnRect],
        ['epic_slain', layout.epicSlainRect],
        ['penta_kill', layout.pentaRect],
        ['ace', layout.aceRect],
        [terminalKey, layout.terminalRect]
      ]) {
        assert.equal(b.key, label, `measured banner key matches ${label} at ${tag}`);
        assert.ok(b.w > 80 && b.h > 24, `${label} banner rendered with non-zero size at ${tag}`);
        assert.ok(b.left >= 0 && b.right <= layout.vw && b.top >= 0 && b.bottom <= layout.vh, `${label} banner inside viewport at ${tag}: ${JSON.stringify(b)}`);
        assert.ok(Math.abs(b.cx - layout.vw / 2) <= 2, `${label} banner horizontally centered at ${tag}`);
        assert.equal(b.killBannerHidden, false, `kill banner simultaneously visible with ${label} at ${tag}`);
        assert.equal(b.feedCount, 4, `four measured killfeed rows with ${label} at ${tag}`);
        assert.ok(disjoint(b, b.killBanner), `${label} banner clears kill banner at ${tag}: ab=${JSON.stringify(b)} kb=${JSON.stringify(b.killBanner)}`);
        assert.ok(disjoint(b, layout.heroCard), `${label} banner clears bottom hero card / HP bar at ${tag}`);
        assert.ok(disjoint(b, layout.minimap), `${label} banner clears minimap at ${tag}: ab=${JSON.stringify(b)} mini=${JSON.stringify(layout.minimap)}`);
        assert.ok(disjoint(b, layout.skills), `${label} banner clears skill cluster at ${tag}: ab=${JSON.stringify(b)} skills=${JSON.stringify(layout.skills)}`);
        assert.ok(disjoint(b, b.killfeed), `${label} banner clears killfeed at ${tag}: ab=${JSON.stringify(b)} feed=${JSON.stringify(b.killfeed)}`);
        assert.ok(disjoint(b, layout.objective), `${label} banner clears objective pill at ${tag}`);
        assert.ok(disjoint(b, layout.scorebar), `${label} banner clears scorebar at ${tag}`);
        assert.ok(disjoint(b, layout.topRight), `${label} banner clears top-right chrome at ${tag}`);
      }
      assert.deepEqual(v.errors, [], `no page errors at ${tag}`);
      await v.context.close();
    }
  } finally { await browser.close(); await server.close(); }
});

test('settings: objectiveHints toggle hides/restores #objective cleanly across 5 viewports and tutorial auto-disables after match settlement', async t => {
  const { browser, skip } = await launch(); if (skip) { t.skip(skip); return; }
  const server = await serveDist();
  const disjoint = (a, b) => a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
  try {
    // ---- 1. objectiveHints toggle, persistence, per-frame stability, and layout across 4 required + portrait viewports ----
    for (const view of [
      { width: 960, height: 540, touch: false },
      { width: 1280, height: 720, touch: false },
      { width: 844, height: 390, touch: true },
      { width: 800, height: 600, touch: false },
      { width: 390, height: 844, touch: true }
    ]) {
      const tag = `${view.width}x${view.height}`;
      const { context, page, errors } = await openGame(browser, server.url, { ...view, query: '?renderer=2d' });
      await startFrozen(page, { heroId: 'fighter', seed: 1122, seconds: 2, clock: 1.5 });
      await page.locator('#announce-banner-wrap').waitFor({ state: 'hidden', timeout: 15000 });

      const readLayout = () => page.evaluate(() => {
        const rect = sel => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { hidden: el.hidden, left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height };
        };
        return {
          vw: innerWidth, vh: innerHeight,
          hudNoObj: document.querySelector('#hud').classList.contains('no-objective'),
          objText: document.querySelector('#objective-text').textContent,
          saved: JSON.parse(localStorage.getItem('sf-rebuild-settings') || '{}'),
          scorebar: rect('#scorebar'),
          wave: rect('#wave-time'),
          objective: rect('#objective'),
          tutorial: rect('#tutorial'),
          killBanner: rect('#kill-banner'),
          announce: rect('#announce-banner'),
          killfeed: rect('#killfeed'),
          minimap: rect('#mini-wrap'),
          topRight: rect('.hud-top-right'),
          heroCard: rect('#hero-card'),
          skills: rect('#skill-controls')
        };
      });

      const showBanners = () => page.evaluate(() => {
        const s = window.__starfall, w = s.world, p = w.player;
        const enemies = w.entities.filter(e => e.type === 'hero' && e.team !== p.team);
        const allies = w.entities.filter(e => e.type === 'hero' && e.team === p.team && e.id !== p.id);
        w._event('kill', `首杀 · ${p.name} 击败 ${enemies[0].name}`, p.team, { killerId: p.id, victimId: enemies[0].id, assists: [allies[0].id], firstBlood: true });
        w._event('announce', '团灭', 'blue', { key: 'ace' });
        s.hud();
        for (const a of document.getAnimations()) { try { a.finish(); } catch {} }
      });

      // Legacy save (no objectiveHints key) defaults to true -> #objective visible
      await showBanners();
      const onLayout = await readLayout();
      assert.equal(onLayout.objective.hidden, false, `legacy save defaults objectiveHints=true (${tag})`);
      assert.equal(onLayout.hudNoObj, false, `#hud has no no-objective class when enabled (${tag})`);
      assert.ok(onLayout.objective.h > 15 && onLayout.objText.length > 0, `#objective visible with text (${tag})`);

      // Open settings modal, verify row copy & toggle OFF
      await page.click('#pause-button');
      const modalInfo = await page.evaluate(() => {
        const input = document.querySelector('#setting-objective-hints');
        const row = input?.closest('.setting-row');
        return {
          exists: !!input,
          checked: !!input?.checked,
          title: row?.querySelector('strong')?.textContent || '',
          hint: row?.querySelector('small')?.textContent || ''
        };
      });
      assert.deepEqual(modalInfo, { exists: true, checked: true, title: '当前目标提示', hint: '在屏幕上方提示现在该做什么' }, `settings modal row matches spec (${tag})`);

      await page.click('#setting-objective-hints');
      await page.click('#settings-done');
      // Advance & refresh HUD to confirm per-frame updateHUD does not re-show #objective
      await page.evaluate(async () => {
        window.__starfall.advance(0.4, 1.5);
        window.__starfall.hud();
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      });
      await showBanners();
      const offLayout = await readLayout();
      assert.equal(offLayout.saved.objectiveHints, false, `objectiveHints=false persisted (${tag})`);
      assert.equal(offLayout.objective.hidden, true, `#objective stays hidden after updateHUD (${tag})`);
      assert.equal(offLayout.objective.h, 0, `#objective occupies zero height when hidden (${tag})`);
      assert.equal(offLayout.hudNoObj, true, `#hud carries no-objective class when hidden (${tag})`);
      assert.ok(offLayout.killBanner.top < onLayout.killBanner.top - 10, `kill banner shifts up to close gap when #objective is hidden (${tag}: ${offLayout.killBanner.top} vs ${onLayout.killBanner.top})`);
      assert.ok(offLayout.announce.top < onLayout.announce.top - 10, `announce banner shifts up to close gap when #objective is hidden (${tag}: ${offLayout.announce.top} vs ${onLayout.announce.top})`);

      const assertNoOverlap = (m, label) => {
        const check = (n1, b1, n2, b2) => {
          if (!b1 || !b2 || b1.hidden || b2.hidden || b1.w <= 0 || b2.w <= 0) return;
          assert.ok(disjoint(b1, b2), `${label} ${tag}: ${n1} overlaps ${n2} (${JSON.stringify(b1)} vs ${JSON.stringify(b2)})`);
        };
        check('scorebar', m.scorebar, 'killBanner', m.killBanner);
        check('wave', m.wave, 'killBanner', m.killBanner);
        check('wave', m.wave, 'announce', m.announce);
        check('wave', m.wave, 'tutorial', m.tutorial);
        check('killBanner', m.killBanner, 'announce', m.announce);
        check('killBanner', m.killBanner, 'killfeed', m.killfeed);
        check('announce', m.announce, 'killfeed', m.killfeed);
        check('killBanner', m.killBanner, 'minimap', m.minimap);
        check('announce', m.announce, 'minimap', m.minimap);
        check('announce', m.announce, 'heroCard', m.heroCard);
        check('announce', m.announce, 'skills', m.skills);
        check('tutorial', m.tutorial, 'minimap', m.minimap);
        check('tutorial', m.tutorial, 'killfeed', m.killfeed);
        check('tutorial', m.tutorial, 'heroCard', m.heroCard);
        check('objective', m.objective, 'killBanner', m.killBanner);
        check('objective', m.objective, 'announce', m.announce);
      };
      assertNoOverlap(offLayout, 'objectiveHints OFF (banners)');

      // Check tutorial pill layout when objectiveHints is OFF and banners are cleared
      await page.evaluate(() => {
        document.querySelector('#kill-banner').hidden = true;
        document.querySelector('#hud').classList.remove('has-kill-banner');
        const wrap = document.querySelector('#announce-banner-wrap');
        if (wrap) { wrap.innerHTML = ''; wrap.hidden = true; }
        document.querySelector('#hud').classList.remove('has-announce-banner');
      });
      await page.click('#pause-button');
      await page.click('#tutorial-replay');
      await page.click('#settings-done');
      const offTutLayout = await readLayout();
      assert.equal(offTutLayout.objective.hidden, true);
      assert.ok(offTutLayout.tutorial.w > 80 && offTutLayout.tutorial.h > 20, `tutorial pill rendered with objectiveHints OFF (${tag})`);
      assertNoOverlap(offTutLayout, 'objectiveHints OFF (tutorial)');

      // Toggle objectiveHints back ON -> #objective restores cleanly without overlap
      await page.click('#pause-button');
      assert.equal(await page.evaluate(() => document.querySelector('#setting-objective-hints').checked), false, `checkbox reflects persisted false (${tag})`);
      await page.click('#setting-objective-hints');
      await page.click('#settings-done');
      await page.click('#close-tutorial');
      await showBanners();
      const restored = await readLayout();
      assert.equal(restored.saved.objectiveHints, true, `objectiveHints=true persisted after re-enable (${tag})`);
      assert.equal(restored.objective.hidden, false, `#objective restored when toggled ON (${tag})`);
      assert.equal(restored.hudNoObj, false, `no-objective class removed when toggled ON (${tag})`);
      assert.ok(restored.objective.h > 15 && restored.objText.length > 0, `#objective size and text restored (${tag})`);
      assertNoOverlap(restored, 'objectiveHints ON (restored)');
      t.diagnostic(`objectiveHints ${tag}: ON(obj=${Math.round(onLayout.objective.top)}..${Math.round(onLayout.objective.bottom)} kb=${Math.round(onLayout.killBanner.top)}..${Math.round(onLayout.killBanner.bottom)} ab=${Math.round(onLayout.announce.top)}..${Math.round(onLayout.announce.bottom)}) OFF(objH=${Math.round(offLayout.objective.h)} kb=${Math.round(offLayout.killBanner.top)}..${Math.round(offLayout.killBanner.bottom)} ab=${Math.round(offLayout.announce.top)}..${Math.round(offLayout.announce.bottom)} tut=${Math.round(offTutLayout.tutorial.top)}..${Math.round(offTutLayout.tutorial.bottom)} waveB=${Math.round(offLayout.wave.bottom)})`);

      assert.deepEqual(errors, [], `no page errors at ${tag}`);
      await context.close();
    }

    // ---- 2. tutorial auto-disables on showResult settlement, survives mid-match quit, safe on repeat, re-enables manually ----
    const context = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1, hasTouch: false, isMobile: false });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(String(e.message || e)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.addInitScript(() => {
      try {
        if (!localStorage.getItem('sf-r10-seeded')) {
          localStorage.removeItem('sf-rebuild-settings');
          localStorage.removeItem('sf-rebuild-history');
          localStorage.setItem('sf-r10-seeded', '1');
        }
      } catch {}
    });
    await page.goto(server.url + '?renderer=2d');
    await page.waitForFunction(() => !!window.__starfall, null, { timeout: 30000 });
    await page.evaluate(() => window.__starfall.freeze(true));

    // Fresh user: tutorial and objectiveHints both default to true
    assert.equal(await page.evaluate(() => document.querySelector('#tutorial-toggle').checked), true, 'fresh user has tutorial checked on title page');
    await page.click('[data-action="settings"]');
    assert.equal(await page.evaluate(() => document.querySelector('#setting-objective-hints').checked), true, 'fresh user has objectiveHints checked in settings');
    await page.click('#settings-done');

    const enterMatchFromHome = async () => {
      await page.click('#start');
      await page.waitForSelector('#enter-match');
      await page.click('#enter-match');
      await page.waitForFunction(() => window.__starfall.screen === 'battle' && !!window.__starfall.world, null, { timeout: 30000 });
    };

    // Start match via real UI flow: tutorial shows at step 1/6
    await enterMatchFromHome();
    const match1Tut = await page.evaluate(() => ({
      hidden: document.querySelector('#tutorial').hidden,
      steps: document.querySelector('#tutorial-steps').textContent,
      title: document.querySelector('#tutorial-title').textContent,
      objHidden: document.querySelector('#objective').hidden
    }));
    assert.deepEqual(match1Tut, { hidden: false, steps: '1/6', title: '移动', objHidden: false }, 'tutorial displays normally on first match start');

    // Mid-match quit must NOT turn off tutorial
    await page.click('#pause-button');
    await page.click('#quit-match');
    await page.click('#confirm-quit');
    await page.waitForFunction(() => window.__starfall.screen === 'home', null, { timeout: 10000 });
    assert.equal(await page.evaluate(() => document.querySelector('#tutorial-toggle').checked), true, 'mid-match quit keeps tutorial enabled');

    // Start match again, verify tutorial is still shown, then finish match via showResult
    await enterMatchFromHome();
    assert.equal(await page.evaluate(() => document.querySelector('#tutorial').hidden), false, 'tutorial still shown before normal settlement');

    // Finish match normally (no endgame banner -> showResult fires on next frame)
    await page.evaluate(() => { window.__starfall.world.winner = 'blue'; });
    await page.waitForFunction(() => !document.querySelector('#overlay').hidden && !!document.querySelector('#modal.result-modal'), null, { timeout: 10000 });
    // Let several frames run after settlement to verify repeated settlement checks do not corrupt/duplicate saves
    await page.evaluate(async () => {
      window.__starfall.hud();
      await new Promise(r => setTimeout(r, 250));
      window.__starfall.hud();
    });

    const settled = await page.evaluate(() => ({
      tutorialHidden: document.querySelector('#tutorial').hidden,
      homeChecked: document.querySelector('#tutorial-toggle').checked,
      savedSettings: JSON.parse(localStorage.getItem('sf-rebuild-settings') || 'null'),
      savedHistory: JSON.parse(localStorage.getItem('sf-rebuild-history') || 'null')
    }));
    assert.equal(settled.tutorialHidden, true, 'tutorial hides upon match settlement');
    assert.equal(settled.homeChecked, false, 'title tutorial checkbox unchecks automatically after match settlement');
    assert.equal(settled.savedSettings?.tutorial, false, 'tutorial=false persisted to sf-rebuild-settings');
    assert.equal(settled.savedSettings?.objectiveHints, true, 'objectiveHints preserved in sf-rebuild-settings');
    assert.equal(settled.savedHistory?.length, 1, 'settlement writes exactly one match history record without duplication');

    // Return to title and start match 2 -> tutorial stays off
    await page.click('#result-home');
    await page.waitForFunction(() => window.__starfall.screen === 'home', null, { timeout: 10000 });
    assert.equal(await page.evaluate(() => document.querySelector('#tutorial-toggle').checked), false, 'title page shows tutorial unchecked after returning home');

    await enterMatchFromHome();
    assert.equal(await page.evaluate(() => document.querySelector('#tutorial').hidden), true, 'second match does not pop up tutorial');

    // Quit to title, manually re-check tutorial -> match 3 shows tutorial again
    await page.click('#pause-button');
    await page.click('#quit-match');
    await page.click('#confirm-quit');
    await page.waitForFunction(() => window.__starfall.screen === 'home', null, { timeout: 10000 });
    await page.click('#tutorial-toggle');
    const rechecked = await page.evaluate(() => ({
      checked: document.querySelector('#tutorial-toggle').checked,
      saved: JSON.parse(localStorage.getItem('sf-rebuild-settings') || '{}').tutorial
    }));
    assert.equal(rechecked.checked, true, 'manual re-check sets checkbox checked=true');
    assert.equal(rechecked.saved, true, 'manual re-check persists tutorial=true');

    await enterMatchFromHome();
    assert.equal(await page.evaluate(() => document.querySelector('#tutorial').hidden), false, 'manually re-enabled tutorial shows again in next match');
    assert.equal(await page.evaluate(() => document.querySelector('#tutorial-steps').textContent), '1/6');

    // Persist objectiveHints=false across reload: verify #objective starts hidden on fresh boot
    await page.click('#pause-button');
    await page.click('#setting-objective-hints');
    await page.click('#settings-done');
    await page.reload();
    await page.waitForFunction(() => !!window.__starfall, null, { timeout: 30000 });
    await page.evaluate(() => window.__starfall.freeze(true));
    await enterMatchFromHome();
    const afterReload = await page.evaluate(() => ({
      objHidden: document.querySelector('#objective').hidden,
      noObjClass: document.querySelector('#hud').classList.contains('no-objective')
    }));
    assert.equal(afterReload.objHidden, true, 'persisted objectiveHints=false keeps #objective hidden after reload');
    assert.equal(afterReload.noObjClass, true, 'persisted objectiveHints=false restores no-objective class after reload');

    assert.deepEqual(errors, [], 'no page errors during tutorial auto-disable and settings persistence flow');
    await context.close();
  } finally { await browser.close(); await server.close(); }
});

test('settings r11: legacy volume migration, 3-channel persistence, tutorial sync, reset defaults and 3-viewport modal layout', async t => {
  const { browser, skip } = await launch(); if (skip) { t.skip(skip); return; }
  const server = await serveDist();
  const disjoint = (a, b) => a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
  try {
    // ---- 1. Legacy volume migration, invalid clamping, 3-channel sliders, tutorial two-way sync, reset defaults ----
    const openSeeded = async (seedObj) => {
      const context = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1, hasTouch: false, isMobile: false });
      const page = await context.newPage(), errors = [];
      page.on('pageerror', e => errors.push(String(e.message || e)));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      await page.addInitScript(val => {
        try {
          if (!sessionStorage.getItem('sf-r11-seeded')) {
            if (val === null) localStorage.removeItem('sf-rebuild-settings');
            else localStorage.setItem('sf-rebuild-settings', JSON.stringify(val));
            sessionStorage.setItem('sf-r11-seeded', '1');
          }
        } catch {}
      }, seedObj);
      await page.goto(server.url + '?renderer=2d');
      await page.waitForFunction(() => !!window.__starfall, null, { timeout: 30000 });
      await page.evaluate(() => window.__starfall.freeze(true));
      return { context, page, errors };
    };

    // 1a. Legacy save with old `volume` migrates to `masterVolume` without sudden jump
    {
      const { context, page, errors } = await openSeeded({ volume: .35, music: true });
      const state = await page.evaluate(() => ({
        settings: window.__starfall.settings,
        audio: {
          master: window.__starfall.audio.masterVolume,
          sfx: window.__starfall.audio.sfxVolume,
          music: window.__starfall.audio.musicVolume,
          musicEnabled: window.__starfall.audio.musicEnabled
        }
      }));
      assert.equal(state.settings.masterVolume, .35, 'legacy volume 0.35 migrates to masterVolume');
      assert.equal(state.settings.sfxVolume, .9, 'missing sfxVolume defaults to 0.9');
      assert.equal(state.settings.musicVolume, .5, 'missing musicVolume defaults to 0.5');
      assert.equal(state.settings.music, true, 'legacy music boolean preserved');
      assert.deepEqual(state.audio, { master: .35, sfx: .9, music: .5, musicEnabled: true });

      await page.click('[data-action="settings"]');
      const sliders = await page.evaluate(() => ({
        master: [document.querySelector('#setting-volume').value, document.querySelector('#setting-volume-val').textContent],
        sfx: [document.querySelector('#setting-sfx-volume').value, document.querySelector('#setting-sfx-volume-val').textContent],
        music: [document.querySelector('#setting-music-volume').value, document.querySelector('#setting-music-volume-val').textContent]
      }));
      assert.deepEqual(sliders, { master: ['35', '35'], sfx: ['90', '90'], music: ['50', '50'] });
      assert.deepEqual(errors, [], 'no errors on legacy migration');
      await context.close();
    }

    // 1b. Legacy volume = 0 is preserved (not treated as falsy)
    {
      const { context, page, errors } = await openSeeded({ volume: 0 });
      assert.equal(await page.evaluate(() => window.__starfall.settings.masterVolume), 0, 'legacy volume=0 migrates as 0');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 1c. Out-of-range and invalid volume values clamp / fall back to defaults; masterVolume takes precedence over volume
    {
      const { context, page, errors } = await openSeeded({ masterVolume: 2.2, sfxVolume: -0.4, musicVolume: 'bad', volume: .2 });
      const s = await page.evaluate(() => window.__starfall.settings);
      assert.deepEqual([s.masterVolume, s.sfxVolume, s.musicVolume], [1, 0, .5], 'invalid volumes clamp or fall back to defaults');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // 1d. Fresh user: defaults, 3-channel persistence, tutorial two-way sync, reset defaults (preserving quality & tutorial)
    {
      const { context, page, errors } = await openSeeded(null);
      const init = await page.evaluate(() => ({
        s: window.__starfall.settings,
        homeTut: document.querySelector('#tutorial-toggle').checked
      }));
      assert.deepEqual(init.s, {
        screenOrientation: 'landscape',
        masterVolume: .8, sfxVolume: .9, musicVolume: .5,
        music: true, muted: false, quality: 'high',
        showFps: false, cameraShake: true, cameraDistance: 'medium', cameraDistanceVersion: 2, autoBuy: true, tutorial: true, objectiveHints: true
      }, 'fresh user matches default table');
      assert.equal(init.homeTut, true);

      // Open settings, adjust all 3 sliders and verify persistence & audio wiring
      await page.click('[data-action="settings"]');
      await page.evaluate(() => {
        const setSlider = (sel, val) => {
          const el = document.querySelector(sel);
          el.value = String(val);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        };
        setSlider('#setting-volume', 45);
        setSlider('#setting-sfx-volume', 30);
        setSlider('#setting-music-volume', 75);
      });
      const afterSliders = await page.evaluate(() => ({
        vals: [
          document.querySelector('#setting-volume-val').textContent,
          document.querySelector('#setting-sfx-volume-val').textContent,
          document.querySelector('#setting-music-volume-val').textContent
        ],
        audio: [window.__starfall.audio.masterVolume, window.__starfall.audio.sfxVolume, window.__starfall.audio.musicVolume],
        saved: JSON.parse(localStorage.getItem('sf-rebuild-settings') || '{}')
      }));
      assert.deepEqual(afterSliders.vals, ['45', '30', '75']);
      assert.deepEqual(afterSliders.audio, [.45, .3, .75]);
      assert.deepEqual([afterSliders.saved.masterVolume, afterSliders.saved.sfxVolume, afterSliders.saved.musicVolume], [.45, .3, .75]);

      // Two-way tutorial sync: settings -> title page -> settings
      assert.equal(await page.evaluate(() => document.querySelector('#setting-tutorial').checked), true);
      await page.click('#setting-tutorial');
      const afterTutOff = await page.evaluate(() => ({
        modal: document.querySelector('#setting-tutorial').checked,
        home: document.querySelector('#tutorial-toggle').checked,
        saved: JSON.parse(localStorage.getItem('sf-rebuild-settings') || '{}').tutorial
      }));
      assert.deepEqual(afterTutOff, { modal: false, home: false, saved: false }, 'toggling tutorial in settings syncs modal, title toggle and storage');
      await page.click('#settings-done');
      assert.equal(await page.evaluate(() => document.querySelector('#tutorial-toggle').checked), false, 'title toggle reflects settings modal change');

      // Flip title toggle back ON -> settings modal reflects true
      await page.click('#tutorial-toggle');
      await page.click('[data-action="settings"]');
      assert.equal(await page.evaluate(() => document.querySelector('#setting-tutorial').checked), true, 'settings modal reflects title toggle change');

      // Mutate every setting to non-default, then click 恢复默认
      await page.selectOption('#setting-quality', 'low');
      await page.selectOption('#setting-screen-orientation', 'portrait');
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('sf-rebuild-orientation'))), 'portrait');
      await page.click('#setting-tutorial'); // -> false
      await page.click('#setting-music'); // -> false
      await page.click('#setting-muted'); // -> true
      await page.click('#setting-autobuy'); // -> false
      await page.click('#setting-objective-hints'); // -> false
      await page.click('#setting-fps'); // -> true
      await page.evaluate(() => {
        for (const [sel, val] of [['#setting-volume', 25], ['#setting-sfx-volume', 15], ['#setting-music-volume', 95]]) {
          const el = document.querySelector(sel);
          el.value = String(val);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }
      });

      await page.click('#settings-reset');
      const afterReset = await page.evaluate(() => ({
        dom: {
          master: document.querySelector('#setting-volume').value,
          masterVal: document.querySelector('#setting-volume-val').textContent,
          sfx: document.querySelector('#setting-sfx-volume').value,
          sfxVal: document.querySelector('#setting-sfx-volume-val').textContent,
          music: document.querySelector('#setting-music-volume').value,
          musicVal: document.querySelector('#setting-music-volume-val').textContent,
          musicOn: document.querySelector('#setting-music').checked,
          muted: document.querySelector('#setting-muted').checked,
          quality: document.querySelector('#setting-quality').value,
          screenOrientation: document.querySelector('#setting-screen-orientation').value,
          autoBuy: document.querySelector('#setting-autobuy').checked,
          objectiveHints: document.querySelector('#setting-objective-hints').checked,
          tutorial: document.querySelector('#setting-tutorial').checked,
          showFps: document.querySelector('#setting-fps').checked,
          homeTut: document.querySelector('#tutorial-toggle').checked,
          fpsHidden: document.querySelector('#fps').hidden,
          objHidden: document.querySelector('#objective').hidden
        },
        audio: {
          master: window.__starfall.audio.masterVolume,
          sfx: window.__starfall.audio.sfxVolume,
          music: window.__starfall.audio.musicVolume,
          muted: window.__starfall.audio.muted,
          musicEnabled: window.__starfall.audio.musicEnabled
        },
        saved: JSON.parse(localStorage.getItem('sf-rebuild-settings') || '{}')
      }));

      assert.deepEqual(afterReset.dom, {
        master: '80', masterVal: '80',
        sfx: '90', sfxVal: '90',
        music: '50', musicVal: '50',
        musicOn: true, muted: false,
        quality: 'low', screenOrientation: 'landscape', autoBuy: true, objectiveHints: true,
        tutorial: false, showFps: false,
        homeTut: false, fpsHidden: true, objHidden: false
      }, 'reset defaults refreshes all controls immediately and preserves quality & tutorial');
      assert.deepEqual(afterReset.audio, { master: .8, sfx: .9, music: .5, muted: false, musicEnabled: true });
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('sf-rebuild-orientation'))), 'landscape');
      assert.deepEqual(afterReset.saved, {
        screenOrientation: 'landscape',
        masterVolume: .8, sfxVolume: .9, musicVolume: .5,
        music: true, muted: false, quality: 'low',
        showFps: false, cameraShake: true, cameraDistance: 'medium', cameraDistanceVersion: 2, autoBuy: true, tutorial: false, objectiveHints: true
      }, 'reset defaults persists immediately');

      // Reload confirms persisted state survives refresh
      await page.reload();
      await page.waitForFunction(() => !!window.__starfall, null, { timeout: 30000 });
      assert.deepEqual(await page.evaluate(() => window.__starfall.settings), afterReset.saved, 'reset state survives page reload');
      assert.deepEqual(errors, []);
      await context.close();
    }

    // ---- 2. Settings modal layout across 960x540, 844x390, 390x844 (both menu & in-match pause) ----
    for (const view of [
      { width: 960, height: 540, touch: false },
      { width: 844, height: 390, touch: true },
      { width: 390, height: 844, touch: true }
    ]) {
      const tag = `${view.width}x${view.height}`;
      const { context, page, errors } = await openGame(browser, server.url, { ...view, query: '?renderer=2d' });
      await page.evaluate(() => window.__starfall.freeze(true));

      const verifyModal = async (mode) => {
        const m = await page.evaluate(() => {
          const rect = el => {
            const b = el.getBoundingClientRect();
            return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height };
          };
          const modal = document.querySelector('#modal');
          const head = modal.querySelector('.modal-header');
          const body = modal.querySelector('.modal-body');
          const foot = modal.querySelector('.modal-footer');
          const buttons = [...foot.querySelectorAll('button')].map(b => ({
            id: b.id, text: b.textContent, ...rect(b), sw: b.scrollWidth, cw: b.clientWidth
          }));
          body.scrollTop = 0;
          const rowsTop = [...body.querySelectorAll('.setting-row')].map(r => ({
            label: r.querySelector('strong').textContent, ...rect(r), sw: r.scrollWidth, cw: r.clientWidth
          }));
          const scrollable = body.scrollHeight > body.clientHeight + 1;
          body.scrollTop = body.scrollHeight;
          const maxScroll = body.scrollTop;
          const lastRow = rect(body.querySelectorAll('.setting-row')[body.querySelectorAll('.setting-row').length - 1]);
          const note = rect(body.querySelector('.setting-note'));
          return {
            vw: innerWidth, vh: innerHeight,
            modal: { ...rect(modal), sw: modal.scrollWidth, cw: modal.clientWidth },
            head: rect(head),
            body: { ...rect(body), sw: body.scrollWidth, cw: body.clientWidth, sh: body.scrollHeight, ch: body.clientHeight, scrollable, maxScroll },
            foot: rect(foot),
            buttons, rowsTop, lastRow, note
          };
        });

        assert.ok(m.modal.left >= -0.5 && m.modal.top >= -0.5 && m.modal.right <= m.vw + 1 && m.modal.bottom <= m.vh + 1, `${tag} ${mode}: modal fits within viewport (${JSON.stringify(m.modal)} vs ${m.vw}x${m.vh})`);
        assert.ok(m.modal.sw <= m.modal.cw + 1, `${tag} ${mode}: modal has no horizontal overflow (${m.modal.sw} <= ${m.modal.cw})`);
        assert.ok(m.body.sw <= m.body.cw + 1, `${tag} ${mode}: modal body has no horizontal overflow (${m.body.sw} <= ${m.body.cw})`);
        assert.ok(m.head.bottom <= m.body.top + 1, `${tag} ${mode}: header does not overlap body`);
        assert.ok(m.body.bottom <= m.foot.top + 1, `${tag} ${mode}: body does not overlap footer`);
        assert.ok(m.foot.bottom <= m.modal.bottom + 1, `${tag} ${mode}: footer stays inside modal`);
        assert.equal(m.rowsTop.length, 12, `${tag} ${mode}: renders all 12 setting rows`);
        assert.equal(m.rowsTop.filter(r => r.label === '屏幕方向').length, 1, `${tag} ${mode}: renders one orientation preference`);
        for (const r of m.rowsTop) {
          assert.ok(r.h >= 30 && r.left >= m.body.left - 1 && r.right <= m.body.right + 1 && r.sw <= r.cw + 1, `${tag} ${mode}: row "${r.label}" fits cleanly (${JSON.stringify(r)} in ${JSON.stringify(m.body)})`);
        }
        assert.ok(m.lastRow.bottom <= m.body.bottom + 1 && m.note.bottom <= m.body.bottom + 1, `${tag} ${mode}: scrolling reaches last row and note cleanly (${m.lastRow.bottom}/${m.note.bottom} <= ${m.body.bottom})`);
        assert.equal(m.buttons.length, mode === 'match' ? 3 : 2, `${tag} ${mode}: expected footer button count`);
        for (let i = 0; i < m.buttons.length; i++) {
          const b = m.buttons[i];
          assert.ok(b.left >= m.foot.left - 1 && b.right <= m.foot.right + 1 && b.top >= m.foot.top - 1 && b.bottom <= m.foot.bottom + 1, `${tag} ${mode}: button ${b.id} inside footer`);
          assert.ok(b.sw <= b.cw + 1 && b.h >= 30, `${tag} ${mode}: button ${b.id} not clipped (${b.sw} <= ${b.cw}, h=${b.h})`);
          for (let j = i + 1; j < m.buttons.length; j++) {
            assert.ok(disjoint(b, m.buttons[j]), `${tag} ${mode}: footer buttons ${b.id} and ${m.buttons[j].id} do not overlap`);
          }
        }
        t.diagnostic(`settings-modal ${tag} [${mode}]: modal=${Math.round(m.modal.w)}x${Math.round(m.modal.h)}@${Math.round(m.modal.left)},${Math.round(m.modal.top)} bodyH=${Math.round(m.body.ch)}/${Math.round(m.body.sh)} maxScroll=${Math.round(m.body.maxScroll)} footH=${Math.round(m.foot.h)} btns=[${m.buttons.map(b => `${b.id}:${Math.round(b.w)}x${Math.round(b.h)}`).join(', ')}]`);
      };

      // Menu settings modal
      await page.click('[data-action="settings"]');
      await page.waitForSelector('#settings-reset');
      await verifyModal('menu');
      await page.click('#settings-done');

      // In-match pause settings modal (includes pause-label + 3 footer buttons)
      await startFrozen(page, { heroId: 'fighter', seed: 1122, seconds: 2, clock: 1.5 });
      await page.click('#pause-button');
      await page.waitForSelector('#quit-match');
      await verifyModal('match');
      await page.click('#settings-done');

      assert.deepEqual(errors, [], `no page errors at ${tag}`);
      await context.close();
    }
  } finally { await browser.close(); await server.close(); }
});
