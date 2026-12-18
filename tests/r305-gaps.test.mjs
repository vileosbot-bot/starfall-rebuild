import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { HEROES } from '../dist/sim.js';
import { decorateSkillIcons, scoreboardCompareModel } from '../dist/hud.js';
import { launch, serveDist, openGame, startFrozen } from './browser-harness.mjs';

const read = file => readFileSync(new URL('../dist/' + file, import.meta.url), 'utf8');
const html = read('index.html'), css = read('hud.css'), hud = read('hud.js');
const flush = () => new Promise(resolve => setImmediate(resolve));

function loader({ deliverFrames = true } = {}) {
  let now = 0, nextFrame = 0, fill;
  const nodes = new Map(), timers = new Map(), frames = new Map(), milestones = [];
  const game = { screen: 'selection' };
  const node = () => ({
    hidden: true, classList: { remove() {}, add() {}, toggle() {} },
    append(child) { this.firstChild = child; },
    replaceChildren(...children) { this.children = children; },
    decode() {
      this.decoding = Promise.withResolvers();
      return this.decoding.promise;
    }
  });
  const find = key => {
    if (!nodes.has(key)) nodes.set(key, node());
    return nodes.get(key);
  };
  find('#loading-track').style = { setProperty(key, value) { assert.equal(key, '--loaded'); fill = value; } };
  Object.defineProperty(find('#loading-progress'), 'value', { set(value) { milestones.push(value); } });
  const ctx = {
    HEROES, document: { createElement: node, defaultView: {
      performance: { now: () => now },
      requestAnimationFrame(fn) {
        const id = ++nextFrame;
        frames.set(id, fn);
        return id;
      },
      cancelAnimationFrame(id) { frames.delete(id); }
    } },
    find, readGame: () => game, portraitURL: String,
    setText(el, value) { el.textContent = value; },
    setTimeout(fn, delay) { timers.set(fn, now + delay); return fn; },
    clearTimeout(fn) { timers.delete(fn); }
  };
  runInNewContext(hud.slice(hud.indexOf("  const loading = find('#loading')"),
    hud.indexOf('  const renderFeedback = installCombatFeedback')), ctx);
  function tick(ms) {
    while (ms > 50) { tick(50); ms -= 50; }
    now += ms;
    for (const [fn, at] of timers) if (at <= now) { timers.delete(fn); fn(); }
    // Native RAF callbacks are one-shot. A callback requested by a RAF
    // joins the next frame, not this batch. Replaying the old middle-witness
    // callback every tick kept replacing r313's post-frame hold timer.
    if (deliverFrames) for (const id of [...frames.keys()]) {
      const callback = frames.get(id);
      frames.delete(id);
      callback?.(now);
    }
    assert.equal(find('#loading-percent').textContent, fill);
    return parseInt(fill);
  }
  function start() { find('#loading').hidden = false; ctx.renderLoading(); }
  function finish() {
    game.screen = 'battle';
    game.world = { player: { heroId: 'mage' }, entities: ['blue','red'].map(team => ({ team, type: 'hero', heroId: 'mage' })) };
    find('#loading').hidden = true;
    ctx.renderLoading();
  }
  function cancel() {
    game.screen = 'selection';
    find('#loading').hidden = true;
    ctx.renderLoading();
  }
  // Preview and battle may use different image nodes. Settle only the
  // portraits mounted in the requested lineup, even when their URLs match.
  function images() {
    return ['#loading-blue', '#loading-red'].flatMap(side =>
      find(side).children.map(card => card.firstChild.decoding));
  }
  return { tick, start, finish, cancel, images, milestones, panel: find('#match-loading'), timers, frames };
}

test('1 · visible readout advances before world creation, during decode and on image failure', async () => {
  assert.match(html, /class="loading-lineup"[\s\S]*id="loading-tip"[\s\S]*id="loading-stage"[\s\S]*id="loading-percent"[\s\S]*id="loading-track"/);
  const h = loader();
  h.start();
  const a = h.tick(40), b = h.tick(40);
  assert.ok(0 < a && a < b && b < 50);
  const preview = h.images();
  h.finish();
  assert.equal(h.images().length, 2);
  preview.forEach(image => image.resolve());
  await flush();
  assert.deepEqual(h.milestones, [0, 50]);
  const waiting = h.tick(500);
  assert.ok(waiting >= 50 && h.tick(200) > waiting);
  h.images()[0].resolve();
  await flush();
  const partial = h.tick(300);
  assert.ok(partial >= 73 && partial < 100);
  h.images()[1].reject(new Error('broken image'));
  await flush();
  assert.equal(h.tick(500), 100);
  assert.deepEqual(h.milestones, [0, 50, 100]);
  // Keep the original 500ms bound on the readout; also verify final cleanup.
  assert.equal(h.tick(2000), 100);
  assert.equal(h.panel.hidden, true);
  assert.equal(h.timers.size + h.frames.size, 0);
});

test('1 · same-task resume, stale callbacks and timeout cannot hide or finish the wrong match', async () => {
  const h = loader();
  h.finish();
  assert.equal(h.panel.hidden, false);
  const stale = h.images();
  h.start();
  stale.forEach(image => image.resolve());
  await flush();
  assert.ok(h.tick(300) < 50);
  h.finish();
  assert.ok(h.tick(2199) < 100);
  h.tick(1);
  await flush();
  assert.equal(h.tick(250), 100);
  h.start();
  assert.ok(h.tick(1400) < 50);
  assert.equal(h.panel.hidden, false);
});

test('1 · cancellation stops scheduled paints and invalidates outstanding decodes', async () => {
  const h = loader();
  h.start();
  h.finish();
  const shown = h.tick(100);
  h.cancel();
  h.images().forEach(image => image.resolve());
  await flush();
  assert.equal(h.tick(3000), shown);
  assert.equal(h.panel.hidden, true);
  assert.deepEqual(h.milestones, [0, 50]);
  assert.equal(h.timers.size + h.frames.size, 0);
});

for (const outcome of ['decode rejection', 'portrait timeout']) {
  test(`1 · ${outcome} reaches 100 and hides by the native-ready deadline without any RAF`, async () => {
    const h = loader({ deliverFrames: false });
    h.start();
    assert.ok(h.tick(80) > 0);
    h.finish();
    const middle = h.tick(300);
    assert.ok(middle > 0 && middle < 100);
    let seenMiddle = middle >= 50;
    if (outcome === 'decode rejection') {
      h.images()[0].resolve();
      h.images()[1].reject(new Error('broken image'));
      await flush();
    } else {
      const pending = h.tick(1899);
      assert.ok(pending >= 50 && pending < 100);
      seenMiddle = true;
      assert.deepEqual(h.milestones, [0, 50]);
      assert.ok(h.tick(1) < 100);
      await flush();
    }
    assert.deepEqual(h.milestones, [0, 50, 100]);
    assert.equal(h.panel.hidden, false);
    // The independent deadline is 2500ms from native 100, not another
    // open-ended wait on the artificial RAF. Sample closure and completion.
    let elapsed = 0, value = h.tick(0), previous = value, visibleFull = false;
    seenMiddle ||= value >= 50 && value < 100;
    while (!h.panel.hidden && elapsed < 2500) {
      value = h.tick(50);
      assert.ok(value >= previous, `${previous} -> ${value}`);
      previous = value;
      seenMiddle ||= !h.panel.hidden && value >= 50 && value < 100;
      visibleFull ||= !h.panel.hidden && value === 100;
      elapsed += 50;
    }
    assert.equal(seenMiddle && visibleFull, true);
    assert.equal(value, 100);
    assert.equal(h.panel.hidden, true);
    assert.equal(h.timers.size + h.frames.size, 0);
    assert.deepEqual(h.milestones, [0, 50, 100]);
  });
}

test('7 · live hero damage uses one cross-team maximum, independent of gold and minions', () => {
  const entities = [
    { type: 'hero', team: 'blue', heroDamage: 250.4, goldEarned: 800 },
    { type: 'hero', team: 'red', heroDamage: 1000, goldEarned: 400 },
    { type: 'minion', team: 'blue', heroDamage: 5000 }
  ];
  const { blue, red } = scoreboardCompareModel({ entities }).heroes;
  assert.deepEqual([blue[0].damage, blue[0].damagePercent, red[0].damagePercent], [250, 25, 100]);
  assert.deepEqual([blue[0].percent, red[0].percent], [100, 50]);
  assert.equal(scoreboardCompareModel({ entities: [{type:'hero', team:'red'}] }).heroes.red[0].damagePercent, 0);
  assert.match(css, /#modal:is\(\.scoreboard-modal,\.result-modal\)\{\s*background:linear-gradient\(125deg,rgba\(10,26,46,\.72\)/);
  assert.match(css, /\.score-table td\.sb-damage\{grid-area:2\/4\/3\/6/);
  assert.equal(new Set([...css.matchAll(/#overlay #modal\.result-modal \.result-table \.result-meter:nth-child\(\d\)\{--bar:(#\w+)/g)].map(m => m[1])).size, 3);
});

test('8 · every hero has four distinct selection icons and matching combat paths', () => {
  const icons = new Set();
  function render(id, field, slots) {
    const buttons = slots.map(slot => {
      const svg = {};
      return { dataset: { [field]: String(slot) }, querySelector: () => svg, svg };
    });
    decorateSkillIcons({ querySelectorAll: () => buttons }, id);
    return buttons.map(b => b.svg.innerHTML);
  }
  for (const hero of HEROES) {
    const selected = render(hero.id, 'detailSkill', [0,1,2,'passive']);
    assert.deepEqual(render(hero.id, 'skill', [0,1,2]), selected.slice(0,3));
    for (const path of selected) {
      assert.match(path, /^<path d="M/);
      icons.add(path);
    }
  }
  assert.equal(icons.size, HEROES.length * 4);
  assert.match(html, /id="attack-button"[\s\S]*?fill="#59d8ee"/);
  assert.match(css, /#hero-card #inventory\{[^}]*repeat\(3,minmax\(0,1fr\)\)[^}]*place-items:center/);
});

test('7/8 · browser checks selection refresh, damage cells and six aligned item centres', async t => {
  const { browser, skip } = await launch();
  if (!browser) return t.skip(skip);
  const server = await serveDist();
  try {
    const { page, errors } = await openGame(browser, server.url, { query: '?renderer=2d' });
    await page.evaluate(() => Object.defineProperty(document,'fullscreenEnabled',{configurable:true,value:false}));
    await page.click('#start');
    for (const hero of HEROES) {
      await page.click('[data-hero="' + hero.id + '"]');
      const paths = await page.locator('[data-detail-skill] svg path').evaluateAll(nodes => nodes.map(n => n.getAttribute('d')));
      assert.equal(new Set(paths).size, 4);
    }
    await startFrozen(page);
    await page.evaluate(() => {
      const game = window.__starfall;
      game.world.player.items = ['sage_codex', 'boots', 'guardian_plate', 'astral_staff', 'thorn_mail', 'winter_scepter'];
      game.hud();
    });
    for (const [width, height] of [[844,390],[390,844],[320,880]]) {
      await page.setViewportSize({width, height});
      const slots = await page.locator('#inventory button').evaluateAll(buttons => buttons.map(b => {
        const slot = b.getBoundingClientRect(), icon = b.querySelector('svg').getBoundingClientRect();
        return [slot.x, slot.y, Math.abs(slot.left + slot.right - icon.left - icon.right),
          Math.abs(slot.top + slot.bottom - icon.top - icon.bottom), icon.width];
      }));
      assert.equal(slots.length, 6);
      assert.equal(new Set(slots.map(s => s[0])).size, 3);
      assert.equal(new Set(slots.map(s => s[1])).size, 2);
      assert.ok(slots.every(([, , dx, dy, size]) => dx <= 1 && dy <= 1 && size > 0));
    }
    await page.locator('#match-loading').waitFor({ state: 'hidden' });
    await page.keyboard.down('Tab');
    await page.waitForSelector('.score-table td.sb-damage');
    assert.equal(await page.locator('.score-table td.sb-damage').count(), 10);
    await page.keyboard.up('Tab');
    await page.evaluate(() => {
      window.__starfall.world.winner = 'blue';
      window.__starfall.advance(.1, 1.5);
    });
    await page.waitForSelector('#modal.result-modal');
    for (const [width, height] of [[320,880],[844,390]]) {
      await page.setViewportSize({width, height});
      const metrics = await page.locator('.result-table tbody tr').first().evaluate(row =>
        [...row.querySelectorAll('.result-meter')].map(cell => ({
          color: getComputedStyle(cell).color, width: cell.getBoundingClientRect().width
        })));
      assert.equal(new Set(metrics.map(m => m.color)).size, 3);
      assert.ok(metrics.every(m => m.width > 50));
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await server.close(); }
});
