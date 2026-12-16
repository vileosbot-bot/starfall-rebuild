import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { launch, openGame, serveDist, startFrozen } from './browser-harness.mjs';

const labels = { near: '近', medium: '中', far: '远' };

test('r311 HUD exposes all presets and dispatches the chosen value directly', () => {
  const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
  const group = html.match(/<div [^>]*id="camera-zoom"[^>]*>(.*?)<\/div>/s)[1];
  const buttons = [...group.matchAll(/<button [^>]*value="(\w+)"[^>]*aria-pressed="(true|false)"[^>]*>(.*?)<\/button>/g)];
  assert.deepEqual(buttons.map(([, value, pressed, text]) => [value, pressed, text]),
    Object.entries(labels).map(([value, text]) => [value, String(value === 'medium'), text]));
  let click;
  const choices = [];
  const start = app.indexOf("$('#camera-zoom').addEventListener");
  runInNewContext(app.slice(start, app.indexOf("$('#camera-follow').addEventListener", start)), {
    $: () => ({ addEventListener(type, fn) { assert.equal(type, 'click'); click = fn; } }),
    chooseCameraDistance(value) { choices.push(value); }, canvas: { focus() {} }
  });
  click({ target: { matches: () => false } });
  for (const value of ['near', 'far', 'far', 'medium']) {
    click({ target: { value, matches: selector => selector === 'button' } });
  }
  assert.deepEqual(choices, ['near', 'far', 'far', 'medium']);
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
  const setting = page.locator('#setting-camera-distance');
  const dialogs = page.locator('[role="dialog"]:visible,dialog:visible,[role="listbox"]:visible');
  const check = async (group, preset) => {
    assert.deepEqual(await group.locator('button').allTextContents(), Object.values(labels));
    assert.equal(await group.locator('button[aria-pressed="true"]').getAttribute('value'), preset);
    assert.equal(await page.evaluate(() => window.__starfall.renderer.getCameraDistance()), preset);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('sf-rebuild-settings')).cameraDistance), preset);
  };
  const shot = async name => {
    if (process.env.R311_SHOTS) await page.screenshot({
      path: `${process.env.R311_SHOTS}/${name}.png`, animations: 'disabled'
    });
  };
  for (const [width, height] of [[882,344], [780,320], [320,780], [344,882]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => window.__starfall.renderer.width === innerWidth &&
      window.__starfall.renderer.height === innerHeight, null, { polling: 50 });
    const issues = await hud.evaluate(group => {
      const rect = group.getBoundingClientRect(), problems = [];
      if (rect.left < 0 || rect.top < 0 || rect.right > innerWidth || rect.bottom > innerHeight ||
          rect.right > group.closest('.mini-wrap').getBoundingClientRect().right + .1) problems.push('bounds');
      for (const node of document.querySelectorAll('#minimap,#shop-bag,#camera-follow,#objective,#scorebar,#hud-autobuy,#quick-buy,#hero-card,#joystick,#skill-controls,#pause-button')) {
        const b = node.getBoundingClientRect();
        if (b.width && b.height && rect.left < b.right && rect.right > b.left &&
            rect.top < b.bottom && rect.bottom > b.top) problems.push(node.id);
      }
      return problems;
    });
    assert.deepEqual(issues, [], `${width}x${height}`);
    for (const preset of ['near', 'far', 'medium']) {
      await hud.locator(`button[value="${preset}"]`).tap();
      await check(hud, preset);
      assert.equal(await dialogs.count(), 0);
      assert.equal(await page.locator('#overlay').isHidden(), true);
      await shot(`${width}x${height}-${preset}`);
    }
    await page.keyboard.press('v');
    await check(hud, 'far');
    await page.locator('#pause-button').tap();
    await check(setting, 'far');
    assert.equal(await page.locator('select#setting-camera-distance,#setting-camera-distance select').count(), 0);
    await setting.locator('button[value="near"]').tap();
    await check(setting, 'near');
    await check(hud, 'near');
    assert.equal(await dialogs.count(), 1);
    await shot(`${width}x${height}-settings`);
    await page.locator('#settings-done').tap();
    await page.locator('#overlay').waitFor({ state: 'hidden' });
  }
  assert.deepEqual(errors, []);
});
