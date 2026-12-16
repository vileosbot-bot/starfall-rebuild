import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { launch, openGame, serveDist, startFrozen } from './browser-harness.mjs';

const labels = { far: '远', medium: '中', near: '近' };

test('r311 HUD exposes one cycle button beside the shop and shares the V handler', () => {
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(html + app, /camera-follow|setting-camera-distance|camera-segments/);
  assert.equal(html.match(/id="camera-zoom"/g).length, 1);
  const tools = html.match(/<div class="mini-tools">(.*?)<\/div>/s)[1];
  assert.equal(tools.match(/<button /g).length, 2, 'shop and one camera button');
  assert.match(tools, /id="shop-bag".*?<\/button><button [^>]*id="camera-zoom"[^>]*value="medium"[^>]*aria-keyshortcuts="V">中<\/button>$/s);
  assert.doesNotMatch(tools, /<input|slider|<select/);
  let click, changes = 0, focuses = 0;
  const start = app.indexOf("$('#camera-zoom').addEventListener");
  runInNewContext(app.slice(start, app.indexOf("joystick=createJoystick", start)), {
    $: () => ({ addEventListener(type, fn) { assert.equal(type, 'click'); click = fn; } }),
    cycleCameraDistance() { changes++; }, canvas: { focus() { focuses++; } }
  });
  click(); click();
  assert.equal(changes, 2);
  assert.equal(focuses, 2);
  assert.match(app, /if\(key==='v'\)cycleCameraDistance\(\)/);
});

test('r311 touch switches camera inline on both outer screen orientations', async t => {
  const { browser, skip } = await launch();
  if (skip) return t.skip(skip);
  t.after(() => browser.close());
  const server = await serveDist();
  t.after(() => server.close());
  const { page, errors } = await openGame(browser, server.url, {
    width: 882, height: 344, touch: true, query: '?renderer=2d'
  });
  await startFrozen(page);
  await page.waitForFunction(() => document.querySelector('#match-loading').hidden, null,
    { polling: 50, timeout: 7000 });
  const hud = page.locator('.mini-tools #camera-zoom');
  const dialogs = page.locator('[role="dialog"]:visible,dialog:visible,[role="listbox"]:visible');
  const check = async (group, preset) => {
    assert.equal(await group.count(), 1);
    assert.equal(await group.textContent(), labels[preset]);
    assert.equal(await group.getAttribute('value'), preset);
    assert.equal(await page.evaluate(() => window.__starfall.renderer.getCameraDistance()), preset);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('sf-rebuild-settings')).cameraDistance), preset);
  };
  const shot = async name => {
    if (process.env.R311_SHOTS) await page.screenshot({
      path: `${process.env.R311_SHOTS}/${name}.png`, animations: 'disabled'
    });
  };
  for (const [width, height] of [[882,344], [780,320], [320,780], [344,882], [1200,900], [844,390], [390,844], [920,1000]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => window.__starfall.renderer.width === innerWidth &&
      window.__starfall.renderer.height === innerHeight, null, { polling: 50 });
    const issues = await hud.evaluate(group => {
      const rect = group.getBoundingClientRect(), problems = [];
      if (rect.left < 0 || rect.top < 0 || rect.right > innerWidth || rect.bottom > innerHeight ||
          rect.right > group.closest('.mini-wrap').getBoundingClientRect().right + .1) problems.push('bounds');
      for (const node of document.querySelectorAll('#minimap,#shop-bag,#objective,#scorebar,#hud-autobuy,#quick-buy,#hero-card,#joystick,#skill-controls,#pause-button')) {
        const b = node.getBoundingClientRect();
        if (b.width && b.height && rect.left < b.right && rect.right > b.left &&
            rect.top < b.bottom && rect.bottom > b.top) problems.push(node.id);
      }
      const bag = document.querySelector('#shop-bag').getBoundingClientRect();
      if (rect.left - bag.right < 4 || rect.left - bag.right > 12 ||
          Math.abs(rect.top + rect.height/2 - bag.top - bag.height/2) > .5) problems.push('not beside the shop');
      for (const button of document.querySelectorAll('#shop-bag,#camera-zoom')) {
        const b = button.getBoundingClientRect();
        if (b.width < 44 || b.height < 44) problems.push(button.value || button.id);
      }
      return problems;
    });
    assert.deepEqual(issues, [], `${width}x${height}`);
    for (const preset of ['near', 'far', 'medium']) {
      await hud.tap();
      await check(hud, preset);
      assert.equal(await dialogs.count(), 0);
      assert.equal(await page.locator('#overlay').isHidden(), true);
      await shot(`${width}x${height}-${preset}`);
    }
    for (const preset of ['near','far']) {
      await page.keyboard.press('v');
      await check(hud, preset);
    }
    await page.locator('#pause-button').tap();
    await page.locator('#settings-done').waitFor();
    assert.equal(await page.locator('#setting-camera-distance,#camera-follow').count(), 0);
    assert.doesNotMatch(await page.locator('#modal').innerText(), /战场视角/);
    await check(hud, 'far');
    assert.equal(await dialogs.count(), 1);
    await shot(`${width}x${height}-settings`);
    await page.locator('#settings-done').tap();
    await page.locator('#overlay').waitFor({ state: 'hidden' });
    await hud.tap();
    await check(hud, 'medium');
  }
  await page.evaluate(() => { window.__starfall.world.player.cooldowns[0] = 3; });
  await page.keyboard.press('q');
  const hint = page.locator('#cooldown-hint');
  await hint.waitFor({ state: 'visible' });
  assert.equal(await hint.innerText(), '技能尚未冷却');
  assert.doesNotMatch(await page.locator('#toast').textContent(), /技能尚未冷却/);
  assert.ok(await hint.evaluate(node => {
    const rect = node.getBoundingClientRect();
    return Math.abs(rect.top + rect.height / 2 - innerHeight / 2) < 1 &&
      innerWidth - rect.right === 8 && getComputedStyle(node).pointerEvents === 'none';
  }));
  await hint.waitFor({ state: 'hidden', timeout: 3000 });
  assert.deepEqual(errors, []);
});
