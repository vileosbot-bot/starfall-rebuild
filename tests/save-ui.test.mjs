import test from 'node:test';
import assert from 'node:assert/strict';
import { serveDist, launch, openGame, startFrozen } from './browser-harness.mjs';

test('save UI: compact landscape, confirmations, reload, resume and delete', async t => {
  const { browser, skip } = await launch();
  if (skip) { t.skip(skip); return; }
  const server = await serveDist();
  try {
    const { context, page, errors } = await openGame(browser, server.url, { width: 740, height: 360, touch: true, query: '?renderer=2d' });
    try {
      const key = 'sf-rebuild-save-v1-1';
      const raw = () => page.evaluate(k => localStorage.getItem(k), key);
      const slot = (op, n = 1) => page.locator(`[data-save-op="${op}"][data-save-slot="${n}"]`);
      const openSlots = async () => {
        await page.locator('#pause-button').click();
        await page.locator('.save-menu-entry').click();
        assert.equal(await page.locator('.save-slot').count(), 5);
        assert.equal(await page.evaluate(() => window.__starfall.world.paused), true);
      };
      await startFrozen(page, { heroId: 'fighter', seed: 7, seconds: 2 });
      await page.locator('#match-loading').waitFor({ state: 'hidden', timeout: 15000 });
      await page.locator('#pause-button').click();
      await page.locator('#setting-autobuy').uncheck();
      await page.locator('.save-menu-entry').click();
      assert.equal(await page.locator('.save-slot').count(), 5);
      const modal = await page.locator('.save-modal').boundingBox();
      assert.ok(modal.y >= 0 && modal.y + modal.height <= 361);
      await slot('save', 5).scrollIntoViewIfNeeded();
      assert.ok(await slot('save', 5).isVisible());
      await slot('save').click();
      await page.locator('#save-cancel').click();
      assert.equal(await raw(), null);
      await slot('save').click();
      await page.locator('#save-confirm').click();
      const first = await raw();
      assert.ok(first);
      const saved = JSON.parse(first).payload;
      assert.equal(saved.meta.heroId, 'fighter');
      assert.equal(saved.settings.autoBuy, false);
      await slot('save').click();
      assert.match(await page.locator('#save-confirm-text').textContent(), /覆盖/);
      await page.locator('#save-cancel').click();
      assert.equal(await raw(), first);
      await page.locator('#save-back').click();
      await page.locator('#settings-done').click();
      await page.evaluate(() => window.__starfall.advance(2, 1.5));
      await openSlots();
      await slot('load').click();
      await page.locator('#save-confirm').click();
      assert.equal(await page.evaluate(() => window.__starfall.world.time), saved.meta.time);
      assert.equal(await page.evaluate(() => window.__starfall.world.paused), false);
      // A page reload exercises main-menu resume, not an in-memory reference.
      await page.reload();
      await page.waitForFunction(() => !!window.__starfall);
      await page.evaluate(() => window.__starfall.freeze(true));
      await page.locator('[data-action="saves"]').click();
      assert.equal(await page.locator('.save-slot').count(), 5);
      assert.equal(await page.locator('[data-save-op="save"]').count(), 0);
      await slot('load').click();
      await page.locator('#save-confirm').click();
      const resumed = await page.evaluate(() => {
        const { world, screen, settings } = window.__starfall;
        const paused = world.paused;
        world.paused = true; // Compare at the same paused boundary as the saved snapshot.
        const snapshot = world.serialize();
        world.paused = paused;
        return { screen, time: world.time, hero: world.player.heroId, paused, autoBuy: settings.autoBuy, snapshot };
      });
      assert.equal(resumed.screen, 'battle');
      assert.equal(resumed.time, saved.meta.time);
      assert.equal(resumed.hero, 'fighter');
      assert.equal(resumed.paused, false);
      assert.equal(resumed.autoBuy, false);
      assert.deepEqual(resumed.snapshot, saved.snapshot);
      await page.locator('#match-loading').waitFor({ state: 'hidden', timeout: 15000 });
      await openSlots();
      await slot('delete').click();
      await page.locator('#save-cancel').click();
      assert.equal(await raw(), first);
      await slot('delete').click();
      await page.locator('#save-confirm').click();
      assert.equal(await raw(), null);
      assert.equal(await slot('load').isDisabled(), true);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  } finally { await browser.close(); await server.close(); }
});
