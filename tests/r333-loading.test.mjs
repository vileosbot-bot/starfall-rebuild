import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, openGame, serveDist } from './browser-harness.mjs';

test('loading preview keeps ten complete cards in the visible panel through rotation', async t => {
  const { browser, skip } = await launch();
  if (skip) return t.skip(skip);
  const server = await serveDist();
  try {
    const { page, errors } = await openGame(browser, server.url, { query: '?renderer=2d' });
    await page.evaluate(() => {
      window.__starfall.select();
      document.querySelector('[data-hero="assassin"]').click();
      document.querySelector('[data-difficulty="hard"]').click();
      document.querySelector('#loading').hidden = false;
    });
    await page.waitForSelector('#loading-red li');
    await page.evaluate(() => Promise.all([...document.querySelectorAll('.loading-lineup img')].map(img => img.decode())));
    assert.equal(await page.textContent('#match-loading h2'), '星陨高原');
    assert.equal(await page.textContent('#loading-subtitle'), '5v5 对战 ◆ 你的英雄：荆轲 · 刺客 ◆ 对手难度：困难');
    assert.equal(await page.textContent('.is-player .loading-badge'), '你');
    for (const [width,height] of [[1280,720],[920,834],[844,390],[640,320],[390,844],[320,880],[320,480],[540,400]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(() => document.querySelector('#match-loading').offsetWidth === innerWidth);
      const issues = await page.evaluate(() => {
        const rect = el => el.getBoundingClientRect();
        const failures = [];
        const teams = [...document.querySelectorAll('.loading-lineup ul')];
        const [blue, red] = teams.map(rect);
        if (innerWidth <= innerHeight || innerWidth < 560 ? blue.bottom >= red.top : blue.right >= red.left) failures.push('teams');
        for (const team of teams) {
          if (team.children.length !== 5) failures.push(team.id);
          for (const card of team.children) {
            const r = rect(card);
            let bottom = r.top;
            for (const el of card.children) {
              const box = rect(el);
              if (!box.width || !box.height || box.left < r.left || box.right > r.right || box.bottom > r.bottom ||
                  (el.tagName !== 'IMG' && !el.textContent)) failures.push(el.className);
              if (el.tagName === 'IMG') continue;
              if (box.top < bottom) failures.push('overlap ' + el.className);
              bottom = box.bottom;
            }
          }
        }
        let bottom = 0;
        for (const el of document.querySelectorAll('#match-loading header,.loading-lineup,#loading-tip,.loading-meter')) {
          const r = rect(el);
          if (r.top < bottom || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) failures.push(el.outerHTML.slice(0,40));
          bottom = r.bottom;
        }
        return failures;
      });
      if (process.env.R333_SHOTS) await page.screenshot({ path: process.env.R333_SHOTS + '/loading-' + width + 'x' + height + '.png' });
      assert.deepEqual(issues, [], width + 'x' + height);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await server.close(); }
});
