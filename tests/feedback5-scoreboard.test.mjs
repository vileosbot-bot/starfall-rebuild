import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, serveDist, openGame, startFrozen } from './browser-harness.mjs';

test('live scoreboard: five seconds of income keep both teams mounted and only change text', async t => {
  const { browser, skip } = await launch();
  if (!browser) return t.skip(skip);
  const server = await serveDist();
  try {
    const { page, errors } = await openGame(browser, server.url, { width: 844, height: 390, query: '?renderer=2d' });
    // Natural income starts at 10s. Exercise the pinned panel after initial purchases.
    await startFrozen(page, { heroId: 'fighter', seed: 1122, seconds: 12 });
    await page.locator('#match-loading').waitFor({ state: 'hidden' });
    await page.click('#scoreboard-button');
    await page.waitForSelector('#board-content .sb-gold-cell');
    // Let the one-off comparison bar entrance finish; recurring pulses must never follow.
    await page.waitForFunction(() => document.querySelector('#board-content')
      .getAnimations({ subtree: true }).every(a => a.playState === 'finished'));
    const trace = await page.evaluate(async () => {
      const game = window.__starfall, board = document.querySelector('#board-content');
      const body = board.parentElement;
      body.scrollTop = 40;
      const scroll = body.scrollTop;
      const rows = () => [...board.querySelectorAll('tbody tr')];
      const original = rows();
      const events = [];
      const before = board.querySelectorAll('table');
      const watch = new MutationObserver(records => events.push(...records));
      watch.observe(board, { subtree:true, childList:true, characterData:true, characterDataOldValue:true, attributes:true });
      const samples = [];
      for (let second = 0; second <= 5; second++) {
        if (second) {
          for (let frame = 1; frame <= 30; frame++) {
            game.world.step(1 / 30);
            if (frame % 5 === 0) game.hud();
          }
          await new Promise(requestAnimationFrame);
        }
        const all = rows(), you = board.querySelector('tr.is-you');
        const style = getComputedStyle(you);
        const tables = board.querySelectorAll('table');
        samples.push({
          gold: all.map(row => Number(row.querySelector('.sb-gold-cell').textContent)),
          teams: [...board.querySelectorAll('.team-heading span')].map(n => n.textContent),
          stable: all.length === 10 && all.every((row, i) => row === original[i]) &&
            tables.length === 2 && [...tables].every((table, i) => table === before[i]),
          scroll: body.scrollTop,
          highlight: [style.backgroundColor, style.boxShadow, style.opacity],
          animations: all.flatMap(row => row.getAnimations()).length
        });
      }
      events.push(...watch.takeRecords());
      game.world.time = 18;
      game.hud();
      watch.takeRecords(); // discard the genuine clock update to 00:18
      game.world.time += .4; // board refresh due, same display second and values
      game.hud();
      const redundant = watch.takeRecords().length;
      watch.disconnect();
      return { samples, scroll, redundant, changes: events.length,
        unexpected: events.filter(e => e.type !== 'characterData' ||
          !e.target.parentElement?.matches('time,.team-heading span,.sb-gold-cell,.sb-compare-meta b')).length };
    });
    assert.ok(trace.scroll > 0, 'scrollable on a short screen');
    for (const [i, s] of trace.samples.entries()) {
      assert.ok(s.stable, 'all ten hero rows retain node identity');
      assert.equal(s.scroll, trace.scroll);
      assert.deepEqual(s.highlight, trace.samples[0].highlight);
      assert.equal(s.animations, 0, 'no player/teammate/opponent row pulse');
      if (i) {
        const previous = trace.samples[i - 1];
        assert.ok(s.gold.every((gold, j) => gold > previous.gold[j]));
        assert.ok(s.teams.every((value, j) => value !== previous.teams[j]));
      }
    }
    assert.ok(trace.changes >= 50);
    assert.equal(trace.redundant, 0, 'unchanged scoreboard values produce no DOM writes');
    assert.equal(trace.unexpected, 0, 'passive income does not remount rows, cells, portraits, items or bars');

    // Update a different set of fields, including an equipment change at constant item count.
    const live = await page.evaluate(async () => {
      const game = window.__starfall, w = game.world, hero = w.player;
      const board = document.querySelector('#board-content'), row = board.querySelector('tr.is-you');
      const enemy = w.entities.find(e => e.type === 'hero' && e.team === 'red');
      const refresh = async () => { w.time += .3; game.hud(); await Promise.resolve(); };
      Object.assign(hero, { level: 4, kills: 2, deaths: 1, assists: 3, cs: 8, heroDamage: 250,
        items: ['boots'], alive: false, respawnTimer: 3.4, goldEarned: 900 });
      Object.assign(enemy, { heroDamage: 500, goldEarned: 1800 });
      w.score.blue = 2;
      w.entities.find(e => e.type === 'tower' && e.team === 'red').alive = false;
      await refresh();
      const badge = row.querySelector('.score-respawn');
      const equipment = row.querySelector('.score-slot').title;
      const dead = row.classList.contains('is-dead') && badge?.textContent;
      hero.items = ['guardian_plate'];
      hero.respawnTimer = 2.4;
      await refresh();
      const countdown = row.querySelector('.score-respawn') === badge && badge?.textContent;
      Object.assign(hero, { alive: true, respawnTimer: 0 });
      await refresh();
      return {
        dead, countdown, alive: !row.classList.contains('is-dead') && !row.querySelector('.score-respawn'),
        same: row === board.querySelector('tr.is-you'),
        cells: [...row.cells].slice(1).map(cell => cell.textContent),
        itemChanged: row.querySelector('.score-slot').title !== equipment,
        items: row.querySelector('.score-items').getAttribute('aria-label'),
        gold: row.querySelector('.sb-gold-bar i').style.getPropertyValue('--p'),
        damage: row.querySelector('.sb-damage').style.getPropertyValue('--share'),
        leaders: board.querySelectorAll('table[data-team="red"] .sb-gold-bar.is-leader').length,
        kills: board.querySelector('.sb-compare-item.is-kills .is-blue').textContent,
        tower: board.querySelector('.sb-compare-item.is-towers .is-blue').textContent,
        lead: board.querySelector('.sb-compare-item.is-gold .lead-red')?.textContent
      };
    });
    assert.equal(live.same, true);
    assert.deepEqual([live.dead, live.countdown, live.alive], ['复活中 4s', '复活中 3s', true]);
    assert.deepEqual(live.cells.slice(0, 3), ['4', '2 / 1 / 3', '8']);
    assert.deepEqual(live.cells.slice(-2), ['250', '900']);
    assert.ok(live.itemChanged);
    assert.equal(live.items, '装备 1/6');
    assert.deepEqual([live.gold, live.damage, live.leaders], ['50%', '50%', 1]);
    assert.deepEqual([live.kills, live.tower], ['2', '1']);
    assert.match(live.lead, /红 \+900/);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.close();
  }
});
