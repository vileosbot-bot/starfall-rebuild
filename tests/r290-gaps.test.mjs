import test from 'node:test';
import { normalizeScreenOrientation } from '../dist/display.js';
import { HEROES, World } from '../dist/sim.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = name => readFileSync(new URL('../dist/' + name, import.meta.url), 'utf8');
const app = read('app.js'), hud = read('hud.js'), css = read('hud.css');
function section(source, start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `${start} -> ${end}`);
  return source.slice(a, b);
}
function fakeNode() {
  const classes = new Set();
  return { hidden: true, value: '', textContent: '', innerHTML: '', children: [], handlers: {},
    classList: { add: x => classes.add(x), remove: x => classes.delete(x), contains: x => classes.has(x),
      toggle(x, on) { if (on) classes.add(x); else classes.delete(x); } },
    addEventListener(type, cb) { this.handlers[type] = cb; },
    querySelector(selector) { return this.children.find(el => '.' + el.className === selector); },
    prepend(node) { this.children.unshift(node); },
    append(...nodes) { this.children.push(...nodes); this.firstChild = this.children[0]; },
    replaceChildren(...nodes) { this.children = nodes; this.firstChild = nodes[0]; },
    setAttribute() {}, decode: () => Promise.resolve()
  };
}
function nodes() {
  const map = new Map();
  return key => { if (!map.has(key)) map.set(key, fakeNode()); return map.get(key); };
}

test('GAP-445: settings have the three original groups, retain the 11 controls and add screen orientation', () => {
  const $ = nodes(), writes = [], orientationWrites = [], commands = [];
  const settings = { masterVolume: .8, sfxVolume: .9, musicVolume: .5, music: true,
    muted: false, quality: 'high', showFps: false, cameraShake: true,
    autoBuy: true, tutorial: true, objectiveHints: true };
  const ctx = { $, settings, DEFAULT_SETTINGS: { ...settings }, screen: 'battle',
    world: { player: {}, command: c => commands.push(c) }, clickSound() {},
    document: { createElement: fakeNode }, autoBuyNote: enabled => ({ text: String(enabled), warn: !enabled }),
    showModal(type, body, options) { assert.equal(type, 'settings'); assert.equal(options.pause, true); $('#modal').innerHTML = body; },
    setDisplayQuality(q) { settings.quality = q; }, saveSettings() { writes.push({ ...settings }); },
    normalizeScreenOrientation, ORIENTATION_KEY:'sf-rebuild-orientation',
    storage:{write(key,value){orientationWrites.push([key,value]);}},
    clamp: (x, a, b) => Math.max(a, Math.min(b, x)), audio: { unlock() {}, play() {} },
    closeModal() {}, setTimeout, clearTimeout
  };
  runInNewContext(section(app, 'const DISPLAY_QUALITY_HINTS', 'function showQuit('), ctx);
  ctx.openSettings();
  const groups = [...$('#modal').innerHTML.matchAll(/<section class="setting-section" aria-labelledby="([^"]+)"><h3 id="\1">([^<]+)<\/h3>([\s\S]*?)<\/section>/g)];
  assert.deepEqual(groups.map(m => m[2]), ['对战辅助', '画面', '声音']);
  assert.deepEqual(groups.map(m => [...m[3].matchAll(/<strong>([^<]+)<\/strong>/g)].map(row => row[1])), [
    ['推荐出装', '当前目标提示', '新手引导'],
    // Keep the established display controls in order. Orientation follows
    // camera shake so the 1280x720 settings body does not clip that row.
    ['画面质量', '显示帧率', '镜头震动', '屏幕方向'],
    ['主音量', '音效', '音乐', '背景音乐', '静音']
  ]);
  assert.equal(($('#modal').innerHTML.match(/class="setting-row"/g) || []).length, 12);
  assert.doesNotMatch($('#modal').innerHTML, /战场视角|setting-camera-distance|camera-segments/);
  assert.match(groups[0][3], /id="tutorial-replay"/);
  $('#setting-autobuy').handlers.change({ target: { checked: false } });
  assert.equal(settings.autoBuy, false);
  assert.equal(commands.at(-1).type, 'autoBuy'); assert.equal(commands.at(-1).enabled, false);
  assert.equal($('#autobuy-note').textContent, 'false');
  $('#setting-quality').handlers.change({ target: { value: 'low' } });
  assert.equal(settings.quality, 'low'); assert.match($('#setting-quality-note').textContent, /关闭抗锯齿/);
  $('#setting-volume').handlers.input({ target: { value: '35' } });
  assert.equal(settings.masterVolume, .35); assert.equal($('#setting-volume-val').textContent, '35');
  $('#setting-screen-orientation').handlers.change({ target:{value:'portrait'} });
  assert.equal(settings.screenOrientation,'portrait');
  assert.deepEqual(orientationWrites,[['sf-rebuild-orientation','portrait']]);
  $('#settings-reset').handlers.click();
  assert.equal(settings.screenOrientation,'landscape');
  assert.equal($('#setting-screen-orientation').value,'landscape');
  assert.deepEqual(orientationWrites.at(-1),['sf-rebuild-orientation','landscape']);
  assert.equal(settings.masterVolume, .8); assert.equal(settings.autoBuy, true);
  assert.equal(settings.quality, 'low', 'reset keeps the existing quality policy');
  assert.ok(writes.length >= 3);
  assert.match(css, /\.settings-modal \.setting-section h3\{[^}]*border-bottom:/);
});

test('GAP-447: all three help tabs pair a decorative diagram with a numbered, complete list', () => {
  const $ = nodes(), buttons = ['keys','touch','win'].map(help => ({ ...fakeNode(), dataset: { help } }));
  const ctx = { $, $$: () => buttons, screen: 'battle', clickSound() {}, escape: String,
    showModal(type, body, options) { assert.equal(type, 'help'); assert.equal(options.pause, true); $('#modal').innerHTML = body; } };
  runInNewContext(section(app, 'function openHelp(', 'function openJournal('), ctx);
  ctx.openHelp();
  for (const [tab, count, expected] of [
    ['keys', 10, ['W A S D', '右键', 'Space', 'Q / E / R', 'F / G / B', 'P', 'Tab', 'C', 'V', 'Esc']],
    ['touch', 7, ['左侧摇杆', '攻击键', '技能键', '闪现 / 疗伤 / 回城', '小地图', '商店 / 金币', '右上角暂停']],
    ['win', 3, ['跟随兵线，获得成长', '推塔需要一步一步', '攻破高地，摧毁水晶']]
  ]) {
    buttons.find(x => x.dataset.help === tab).handlers.click();
    const markup = $('#help-content').innerHTML;
    assert.match(markup, new RegExp(`class="help-figure help-${tab}" aria-hidden="true"`));
    assert.match(markup, /<div class="help-layout">[\s\S]*<\/figure><ol class="help-(?:steps|objectives)">/);
    assert.equal((markup.match(/<li(?:\s|>)/g) || []).length, count);
    for (const text of expected) assert.ok(markup.includes(text), `${tab}: ${text}`);
    assert.match($('#modal').innerHTML, new RegExp(`data-help="${tab}" class="active"`));
  }
  ctx.openHelp('unknown'); assert.match($('#help-content').innerHTML, /help-figure help-keys/);
  assert.match(css, /\.help-layout\{[^}]*grid-template-columns:minmax\(0,1fr\) minmax\(0,1\.65fr\)/);
  assert.match(css, /@media\(max-width:540px\)\{\.help-layout\{grid-template-columns:minmax\(0,1fr\)/);
});

test('GAP-165: team and clock decoration is trapezoidal, translucent and does not clip the wave badge', () => {
  const block = css.slice(css.indexOf('/* r290:'));
  const rule = selector => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = block.match(new RegExp(`${escaped}\\{([^}]+)\\}`));
    assert.ok(m, selector); return m[1];
  };
  const bar = rule('.scorebar'), bg = rule('.scorebar::before'), clock = rule('.scorebar .sb-clock::before');
  assert.match(bar, /border-radius:0/); assert.doesNotMatch(bar, /clip-path|overflow:hidden/);
  assert.match(bg, /clip-path:polygon\(0 0,100% 0,94% 100%,6% 100%\)/);
  assert.match(bg, /linear-gradient\(90deg,rgba\(20,81,152,\.64\)[\s\S]*rgba\(151,40,41,\.64\)/);
  assert.match(clock, /inset:-1px 0 calc\(-1 \* var\(--score-drop\)\)/);
  assert.match(clock, /clip-path:polygon\(0 0,100% 0,90% 100%,10% 100%\)/);
  for (const decoration of [bg, clock]) {
    assert.match(decoration, /pointer-events:none/);
    const alphas = [...decoration.matchAll(/rgba\(\d+,\d+,\d+,(\d*\.\d+)\)/g)].map(m => +m[1]);
    assert.ok(alphas.length >= 2 && alphas.every(a => a <= .72));
  }
  assert.match(block, /min-width:min\(calc\(356 \* var\(--u\)\),31vw\);min-height:calc\(40 \* var\(--u\)\)/);
  assert.match(block, /minmax\(max-content,calc\(104 \* var\(--u\)\)\)/);
  assert.match(rule('.scorebar .sb-wave'), /z-index:1/);
});

function loadingHarness() {
  const find = nodes(), timers = new Map(); let now = 0, seq = 0;
  const game = { world: null, screen: 'selection' };
  const ctx = { HEROES, find, readGame: () => game, portraitURL: id => id, document: { createElement: fakeNode },
    setText: (node, value) => { node.textContent = value; },
    setTimeout(fn, delay) { const id = ++seq; timers.set(id, { fn, at: now + delay }); return id; },
    clearTimeout(id) { timers.delete(id); } };
  runInNewContext(section(hud, "  const loading = find('#loading')", '  const renderFeedback = installCombatFeedback'), ctx);
  const tick = ms => {
    const end = now + ms;
    for (;;) {
      const next = [...timers.entries()].sort((a,b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      timers.delete(next[0]); now = next[1].at; next[1].fn();
    }
    now = end;
  };
  const loading = find('#loading'), panel = find('#match-loading'), progress = find('#loading-progress');
  const start = () => { loading.hidden = false; ctx.renderLoading(); };
  const finish = async () => {
    game.world = { player: { heroId: 'assassin', lane: 'jungle' }, options: { difficulty: 'easy' }, entities: [
      { type: 'hero', team: 'blue', name: '荆轲', heroId: 'assassin', isPlayer: true },
      { type: 'hero', team: 'red', name: 'red', heroId: 'tank' }
    ] }; game.screen = 'battle'; loading.hidden = true; ctx.renderLoading();
    assert.equal(progress.value, 50);
    assert.equal(find('#loading-stage').textContent, '点亮星辉与光影…');
    assert.equal(find('#loading-percent').textContent, '50%');
    assert.equal(find('#loading-hero').textContent, '荆轲 · 刺客');
    assert.equal(find('#loading-difficulty').textContent, '简单');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(progress.value, 100);
  };
  return { ctx, find, game, panel, progress, loading, tick, start, finish };
}
test('r331 selected hero and both teams are populated before world creation', () => {
  const h = loadingHarness();
  const html = read('index.html');
  assert.match(html, /<h2>星陨高原<\/h2>/);
  assert.match(html, /id="loading-subtitle">5v5 对战.*你的英雄：.*id="loading-hero".*对手难度：.*id="loading-difficulty"/);
  h.find('[data-difficulty][aria-checked="true"]').dataset = { difficulty: 'hard' };
  h.find('#roster [aria-selected="true"]').dataset = { hero: 'mage' };
  h.start();
  assert.equal(h.game.world, null);
  assert.equal(h.find('#loading-hero').textContent, '王昭君 · 法师');
  assert.equal(h.find('#loading-difficulty').textContent, '困难');
  assert.equal(h.find('#loading-enemy').textContent, '困难');
  assert.equal(h.find('#loading-stage').textContent, '汇聚星辰…');
  assert.equal(h.find('#loading-percent').textContent, '0%');
  assert.equal(h.panel.hidden, false);
  const expected = [...HEROES].sort((a,b) => Number(b.id === 'mage') - Number(a.id === 'mage'));
  for (const side of ['blue','red']) {
    const cards = h.find('#loading-'+side).children;
    assert.deepEqual(cards.map(card => card.firstChild.src), expected.map(hero => hero.id));
    assert.equal(cards.length, 5);
    const lanes = { top: '上路', mid: '中路', bot: '下路', jungle: '打野' };
    cards.forEach((card, i) => {
      const hero = expected[i];
      assert.deepEqual(card.children.slice(1).map(el => el.textContent),
        [side === 'blue' && i === 0 ? '你' : 'AI', hero.role, hero.name, hero.title, lanes[hero.lane]]);
    });
    assert.deepEqual(cards.map(card => card.classList.contains('is-player')), expected.map(hero => side === 'blue' && hero.id === 'mage'));
  }
});

test('r333 matching World keeps the preview portraits and updates difficulty through completion', async () => {
  const h = loadingHarness();
  h.find('#roster [aria-selected="true"]').dataset = { hero: 'assassin' };
  h.start();
  assert.equal(h.find('#loading-difficulty').textContent, '普通');
  const cards = () => ['blue','red'].flatMap(side => h.find('#loading-' + side).children);
  const preview = cards();
  h.game.world = new World({ heroId: 'assassin', difficulty: 'hard' });
  h.game.screen = 'battle';
  h.loading.hidden = true;
  h.ctx.renderLoading();
  assert.equal(cards().length, 10);
  cards().forEach((card, i) => assert.equal(card.firstChild, preview[i].firstChild));
  assert.equal(h.find('#loading-hero').textContent, '荆轲 · 刺客');
  assert.equal(h.find('#loading-enemy').textContent, '困难');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.find('#loading-stage').textContent, '准备就绪');
  assert.equal(h.find('#loading-percent').textContent, '100%');
});

test('GAP-184: real loading panel retains 0/50/100 milestones, then fades for exactly 400ms', async () => {
  const h = loadingHarness(); h.start();
  assert.equal(h.panel.hidden, false); assert.equal(h.progress.value, 0);
  await h.finish();
  assert.equal(h.find('#loading-blue').children.length, 1);
  assert.equal(h.find('#loading-red').children.length, 1);
  h.tick(1349); assert.equal(h.panel.classList.contains('is-closing'), false);
  h.tick(1); assert.equal(h.panel.classList.contains('is-closing'), true);
  h.tick(399); assert.equal(h.panel.hidden, false);
  h.tick(1); assert.equal(h.panel.hidden, true); assert.equal(h.panel.classList.contains('is-closing'), false);
  assert.match(css, /#match-loading\.is-closing\{animation:r290-loading-fade \.4s ease-out both;pointer-events:auto\}/);
  assert.match(css, /@keyframes r290-loading-fade\{from\{opacity:1\}to\{opacity:0\}\}/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{#match-loading\.is-closing\{animation:none;opacity:0\}\}/);
});
test('GAP-184: a new loading cycle cancels a stale fade; failed/aborted load hides and resets', async () => {
  const h = loadingHarness(); h.start(); await h.finish(); h.tick(1350);
  assert.equal(h.panel.classList.contains('is-closing'), true);
  h.start(); assert.equal(h.panel.classList.contains('is-closing'), false);
  h.tick(400); assert.equal(h.panel.hidden, false); assert.equal(h.progress.value, 0);
  h.game.screen = 'selection'; h.loading.hidden = true; h.ctx.renderLoading();
  assert.equal(h.panel.hidden, true); assert.equal(h.panel.classList.contains('is-closing'), false);
  h.start(); await h.finish(); h.tick(1350); h.ctx.hideLoadingPanel();
  assert.equal(h.panel.hidden, true); assert.equal(h.panel.classList.contains('is-closing'), false);
  h.start(); h.tick(400); assert.equal(h.panel.hidden, false);
  assert.match(hud, /if \(battle\.hidden && loading\.hidden\) \{\s*\+\+loadId;\s*hideLoadingPanel\(\);/);
});

test('GAP-442: home guide has a custom golden checked state without replacing the native checkbox contract', () => {
  const block = css.slice(css.indexOf('/* GAP-442 (orig-ref @1542411)'));
  assert.match(block, /\.tutorial-toggle input#tutorial-toggle\{appearance:none;[^}]*width:18px;height:18px/);
  assert.match(block, /\.tutorial-toggle input#tutorial-toggle::before\{[^}]*clip-path:polygon\([^)]*\);background:linear-gradient\(#fff2c1,#d6a548\);opacity:0/);
  assert.match(block, /\.tutorial-toggle input#tutorial-toggle:checked::before\{opacity:1\}/);
  assert.match(block, /\.tutorial-toggle input#tutorial-toggle:focus-visible\{outline:2px solid/);
  assert.match(block, /@media\(forced-colors:active\)\{\.tutorial-toggle input#tutorial-toggle\{appearance:auto/);
  assert.match(app, /\$\('#tutorial-toggle'\)\.checked=settings\.tutorial/);
  assert.match(app, /\$\('#tutorial-toggle'\)\.addEventListener\('change',e=>\{settings\.tutorial=e\.target\.checked;saveSettings\(\);\}\)/);
});
