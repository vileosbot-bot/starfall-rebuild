import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES } from '../dist/sim.js';
import { launch, openGame, serveDist } from './browser-harness.mjs';

test('hero details switch between each passive and Q on click', async t => {
  const { browser, skip } = await launch();
  if (skip) return t.skip(skip);
  const server = await serveDist();
  try {
    const { page, errors } = await openGame(browser, server.url);
    await page.evaluate(() => window.__starfall.freeze(true));
    await page.evaluate(() => Object.defineProperty(document,'fullscreenEnabled',{configurable:true,value:false}));
    await page.locator('#start').click();
    const panel = page.locator('#hero-detail .skill-description');
    const selected = page.locator('#hero-detail button.selected[aria-pressed="true"]');

    for (const hero of HEROES) {
      await page.locator(`#roster [data-hero="${hero.id}"]`).click();
      const passive = page.getByRole('button', { name: '被动：' + hero.passive.name, exact: true });
      const q = page.getByRole('button', { name: hero.skills[0].name, exact: true });
      await passive.click();
      assert.equal(await selected.getAttribute('data-detail-skill'), 'passive');
      assert.equal(await panel.locator('h4').innerText(), '被动 · ' + hero.passive.name);
      assert.equal(await panel.locator('p').innerText(), hero.passive.desc);

      await q.click();
      assert.equal(await selected.getAttribute('data-detail-skill'), '0');
      assert.ok((await panel.locator('h4').innerText()).includes(hero.skills[0].name));
      const text = await panel.innerText();
      assert.ok(text.includes(hero.skills[0].description));
      assert.ok(!text.includes(hero.passive.desc));
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.close();
  }
});
