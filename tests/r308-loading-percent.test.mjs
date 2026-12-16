import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, openGame, serveDist } from './browser-harness.mjs';

for (const [width, height] of [[320, 880], [844, 390], [390, 844]]) {
  test(`loading percentage stays readable across battle entry at ${width}×${height}`, async t => {
    const { browser, skip } = await launch();
    if (skip) return t.skip(skip);
    const server = await serveDist();
    try {
      const { page, errors } = await openGame(browser, server.url, { width, height, touch: true });
      await page.evaluate(() => {
        window.__starfall.select();
        const panel = document.querySelector('#match-loading');
        const percent = document.querySelector('#loading-percent');
        function visible(el) {
          const r = el.getBoundingClientRect(), s = getComputedStyle(el);
          return !el.hidden && s.display !== 'none' && s.visibility === 'visible' && +s.opacity >= .95 &&
            r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
        }
        document.querySelector('#enter-match').addEventListener('click', () => {
          const frames = [];
          function sample() {
            if (panel.hidden && frames.length) {
              window.loadingFrames = frames;
              return;
            }
            if (!panel.hidden && !panel.classList.contains('is-closing')) {
              const p = panel.getBoundingClientRect(), r = percent.getBoundingClientRect();
              frames.push({
                time: Math.round(performance.now()), text: percent.textContent, screen: window.__starfall.screen,
                visible: visible(panel) && visible(percent) && r.top >= p.top && r.bottom <= p.bottom &&
                  r.left >= p.left && r.right <= p.right && percent.scrollWidth <= percent.clientWidth
              });
            }
            requestAnimationFrame(sample);
          }
          requestAnimationFrame(sample);
        }, { once: true });
      });
      await page.evaluate(() => document.querySelector('#enter-match').click());
      await page.waitForFunction(() => window.loadingFrames, null, { timeout: 120000 });
      const frames = await page.evaluate(() => window.loadingFrames);
      const values = frames.map(f => parseInt(f.text, 10));
      assert.deepEqual(errors, []);
      for (const [i, f] of frames.entries()) {
        assert.ok(f.visible && /^\d+%$/.test(f.text), JSON.stringify(f));
        if (i) assert.ok(values[i] >= values[i - 1] && values[i] - values[i - 1] <= 15);
      }
      assert.ok(values[0] < 50);
      assert.ok(frames.some((f, i) => f.screen === 'battle' && values[i] >= 50 && values[i] < 100));
      assert.equal(values.at(-1), 100);
      assert.ok(frames.at(-1).time - frames[0].time >= 950);
    } finally {
      await browser.close();
      await server.close();
    }
  });
}
