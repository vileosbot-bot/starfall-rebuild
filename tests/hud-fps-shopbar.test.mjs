import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { buildSteps, shopOffer } from '../dist/hud.js';

const source = name => readFileSync(new URL('../dist/' + name, import.meta.url), 'utf8');
const app = source('app.js'), html = source('index.html'), css = source('hud.css');

test('FPS 30 和 50 分档，恢复高帧率时移除警示色', () => {
  const ctx = {};
  runInNewContext(app.slice(app.indexOf('function fpsClass('), app.indexOf('function frame(')), ctx);
  for (const [value, grade] of [[0,'is-low'],[29,'is-low'],[30,'is-mid'],[49,'is-mid'],[50,''],[120,'']])
    assert.equal(ctx.fpsClass(value), grade);
  assert.match(app, /counter.className=.*fpsClass\(fps\)/);
  assert.match(css, /\.fps\{[^}]*color:#73ef9c/);
  assert.match(css, /\.fps\.is-mid\{color:#ffc45c/);
  assert.match(css, /\.fps\.is-low\{color:#ff6868/);
});

test('FPS 在工具栏下方参与窄屏排版，竖屏指引时移至地图右侧', () => {
  const mini = html.match(/id="mini-wrap">(.*?)<button id="quick-buy"/s);
  assert.ok(mini, '快捷购买位于小地图之后');
  assert.match(mini[1], /class="mini-tools".*id="shop-bag".*?<\/button><button type="button" class="camera-cycle" id="camera-zoom"/s);
  // Close camera-zoom and mini-tools before FPS, which directly precedes quick-buy.
  assert.match(mini[1], /<\/button>\s*<\/div>\s*<div class="fps" id="fps" hidden><\/div>\s*$/);
  assert.match(css, /\(orientation:landscape\) and \(max-width:700px\),\(orientation:portrait\)\{\s*\.fps\{position:static/);
  assert.match(css, /#guide-arrow:not\(\[hidden\]\).*\.fps\{\s*position:absolute;left:calc\(100% \+/);
});

test('小地图商店与金币入口共用打开逻辑，圆钮显示 P 和状态外圈', () => {
  assert.match(html, /<button class="shopbar" id="shop-bag"[^>]*>.*<svg.*<kbd[^>]*>P<\/kbd>/);
  for (const id of ['shop-bag','gold-chip'])
    assert.ok(app.includes("$('" + '#' + id + "').addEventListener('click',openShop)"));
  assert.match(app, /updateShopbar\(p\);/);
  assert.match(css, /\.shopbar\{[^}]*border-radius:50%/);
  assert.match(css, /\.shopbar\.is-ready::before\{[^}]*animation:shop-ready 1\.4s ease-in-out infinite/);
  assert.match(css, /\.shopbar\.is-saving::before\{[^}]*conic-gradient\([^}]*var\(--p/);
  assert.match(css, /\.shopbar\.is-open\{[^}]*box-shadow/);
});

test('商店随余额、自动出装、弹窗和满栏换鞋同步更新，无下一件时复位', () => {
  const classes = new Set(), attrs = {};
  const button = {
    classList:{toggle:(name,on) => on ? classes.add(name) : classes.delete(name)},
    setAttribute:(name,value) => attrs[name]=value,
    style:{setProperty:(name,value) => attrs[name]=value}
  };
  const ctx = {buildSteps,shopOffer,modalType:null,$:id => id === '#shop-bag' && button};
  runInNewContext(app.slice(app.indexOf('function shopbarState('),app.indexOf('function updateHUD(')),ctx);
  const player = {heroId:'tank',items:[],gold:249.99,autoBuy:false};
  const sync = () => { ctx.updateShopbar(player); return [...classes].sort(); };
  assert.deepEqual(sync(), []);
  player.gold = 250;
  assert.deepEqual(sync(), ['is-ready']);
  player.autoBuy = true;
  player.gold = 125;
  assert.deepEqual(sync(), ['is-saving']);
  assert.equal(attrs['--p'], '0.5');
  player.items = ['boots','thorn_mail','undying_heart','astral_staff','winter_scepter','void_crown'];
  player.gold = 280;
  ctx.modalType = 'shop';
  assert.deepEqual(sync(), ['is-open','is-saving']);
  assert.equal(attrs['aria-expanded'], 'true');
  assert.equal(attrs['--p'], '0.5', '以换鞋实付 560 为分母');
  ctx.modalType = null;
  player.gold = 5000;
  assert.deepEqual(sync(), ['is-saving']);
  assert.equal(attrs['--p'], '1');
  player.items[0] = 'boots_guard';
  assert.deepEqual(sync(), []);
  assert.equal(attrs['--p'], '0');
  assert.equal(attrs['aria-expanded'], 'false');
  player.autoBuy = false;
  assert.deepEqual(sync(), []);
});
