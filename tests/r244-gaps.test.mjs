import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = name => readFileSync(new URL('../dist/' + name, import.meta.url), 'utf8');
const html = read('index.html'), css = read('hud.css');
const adapter = html.match(/<script id="r244-hud-presentation">([\s\S]*?)<\/script>/)?.[1];

function fixture() {
  const nodes = new Map(), observers = [];
  function node(id, value = '') {
    let text = value;
    const attrs = new Map(), children = new Map(), classes = new Set();
    const el = {
      hidden: false, title: '', writes: 0,
      get textContent() { return text; },
      set textContent(value) { text = String(value); this.writes++; },
      classList: { toggle(name, on) { if (on) classes.add(name); else classes.delete(name); }, contains: name => classes.has(name) },
      getAttribute: name => attrs.get(name) ?? null,
      setAttribute: (name, value) => attrs.set(name, String(value)),
      querySelector: selector => children.get(selector) ?? null,
      children,
    };
    nodes.set(id, el);
    return el;
  }
  const battle = node('#battle'), clock = node('#match-time', '00:00'), wave = node('#wave-time', '10秒');
  const blue = node('#blue-towers'), red = node('#red-towers');
  blue.children.set('small', node('blue-num', '0')); red.children.set('small', node('red-num', '0'));
  const objective = node('#objective'), objectiveText = node('#objective-text', '回到上路');
  const tutorial = node('#tutorial'), steps = node('#tutorial-steps', '1/6');
  node('#tutorial-title', '移动'); node('#tutorial-text', '向目标前进');
  const count = node('#tutorial-count', '1/3'); count.hidden = true;
  const buy = node('#hud-autobuy'), quick = node('#quick-buy');
  quick.hidden = true;
  buy.children.set('strong', node('buy-name', '神速之靴'));
  buy.children.set('span', node('buy-label', '推荐 · ◈ 250'));
  const objectiveStatus = node('#objective-status'), tutorialStatus = node('#tutorial-status'), buyStatus = node('#autobuy-status');
  const world = { nextWaveIn: 10, player: { team: 'blue' }, entities: [], winner: null };
  const window = { __starfall: { world, screen: 'battle' } };
  class MutationObserver {
    constructor(cb) { this.cb = cb; this.targets = new Map(); observers.push(this); }
    observe(target, options) { this.targets.set(target, options); }
  }
  assert.ok(adapter, 'r244 adapter script exists in index.html');
  runInNewContext(adapter, { document: { querySelector: selector => nodes.get(selector) ?? null }, window, MutationObserver });
  const publish = target => {
    for (const observer of observers) if (observer.targets.has(target)) observer.cb();
  };
  function publishHUD(remaining) {
    world.nextWaveIn = remaining;
    // Same publication ordering as updateHUD(): clock + wave + other nodes, then observer delivery.
    clock.textContent = '00:07';
    wave.textContent = `${Math.max(0, Math.ceil(remaining - 1e-6))}秒`;
    publish(clock);
  }
  return { nodes, world, window, battle, clock, wave, blue, red, objective, objectiveText, tutorial, steps, count, buy, quick,
    objectiveStatus, tutorialStatus, buyStatus, publish, publishHUD };
}

test('GAP-167 countdown cue is inclusive at 3 seconds and switches zero to 出兵', () => {
  const f = fixture();
  for (const [remaining, label, soon] of [[10, '10秒', false], [3.01, '4秒', false], [3, '3秒', true], [.01, '1秒', true], [0, '出兵', true], [30, '30秒', false]]) {
    f.publishHUD(remaining);
    assert.equal(f.wave.textContent, label);
    assert.equal(f.wave.classList.contains('is-soon'), soon);
  }
  assert.match(css, /\.sb-wave\.is-soon\{[^}]*color:#ffe9ad[^}]*border-color:rgba\(255,184,77,\.85\)/);
});

test('GAP-168 scorebar uses live destroyed opposing towers, excludes other entities, resets on a new match', () => {
  const f = fixture();
  f.world.entities = [
    { type: 'tower', team: 'red', alive: false }, { type: 'tower', team: 'red', alive: false },
    { type: 'tower', team: 'blue', alive: false }, { type: 'tower', team: 'blue', alive: true },
    { type: 'core', team: 'red', alive: false }, { type: 'tower', team: 'neutral', alive: false },
  ];
  f.publish(f.clock);
  assert.equal(f.blue.querySelector('small').textContent, '2');
  assert.equal(f.red.querySelector('small').textContent, '1');
  assert.equal(f.blue.title, '我方已推掉的塔');
  assert.equal(f.red.getAttribute('aria-label'), '敌方已推掉的塔 1');
  f.world.player.team = 'red'; f.publish(f.clock);
  assert.equal(f.blue.getAttribute('aria-label'), '敌方已推掉的塔 2');
  assert.equal(f.red.title, '我方已推掉的塔');
  f.window.__starfall.world = { ...f.world, entities: [], player: { team: 'blue' } };
  f.publish(f.clock);
  assert.equal(f.blue.querySelector('small').textContent, '0');
  assert.equal(f.red.querySelector('small').textContent, '0');
  assert.match(html, /<span>蓝<\/span><i class="sb-towers" id="blue-towers"[^>]*>[\s\S]*?<\/i><b id="blue-score">/);
  assert.match(html, /<b id="red-score">0<\/b><i class="sb-towers" id="red-towers"[^>]*>[\s\S]*?<\/i><span>红<\/span>/);
  assert.match(css, /@media\(orientation:landscape\) and \(max-width:700px\)\{\.sb-towers\{display:none\}\}/);
});

test('GAP-181 world filter has original target and 600ms transition, with reduced-motion override', () => {
  assert.match(css, /#battlefield,\.battle-overlay\{transition:filter \.6s linear\}/);
  assert.match(css, /\.battle\.player-dead #battlefield,\.battle\.player-dead \.battle-overlay\{filter:grayscale\(\.92\) brightness\(\.82\)\}/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{#battlefield,\.battle-overlay\{transition:none\}\}/);
});

test('GAP-182 loading VS halo and desktop card ratio retain compact overrides', () => {
  assert.match(css, /\.loading-lineup li\{[^}]*aspect-ratio:10 \/ 19\.5/);
  assert.match(css, /\.loading-vs::before\{[^}]*border-radius:50%[^}]*pointer-events:none[^}]*animation:r244-vs-pulse 2\.4s/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{\.loading-vs::before\{animation:none\}\}/);
  assert.match(css, /@media \(max-height:480px\) and \(orientation:landscape\)\{[\s\S]*?\.loading-lineup li\{aspect-ratio:10 \/ 13\}/);
  assert.match(css, /#match-loading \.loading-lineup li\{aspect-ratio:10 \/ 11\}/);
});

test('GAP-183 tip reserves space and percentage grows without replacing compact progress layout', () => {
  assert.match(css, /#loading-tip\{[^}]*min-height:3em/);
  assert.match(css, /\.loading-meter b\{[^}]*font-size:clamp\(16px,3vw,26px\)[^}]*color:#ffdf91/);
  assert.match(css, /@media \(max-height:480px\) and \(orientation:landscape\)\{[\s\S]*?#loading-tip\{[^}]*min-height:2em/);
  assert.match(css, /\.loading-meter b\{font-size:clamp\(14px,2\.2vw,18px\)\}/);
});

test('GAP-557 separate polite statuses only publish distinct visible messages and reset on hide/end', () => {
  const f = fixture();
  for (const id of ['objective-status', 'tutorial-status', 'autobuy-status']) {
    assert.match(html, new RegExp(`id="${id}"[^>]*role="status"[^>]*aria-live="polite"[^>]*aria-atomic="true"`));
  }
  assert.match(css, /\.r244-status\{[^}]*position:absolute[^}]*clip-path:inset\(50%\)[^}]*pointer-events:none/);
  assert.equal(f.objectiveStatus.textContent, '当前目标：回到上路');
  assert.equal(f.tutorialStatus.textContent, '1/6 · 移动 · 向目标前进');
  assert.equal(f.buyStatus.textContent, '神速之靴 · 推荐 · ◈ 250');
  const initial = [f.objectiveStatus.writes, f.tutorialStatus.writes, f.buyStatus.writes];
  for (let i = 0; i < 8; i++) f.publish(f.clock);
  assert.deepEqual([f.objectiveStatus.writes, f.tutorialStatus.writes, f.buyStatus.writes], initial);
  f.objectiveText.textContent = '跟着小兵'; f.publish(f.objective);
  assert.equal(f.objectiveStatus.textContent, '当前目标：跟着小兵');
  f.objective.hidden = true; f.publish(f.objective); assert.equal(f.objectiveStatus.textContent, '');
  f.count.hidden = false; f.publish(f.tutorial); assert.match(f.tutorialStatus.textContent, /1\/3$/);
  f.tutorial.hidden = true; f.publish(f.tutorial); assert.equal(f.tutorialStatus.textContent, '');
  f.quick.hidden = false; f.publish(f.quick); assert.equal(f.buyStatus.textContent, '');
  f.quick.hidden = true; f.publish(f.quick); assert.match(f.buyStatus.textContent, /250$/);
  f.buy.hidden = true; f.publish(f.buy); assert.equal(f.buyStatus.textContent, '');
  f.buy.hidden = false; f.objective.hidden = false; f.tutorial.hidden = false; f.publish(f.clock);
  f.world.winner = 'blue'; f.publish(f.clock);
  for (const region of [f.objectiveStatus, f.tutorialStatus, f.buyStatus]) assert.equal(region.textContent, '');
  f.world.winner = null; f.publish(f.clock); f.battle.hidden = true; f.publish(f.battle);
  for (const region of [f.objectiveStatus, f.tutorialStatus, f.buyStatus]) assert.equal(region.textContent, '');
});

// Real-browser integration in the repository, using its existing harness (2D isolates HUD geometry).
test('r244 browser: real HUD publication, scorebar visibility, loading layout and death filter', { timeout: 120000 }, async t => {
  const { launch, serveDist, openGame, startFrozen } = await import('./browser-harness.mjs');
  const { browser, skip } = await launch();
  if (!browser) return t.skip(skip);
  const server = await serveDist();
  try {
    for (const [width, height, ratio] of [[1280, 720, '10 / 19.5'], [844, 390, '10 / 13'], [640, 320, '10 / 13'], [390, 844, '10 / 11']]) {
      const tag = `${width}x${height}`;
      const { context, page, errors } = await openGame(browser, server.url, { width, height, touch: width < 1000, query: '?renderer=2d' });
      try {
        await startFrozen(page);
        await page.locator('#match-loading').waitFor({ state: 'hidden' });
        await page.evaluate(() => {
          const s = window.__starfall, w = s.world;
          w.nextWaveIn = 3;
          w.entities.filter(u => u.type === 'tower' && u.team === 'red' && u.tier === 1).slice(0, 2).forEach(u => { u.alive = false; });
          w.entities.find(u => u.type === 'tower' && u.team === 'blue' && u.tier === 1).alive = false;
          s.hud();
        });
        await page.waitForFunction(() => document.querySelector('#wave-time').classList.contains('is-soon') && document.querySelector('#blue-towers small').textContent === '2');
        const score = await page.evaluate(() => {
          const find = id => document.querySelector(id);
          const rect = id => { const {left,right,top,bottom} = find(id).getBoundingClientRect(); return {left,right,top,bottom}; };
          return { red: find('#red-towers small').textContent, wave: find('#wave-time').textContent,
            show: getComputedStyle(find('#blue-towers')).display !== 'none',
            objective: find('#objective-status').textContent, objectiveText: find('#objective-text').textContent,
            buttonTag: find('#hud-autobuy').tagName, buttonRole: find('#hud-autobuy').getAttribute('role'),
            box: rect('#scorebar'), mini: rect('#minimap'), actions: rect('.hud-top-right') };
        });
        assert.equal(score.red, '1', tag);
        assert.equal(score.wave, '3秒', tag);
        assert.equal(score.show, !(width <= 700 && width > height), tag);
        assert.equal(score.objective, `当前目标：${score.objectiveText}`, tag);
        assert.equal(score.buttonTag, 'BUTTON'); assert.notEqual(score.buttonRole, 'status');
        const apart = (a,b) => a.right <= b.left+1 || b.right <= a.left+1 || a.bottom <= b.top+1 || b.bottom <= a.top+1;
        assert.ok(score.box.left >= 0 && score.box.right <= width && apart(score.box, score.mini) && apart(score.box, score.actions), `${tag}: scorebar clear ${JSON.stringify(score)}`);
        await page.evaluate(() => { const s = window.__starfall; s.world.nextWaveIn = 0; s.hud(); });
        await page.waitForFunction(() => document.querySelector('#wave-time').textContent === '出兵');
        await page.evaluate(() => { const s = window.__starfall; s.world.nextWaveIn = 30; s.hud(); });
        await page.waitForFunction(() => document.querySelector('#wave-time').textContent === '30秒' && !document.querySelector('#wave-time').classList.contains('is-soon'));
        // The real load has completed; reopen its already populated DOM only to measure layout.
        const loading = await page.evaluate(() => {
          const panel = document.querySelector('#match-loading'); panel.hidden = false;
          const r = panel.getBoundingClientRect(), style = selector => getComputedStyle(document.querySelector(selector));
          const result = { ratio: style('.loading-lineup li').aspectRatio, pulse: getComputedStyle(document.querySelector('.loading-vs'), '::before').animationDuration,
            passive: style('#match-loading').pointerEvents, progress: document.querySelector('#loading-progress').value,
            count: document.querySelectorAll('.loading-lineup li').length,
            fit: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight };
          panel.hidden = true; return result;
        });
        assert.deepEqual(loading, { ratio, pulse: '2.4s', passive: 'none', progress: 100, count: 10, fit: true }, tag);
        if (width === 1280) {
          // updateHUD runs even while simulation is frozen. Drive its source of
          // truth, not a transient DOM class that the next HUD tick removes.
          const aliveState = await page.evaluate(() => {
            const s = window.__starfall, p = s.world.player;
            const saved = { alive: p.alive, hp: p.hp, respawnTimer: p.respawnTimer };
            Object.assign(p, { alive: false, hp: 0, respawnTimer: 10 });
            s.hud();
            return saved;
          });
          assert.equal(await page.locator('#battle').getAttribute('data-player-alive'), 'false');
          await page.waitForFunction(() => getComputedStyle(document.querySelector('#battlefield')).filter === 'grayscale(0.92) brightness(0.82)');
          assert.equal(await page.locator('#battlefield').evaluate(el => getComputedStyle(el).transitionDuration), '0.6s');
          assert.equal(await page.locator('#hud').evaluate(el => getComputedStyle(el).filter), 'none');
          await page.evaluate(saved => {
            const s = window.__starfall;
            Object.assign(s.world.player, saved);
            s.hud();
          }, aliveState);
          assert.equal(await page.locator('#battle').getAttribute('data-player-alive'), 'true');
          await page.waitForFunction(() => getComputedStyle(document.querySelector('#battlefield')).filter === 'none');
        }
        assert.deepEqual(errors, [], tag);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); await server.close(); }
});
