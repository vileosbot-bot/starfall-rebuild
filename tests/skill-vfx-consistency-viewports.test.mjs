import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, serveDist, openGame } from './browser-harness.mjs';

test('consistency viewports: all 5 heroes render in 3D at high/low quality across 4 viewports', async (t) => {
  const launched = await launch();
  if (launched.skip) return t.skip(launched.skip);
  const server = await serveDist();
  try {
    const { page, errors } = await openGame(launched.browser, server.url, { width: 1280, height: 720 });

    const viewports = [
      { label: 'phone-portrait', width: 390, height: 844 },
      { label: 'phone-landscape', width: 844, height: 390 },
      { label: 'tablet', width: 1024, height: 768 },
      { label: 'desktop', width: 1280, height: 720 },
    ];
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const vpReport = await page.evaluate(async ({ width, height }) => {
        window.dispatchEvent(new Event('resize'));
        const heroIds = ['tank', 'fighter', 'mage', 'marksman', 'assassin'];
        const rows = [];
        for (const quality of ['high', 'low']) {
          for (const heroId of heroIds) {
            await window.__starfall.start({ heroId, seed: 1930 });
            window.__starfall.freeze(true);
            const w = window.__starfall.world, r = window.__starfall.renderer, p = w.player;
            r.resize(width, height, 1, 1);
            const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
            p.level = 6; p.skillLevels = [3, 3, 2]; p.mp = p.maxMp = 9999;
            p.x = 0; p.y = 0; p.facing = 0; enemy.x = 4; enemy.y = 0; enemy.hp = enemy.maxHp = 25000;
            enemy.visibleTo.blue = p.visibleTo.red = true;
            w._buildGrid(); r.resetCamera(p);

            w.command({ type: 'cast', slot: 2, x: 4, y: 0 });
            let sumMs = 0, frames = 0;
            for (let f = 0; f < 10; f++) {
              w.step(1 / 30);
              const t0 = performance.now();
              r.draw(w, { quality, dt: 1 / 30 });
              sumMs += performance.now() - t0;
              frames++;
            }
            p.cooldowns[0] = 0; p._castingUntil = 0;
            w.command({ type: 'cast', slot: 0, x: 4, y: 0 });
            for (let f = 0; f < 4; f++) {
              w.step(1 / 30);
              const t0 = performance.now();
              r.draw(w, { quality, dt: 1 / 30 });
              sumMs += performance.now() - t0;
              frames++;
            }
            rows.push({
              quality, heroId, width: r.width, height: r.height,
              avgMs: +(sumMs / frames).toFixed(2),
              magicCircles: r.vfx.stats.magicCirclesSpawned,
              nameSprites: r.nameCache ? r.nameCache.size : 0,
            });
          }
        }
        return rows;
      }, { width: vp.width, height: vp.height });

      assert.equal(vpReport.length, 10, `${vp.label}: 5 heroes x 2 qualities verified`);
      for (const row of vpReport) {
        assert.equal(row.width, vp.width, `${vp.label}: viewport width synced`);
        assert.equal(row.height, vp.height, `${vp.label}: viewport height synced`);
        assert.equal(row.magicCircles, 0, `${vp.label} ${row.quality} ${row.heroId}: zero magic circles`);
        assert.ok(Number.isFinite(row.avgMs) && row.avgMs > 0, `${vp.label} ${row.quality} ${row.heroId}: valid frame time`);
        assert.ok(row.nameSprites > 0, `${vp.label} ${row.quality} ${row.heroId}: hero name sprites cached`);
      }
      const hiAvg = (vpReport.filter(r => r.quality === 'high').reduce((a, b) => a + b.avgMs, 0) / 5).toFixed(2);
      const loAvg = (vpReport.filter(r => r.quality === 'low').reduce((a, b) => a + b.avgMs, 0) / 5).toFixed(2);
      console.log(`[viewport ${vp.label} ${vp.width}x${vp.height}] highAvgMs=${hiAvg} lowAvgMs=${loAvg}`);
    }
    assert.equal(await page.evaluate(() => !!window.__starfall.renderer.is3D), true, 'expected 3D backend');
    assert.deepEqual(errors, [], '3D viewport and quality sweep: zero console/page errors');
  } finally {
    await launched.browser.close();
    await server.close();
  }
});
