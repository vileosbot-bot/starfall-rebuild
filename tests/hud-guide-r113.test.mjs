import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { HEROES, ITEMS } from '../dist/sim.js';
import { launch, openGame, serveDist } from './browser-harness.mjs';

const text = (page, selector, value) => page.waitForFunction(
  ({ selector, value }) => document.querySelector(selector).textContent === value, { selector, value }
);
const highlighted = (page, selector) => page.waitForFunction(
  selector => document.querySelector(selector).classList.contains('is-guide-target'), selector
);
// app.js: match_start lasts 2800ms, then schedules a separate 220ms exit timer.
// fastForward fires each due timer at most once; advance the two phases separately.
const finishOpeningAnnounce = async page => {
  await page.clock.fastForward(2800);
  await page.clock.fastForward(220);
  await page.locator('#announce-banner-wrap').waitFor({ state: 'hidden' });
  assert.deepEqual(await page.evaluate(() => ({
    hidden: document.querySelector('#announce-banner-wrap').hidden,
    yielding: document.querySelector('#hud').classList.contains('has-announce-banner'),
    inert: document.querySelector('#tutorial').inert
  })), { hidden: true, yielding: false, inert: false });
};
const capture = async (page, name) => {
  if (!process.env.R113_SHOTS_DIR) return;
  const session = await page.context().newCDPSession(page);
  try {
    const { data } = await session.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(process.env.R113_SHOTS_DIR, name), Buffer.from(data, 'base64'));
  } finally {
    await session.detach();
  }
};

test('r113 loading and six-step guide work through the match UI', { timeout: 90000 }, async t => {
  const { browser, skip } = await launch();
  if (!browser) return t.skip(skip);
  const server = await serveDist();
  try {
    const { page, errors } = await openGame(browser, server.url, { query: '?renderer=2d', width: 844, height: 390, installClock: true });
    page.setDefaultTimeout(7000);
    await page.locator('#tutorial-toggle').check();
    await page.click('#home [data-action="settings"]');
    await page.locator('#setting-autobuy').uncheck();
    await page.click('#settings-done');
    await page.evaluate(() => Object.defineProperty(document,'fullscreenEnabled',{configurable:true,value:false}));
    await page.click('#start');
    await page.click('[data-hero="fighter"]');
    await page.evaluate(() => {
      const progress = document.querySelector('#loading-progress');
      const panel = document.querySelector('#match-loading');
      const state = window.r113Loading = { progress: [], ready: null };
      new MutationObserver(() => {
        state.progress.push(progress.value);
        if (progress.value !== 100 || state.ready) return;
        // Witness the actual DOM at native ready. A rAF-polled wait followed
        // by several host round trips can miss an already valid loading panel.
        const { left, right, top, bottom, width, height } = panel.getBoundingClientRect();
        const style = getComputedStyle(panel);
        state.ready = {
          progress: state.progress.slice(),
          blue: [...document.querySelectorAll('#loading-blue li span')].map(el => el.textContent),
          red: [...document.querySelectorAll('#loading-red li span')].map(el => el.textContent),
          player: document.querySelector('#loading-blue .is-player span')?.textContent,
          passive: style.pointerEvents,
          visible: !panel.hidden && !panel.classList.contains('is-closing') &&
            width > 0 && height > 0 && style.display !== 'none' && style.visibility === 'visible',
          fits: left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight
        };
      }).observe(progress, { attributeFilter: ['value'] });
    });
    async function waitLoading(predicate) {
      try {
        await page.waitForFunction(predicate, null, { polling: 50 });
      } catch (error) {
        const evidence = await page.evaluate(() => ({
          screen: window.__starfall.screen,
          native: document.querySelector('#loading-progress').value,
          percent: document.querySelector('#loading-percent').textContent,
          loadingSignalHidden: document.querySelector('#loading').hidden,
          panelHidden: document.querySelector('#match-loading').hidden,
          closing: document.querySelector('#match-loading').classList.contains('is-closing'),
          progress: window.r113Loading.progress, ready: !!window.r113Loading.ready
        })).catch(e => ({ unavailable: String(e) }));
        throw new Error(`${error.message}; loading evidence: ${JSON.stringify(evidence)}`, { cause: error });
      }
    }
    await page.click('#enter-match');
    // The failure at old line 56 waited for native 100 using default RAF
    // polling, not for the later fade. Preserve the 7s timeout and predicate.
    await waitLoading(() => window.r113Loading.ready != null &&
      document.querySelector('#loading-progress').value === 100);
    const actual = await page.evaluate(() => window.r113Loading.ready);
    assert.ok(actual.visible);
    if (process.env.R113_SHOTS_DIR) {
      assert.ok(await page.isVisible('#match-loading'));
      await capture(page, 'loading-844x390.png');
    }
    const fighter = HEROES.find(hero => hero.id === 'fighter');
    const expected = [fighter, ...HEROES.filter(hero => hero !== fighter)].map(hero => hero.name);
    assert.deepEqual(actual.blue, expected);
    assert.deepEqual(actual.red, expected);
    assert.equal(actual.player, expected[0]);
    assert.deepEqual(actual.progress, [0, 50, 100]);
    assert.equal(actual.passive, 'auto');
    assert.equal(actual.fits, true);
    await waitLoading(() => {
      const panel = document.querySelector('#match-loading');
      return panel.hidden && !panel.classList.contains('is-closing');
    });
    assert.equal(await page.isVisible('#match-loading'), false);
    assert.deepEqual(await page.evaluate(() => window.r113Loading.progress), [0, 50, 100]);

    await page.evaluate(() => {
      const game = window.__starfall;
      game.freeze();
      game.world.options.noBots = true;
    });
    await text(page, '#tutorial-steps', '1/6');
    await highlighted(page, '#joystick');
    await page.evaluate(() => {
      const game = window.__starfall;
      game.world.player.x += 3;
      game.hud();
    });
    await text(page, '#tutorial-steps', '2/6');
    await text(page, '#tutorial-count', '0/2');
    await highlighted(page, '#attack-button');
    await page.evaluate(() => { window.__starfall.world.player.cs++; window.__starfall.hud(); });
    await text(page, '#tutorial-count', '1/2');
    await finishOpeningAnnounce(page);
    await capture(page, 'guide-last-hit-844x390.png');
    await page.evaluate(() => { window.__starfall.world.player.cs++; window.__starfall.hud(); });
    await text(page, '#tutorial-steps', '3/6');
    await highlighted(page, '.sk-q');

    assert.ok(await page.evaluate(() => {
      const game = window.__starfall;
      const cast = game.world.command({ type: 'cast', slot: 0 });
      game.hud();
      return cast.ok;
    }));
    await text(page, '#tutorial-steps', '4/6');
    await text(page, '#tutorial-count', '0/2');
    await highlighted(page, '#recall');
    await page.evaluate(() => {
      const game = window.__starfall;
      const { x, y } = game.world.player;
      game.world.command({ type: 'recall' });
      game.world.command({ type: 'move', x: x + 3, y });
      game.world.command({ type: 'stop' });
      game.hud();
    });
    await text(page, '#tutorial-count', '0/2');
    await page.evaluate(() => window.__starfall.advance(1.1));
    await page.keyboard.press('b');
    assert.ok(await page.evaluate(() => window.__starfall.world.player.recallTimer > 0));
    await page.evaluate(() => window.__starfall.advance(5.1));
    await text(page, '#tutorial-count', '1/2');
    await highlighted(page, '#shop-bag');

    const item = fighter.build.map(id => ITEMS.find(entry => entry.id === id)).find(entry => entry.price > 0);
    assert.ok(await page.evaluate(({ itemId, price }) => {
      const game = window.__starfall;
      game.world.player.gold = price;
      const result = game.world.command({ type: 'purchase', itemId });
      game.hud();
      return result.ok;
    }, { itemId: item.id, price: item.price }));
    await text(page, '#tutorial-steps', '5/6');
    assert.equal(await page.locator('.is-guide-target').count(), 0);
    await page.evaluate(() => {
      const game = window.__starfall;
      game.world._teams.blue.phase = 'late';
      game.hud();
    });
    await text(page, '#tutorial-text', '等己方小兵进塔再打塔，塔下没兵就退出来。');
    await page.evaluate(() => {
      const game = window.__starfall;
      game.world.entities.find(unit => unit.type === 'tower' && unit.team === 'blue').alive = false;
      game.hud();
    });
    await text(page, '#tutorial-steps', '5/6');
    await page.evaluate(() => {
      const game = window.__starfall;
      game.world.entities.find(unit => unit.type === 'tower' && unit.team === 'red').alive = false;
      game.hud();
    });
    await text(page, '#tutorial-steps', '6/6');
    assert.match(await page.textContent('#tutorial-text'), /高地塔.*敌方水晶.*获胜/);
    await page.click('#tutorial-next');
    await page.locator('#tutorial').waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.close();
  }
});

test('r113 jungle lesson counts only the player and clears highlights on skip and replay', { timeout: 90000 }, async t => {
  const { browser, skip } = await launch();
  if (!browser) return t.skip(skip);
  const server = await serveDist();
  try {
    const { page, errors } = await openGame(browser, server.url, { query: '?renderer=2d', width: 390, height: 844, touch: true, installClock: true });
    page.setDefaultTimeout(7000);
    await page.locator('#tutorial-toggle').check();
    const opening = await page.evaluate(async () => {
      const game = window.__starfall;
      game.freeze();
      await game.start({ heroId: 'assassin', tutorial: true });
      return {
        time: game.world.time,
        announces: game.world.events.filter(event => event.type === 'announce').map(event => event.key),
        key: document.querySelector('#announce-banner')?.dataset.key,
        hidden: document.querySelector('#announce-banner-wrap')?.hidden
      };
    });
    assert.deepEqual(opening, { time: 0, announces: ['match_start'], key: 'match_start', hidden: false });
    await text(page, '#tutorial-steps', '1/6');
    assert.match(await page.textContent('#tutorial-text'), /摇杆/);
    await finishOpeningAnnounce(page);
    await page.click('#tutorial-next');
    await text(page, '#tutorial-title', '清理野怪');
    await text(page, '#tutorial-count', '0/1');
    await capture(page, 'guide-jungle-390x844.png');
    await page.evaluate(() => {
      const game = window.__starfall, match = game.world;
      match._earnGold(match.entities.find(unit => unit.type === 'hero' && !unit.isPlayer), 60, 'monster');
      game.hud();
    });
    await text(page, '#tutorial-count', '0/1');
    await page.evaluate(() => {
      const game = window.__starfall;
      game.world._earnGold(game.world.player, 60, 'monster');
      game.hud();
    });
    await text(page, '#tutorial-steps', '3/6');
    await highlighted(page, '.sk-q');
    await page.click('#close-tutorial');
    assert.equal(await page.locator('.is-guide-target').count(), 0);
    await page.click('#pause-button');
    await page.click('#tutorial-replay');
    assert.equal(await page.locator('.is-guide-target').count(), 0);
    await page.click('#settings-done');
    await text(page, '#tutorial-steps', '1/6');
    await highlighted(page, '#joystick');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.close();
  }
});
