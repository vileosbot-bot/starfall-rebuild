import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { World, ITEMS } from '../dist/sim.js';
import { statsTooltip, hudState, scoreboardRowState, buildSteps, shopOffer, autoBuyModel, AUTOBUY_PILL_SEC } from '../dist/hud.js';

const read = file => readFileSync(new URL('../dist/' + file, import.meta.url), 'utf8');
const app = read('app.js'), html = read('index.html'), css = read('hud.css');
function section(start, end) {
  const from = app.indexOf(start), to = app.indexOf(end, from);
  assert.ok(from >= 0 && to > from, start);
  return app.slice(from, to);
}

test('GAP-366 属性行悬停提示随装备和蓝色增益更新', () => {
  const world = new World({heroId:'mage', seed:99}), p = world.player;
  assert.match(html, /id="hero-card".*class="hc-stats".*id="stat-speed"/);
  assert.match(css, /\.hc-stats\{[^}]*cursor:help/);
  const stats = {};
  const update = () => runInNewContext(section('const stats=$(\'.hc-stats\')', "$('#player-level').textContent"),
    {p, statsTooltip, $: selector => selector === '.hc-stats' && stats});
  update();
  assert.equal(stats.title.split('\n').length, 15);
  assert.match(stats.title, /暴击伤害 200%/);
  p.items = ['boots_arcane','astral_staff','blood_scythe','phantom_edge'];
  p._frostUntil = world.time + 70;
  world._recalculate(p);
  update();
  assert.deepEqual(stats.title.split('\n').map(line => line.split(' ')[0]),
    '物攻 法强 护甲 魔抗 攻速 移速 冷却缩减 吸血 暴击 暴击伤害 物穿 法穿 回血 回蓝 射程'.split(' '));
  assert.match(stats.title, /冷却缩减 40%（上限 40%）\n吸血 20%（只对普攻生效）/);
  assert.match(stats.title, /暴击伤害 230%/);
  assert.doesNotMatch(stats.title, /NaN|undefined/);
});

test('GAP-367 暂停只锁输入，胜负确定后全部购买入口和战斗控件淡出', () => {
  const classes = new Set();
  const ctx = {
    hudState, world:{player:{alive:true}}, screen:'battle', pressed:new Set(['w']),
    battle:{dataset:{},classList:{contains:key => classes.has(key), toggle:(key,on) => on ? classes.add(key) : classes.delete(key)}},
    joystick:null, skillPresses:[], peek:null, syncAimCancel(){}
  };
  runInNewContext(section('function battleState(', 'function changeScreen('), ctx);
  for (const [paused,winner,expected] of [
    [true,null,['is-locked']], [false,null,[]], [false,'red',['is-over','is-locked']], [false,null,[]]
  ]) {
    Object.assign(ctx.world, {paused,winner});
    ctx.syncBattleState();
    assert.deepEqual(classes, new Set(expected));
    assert.equal(ctx.pressed.size, 0);
  }
  const lock = css.match(/#battle\.is-locked #battlefield,[^{]+\{pointer-events:none!important\}/)[0];
  const inert = css.match(/#battle\.is-locked :is\(([^)]+)\)\{interactivity:inert\}/)[1];
  for (const id of ['battlefield','mini-wrap','skill-controls','joystick','gold-chip','hero-card','buffs']) {
    assert.ok(lock.includes('#'+id) && inert.split(',').includes('#'+id), id);
  }
  assert.doesNotMatch(lock + inert, /pause-button|banner|overlay/);
  const fade = css.match(/#battle\.is-over :is\(([^)]+)\)\{([^}]+)\}/);
  for (const id of ['skill-controls','joystick','shop-bag','quick-buy','gold-chip','hero-card','buffs'])
    assert.ok(fade[1].split(',').includes('#'+id), id);
  for (const rule of [fade[2], read('style.css').match(/#battle\.is-over #hud-autobuy\{([^}]+)\}/)[1]])
    assert.match(rule, /opacity:0;\s*transition:opacity \.5s ease;\s*pointer-events:none/);
});

test('GAP-368 双方十名英雄的战况表在竖屏分行，矮横屏压缩', () => {
  const world = new World({heroId:'tank', seed:99});
  world.time = 125.9;
  const board = runInNewContext(section('const fmt =', '\n') + '\n' +
    section('function boardHTML(', 'function resultModel(') + '\nboardHTML()', {
      world, scoreboardRowState, escape:String, iconSVG: String, portrait:String,
      getItem:id => ITEMS.find(i => i.id === id)
    });
  assert.match(board, /class="sb-head"><time>02:05<\/time>.*松开 Tab 关闭/);
  assert.equal(board.match(/class="sb-short">K\/D\/A/g).length, 2);
  assert.equal(board.match(/class="sb-rolei"/g).length, 10);
  assert.equal(board.match(/class="score-items"/g).length, 10);
  assert.equal(board.match(/class="score-slot[ "]/g).length, 60);
  assert.match(css, /\.overlay:has\(\.scoreboard-modal\)\{padding:min\(2vw,4dvh,20px\)/);
  const portrait = css.match(/@media\(orientation:portrait\)\{\s*\.scoreboard-modal[^]*?\n\}/)[0];
  assert.match(portrait, /\.sb-hint,\.sb-long\{display:none/);
  assert.match(portrait, /\.sb-rolei\{display:inline-flex/);
  assert.match(portrait, /\.score-items\{grid-row:2;grid-column:1\/-1/);
  const short = css.match(/@media\(orientation:landscape\) and \(max-height:470px\)\{[^]*?\n\}/)[0];
  assert.match(short, /\.modal-header\{height:36px;padding:0 18px/);
  assert.match(short, /height:calc\(31 \* var\(--u\)\)/);
});

test('GAP-371 钱袋显示购买进度，手动可买时显示推荐，自动购买后短暂显示小药丸', () => {
  assert.match(html, /id="shop-bag"[^>]*aria-haspopup="dialog"[^>]*aria-controls="modal"[^>]*aria-keyshortcuts="P"/);
  assert.match(css, /\.shopbar:focus-visible\{[^}]*outline-offset:6px/);
  assert.match(css, /\.shopbar\.is-ready::before\{[^}]*shop-ready 1\.4s/);
  assert.match(css, /\.shopbar\.is-saving::before\{[^}]*conic-gradient\([^}]*var\(--p/);
  const classes = new Set(), attrs = {};
  const set = (key,value) => attrs[key] = value;
  const button = {setAttribute:set, style:{setProperty:set},
    classList:{toggle:(key,on) => on ? classes.add(key) : classes.delete(key)}};
  const ctx = {buildSteps, shopOffer, modalType:null, $:id => id === '#shop-bag' && button};
  runInNewContext(section('function shopbarState(', 'function updateHUD('), ctx);
  const p = {heroId:'tank', items:['boots','guardian_plate'], gold:280, autoBuy:true};
  const world = {player:p, events:[], time:10};
  const sync = () => {
    hudState(world, true);
    return ctx.updateShopbar(p);
  };
  const upgrade = sync();
  assert.equal(upgrade.item.id, 'boots_guard');
  assert.equal(upgrade.offer.price, 560);
  assert.equal(autoBuyModel(upgrade), null);
  assert.equal(attrs['--p'], '0.5');
  assert.ok(classes.has('is-saving'));
  p.gold = 560;
  assert.equal(autoBuyModel(sync()), null);
  assert.equal(attrs['--p'], '1');
  p.autoBuy = false;
  ctx.modalType = 'shop';
  assert.equal(autoBuyModel(sync()).tag, '推荐 · 可购买');
  assert.deepEqual(classes, new Set(['is-ready','is-open']));
  assert.equal(attrs['aria-expanded'], 'true');
  p.gold = 559;
  assert.equal(autoBuyModel(sync()), null);
  assert.ok(!classes.has('is-ready'));

  p.autoBuy = true;
  ctx.modalType = null;
  p.items[0] = upgrade.item.id;
  p.gold = 0;
  world.events.push({type:'purchase', auto:true, itemId:upgrade.item.id, time:world.time, text:'已自动升级'});
  const pill = autoBuyModel(sync());
  assert.equal(pill.item.id, 'boots_guard');
  assert.equal(pill.price, 560);
  assert.equal(pill.tag, '已自动升级');
  world.time += AUTOBUY_PILL_SEC + 0.01;
  assert.equal(autoBuyModel(sync()), null);

  p.autoBuy = false;
  p.items = buildSteps(p).slice(-6).map(step => step.item.id);
  assert.equal(autoBuyModel(sync()), null);
  assert.equal(attrs['--p'], '0');
  assert.equal(attrs['aria-expanded'], 'false');
  assert.equal(classes.size, 0);
});
