import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HEROES, ITEMS } from '../dist/sim.js';
import { autoBuyNote } from '../dist/hud.js';
import { launch, serveDist, openGame, startFrozen } from './browser-harness.mjs';

const asset = name => readFileSync(new URL('../dist/' + name, import.meta.url), 'utf8');
const css = asset('hud.css');

test('settings replay resets the movement origin and restarts the confirmation timer', () => {
  const app = asset('app.js');
  assert.match(app, /function resetTutorial\(\)\{\s*tutorialStep=0;\s*tutorialStart=\{x:world.player.x,y:world.player.y\}/);
  const handler = app.slice(app.indexOf("replay?.addEventListener('click'"),app.indexOf('const syncControls='));
  assert.match(handler, /settings.tutorial=true;saveSettings\(\);\s*resetTutorial\(\);showTutorial\(\)/);
  assert.match(handler, /'已从头开始';\s*clearTimeout\(replayTimer\);\s*replayTimer=setTimeout.*'重看'.*,1600\)/);
});

test('auto buy warns only for an affordable recommendation with room', () => {
  assert.equal(autoBuyNote(false, null).warn, false);
  for (const hero of HEROES) {
    const cheapest = Math.min(...ITEMS.filter(i => hero.build.includes(i.id)).map(i => i.price));
    assert.ok(Number.isFinite(cheapest));
    const p = {heroId:hero.id, gold:cheapest-1, items:[]};
    assert.equal(autoBuyNote(false,p).warn,false);
    p.gold++;
    assert.equal(autoBuyNote(false,p).warn,true);
    assert.equal(autoBuyNote(true,p).warn,false);
    p.items = ITEMS.slice(0,6).map(i => i.id);
    p.gold = 100000;
    assert.equal(autoBuyNote(false,p).warn,false);
  }
});

test('opening tips have separate controls, key caps, emphasis and entry/exit styles', () => {
  const tips = asset('index.html').match(/<aside id="opening-tips"[\s\S]*?<\/aside>/)[0];
  assert.match(tips, /<kbd>右键<\/kbd>/);
  assert.match(tips, /<strong>小兵<\/strong>/);
  assert.match(tips, /id="close-tips"/);
  assert.doesNotMatch(tips, /tutorial/);
  assert.match(css, /@keyframes tips-slide/);
  assert.match(css, /@keyframes tips-out/);
});

test('move rings are non-interactive, elliptical and staggered', () => {
  assert.match(css, /\.sf-hud__ripple\{[^}]*width:62px;height:32px[^}]*pointer-events:none/);
  assert.match(css, /\.sf-hud__ripple::before,\.sf-hud__ripple::after\{[^}]*var\(--col\)[^}]*animation:move-ring \.5s/);
  assert.match(css, /\.sf-hud__ripple::after\{animation-delay:\.1s/);
});

test('replay, auto buy reset, tips lifetime and ground commands in a frozen match', async t => {
  const {browser,skip} = await launch();
  if (!browser) return t.skip(skip);
  const server = await serveDist();
  try {
    const {page,errors} = await openGame(browser,server.url,{query:'?renderer=2d'});
    await startFrozen(page);
    assert.ok(await page.isHidden('#tutorial'));
    await page.click('#close-tips');
    await page.waitForSelector('#opening-tips',{state:'hidden'});
    await page.evaluate(() => {
      const game = window.__starfall;
      game.world.player.x += 4;
      game.world.player.gold = 10000;
      game.hud();
    });
    await page.click('#pause-button');
    await page.click('#setting-autobuy');
    assert.ok(await page.isVisible('#autobuy-note.is-warn'));
    await page.click('#settings-reset');
    assert.equal(await page.locator('#autobuy-note.is-warn').count(),0);
    await page.click('#tutorial-replay');
    assert.equal(await page.textContent('#tutorial-replay'),'已从头开始');
    assert.ok(await page.isChecked('#setting-tutorial'));
    await page.waitForFunction(() => document.querySelector('#tutorial-replay').textContent==='重看');
    await page.click('#settings-done');
    await page.evaluate(() => window.__starfall.hud());
    assert.equal(await page.textContent('#tutorial-steps'),'1/5');
    await page.click('#tutorial-next');
    await page.click('#pause-button');
    await page.click('#tutorial-replay');
    await page.click('#settings-done');
    assert.equal(await page.textContent('#tutorial-steps'),'1/5');
    assert.ok(await page.isHidden('#opening-tips'));
    await startFrozen(page);
    assert.ok(await page.isVisible('#opening-tips'));
    const counts = await page.evaluate(() => {
      const canvas = document.querySelector('#battlefield');
      const issue = (button,pointerType) => {
        canvas.dispatchEvent(new PointerEvent('pointerdown',{button,pointerType,clientX:730,clientY:350}));
        return document.querySelectorAll('.sf-hud__ripple').length;
      };
      return [issue(0,'mouse'),issue(2,'mouse'),issue(0,'touch')];
    });
    assert.deepEqual(counts,[0,1,2]);
    await page.waitForSelector('.sf-hud__ripple',{state:'detached'});
    await page.evaluate(() => window.__starfall.advance(10));
    await page.waitForSelector('#opening-tips',{state:'hidden'});
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
    await server.close();
  }
});
