import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HEROES, ITEMS, MAP, World } from '../dist/sim.js';
import { buildSteps, quickPurchase, savingRatio, shopCard, shopOffer } from '../dist/hud.js';

function match() {
  const w = new World({heroId:'tank', autoBuy:false});
  Object.assign(w.player, MAP.fountains.blue, {gold:250, items:[]});
  return w;
}

test('气泡只在手动购买、可操作、泉水范围内且够钱时显示', () => {
  const w = match(), p = w.player;
  p.x += MAP.fountainRadius;
  assert.equal(quickPurchase(w).item.id, 'boots');
  assert.equal(quickPurchase(w).price, 250);
  assert.equal(quickPurchase(w, 'shop'), null);
  for (const [object, key, value] of [[p,'gold',249.99],[p,'alive',false],[p,'autoBuy',true],
    [p,'x',p.x+.01],[w,'winner','red'],[w,'paused',true]]) {
    const old = object[key];
    object[key] = value;
    assert.equal(quickPurchase(w), null, key);
    object[key] = old;
  }
  p.items = ['boots'];
  p.gold = 560;
  assert.equal(quickPurchase(w), null, '不跳过更贵的下一件');
});

test('满栏可升级鞋，预览和真实扣款一致，换鞋不重复占格', () => {
  const w = match(), p = w.player;
  p.items = ['boots','thorn_mail','undying_heart','astral_staff','winter_scepter','void_crown'];
  p.gold = 560;
  const offer = quickPurchase(w);
  assert.equal(offer.item.id, 'boots_guard');
  assert.equal(offer.price, 560);
  assert.equal(offer.tag, '升级');
  assert.equal(w.command({type:'purchase',itemId:offer.item.id}).ok, true);
  assert.equal(p.gold, 0);
  assert.equal(p.items.length, 6);
  p.gold = 5000;
  assert.equal(quickPurchase(w), null);
  assert.equal(shopOffer(p, offer.item).blocked, true);
  assert.equal(shopOffer(p, ITEMS.find(i=>i.id==='boots_fury')).price, 284);
});

test('所有英雄按 build 顺序推进，异种二阶鞋满足两步，出售后重新计算', () => {
  const w = match(), p = w.player;
  for (const hero of HEROES) {
    p.heroId = hero.id;
    p.items = [];
    const steps = buildSteps(p);
    assert.deepEqual(steps.map(s=>s.item.id), hero.build);
    assert.deepEqual(steps.filter(s=>s.next).map(s=>s.number), [1]);
    p.items = ['boots_fury', ...hero.build.filter(id=>!id.startsWith('boots'))];
    assert.ok(buildSteps(p).every(s=>s.done && !s.next));
    assert.equal(quickPurchase(w), null);
    p.items[0] = null;
    assert.equal(buildSteps(p).find(s=>s.next).item.id, 'boots');
  }
});

test('攒钱按抵价后价格计算，负值、零价、恰够和超额钳制', () => {
  assert.deepEqual([-1,0,50,100,101].map(g=>savingRatio(g,100)), [0,0,.5,1,1]);
  assert.equal(savingRatio(0,0), 1);
  const p = match().player;
  p.items = ['boots'];
  p.gold = 280;
  const upgrade = shopOffer(p, ITEMS.find(i=>i.id==='boots_guard'));
  assert.equal(upgrade.ratio, .5);
  assert.equal(upgrade.reason, '还差 280');
});

test('每张卡有用途和状态，序号按推荐顺序，阶段仅用于鞋类', () => {
  const p = match().player;
  p.items = ['boots'];
  const steps = buildSteps(p);
  for (const item of ITEMS) {
    const card = shopCard(p,item,steps);
    assert.ok(card.use && card.status);
    assert.equal(card.number, steps.find(s=>s.item.id===item.id)?.number);
    assert.equal(card.shoeTier, item.category==='boots'?item.tier:0);
  }
  assert.equal(shopCard(p,steps[0].item,steps).status,'已装备');
  assert.equal(shopCard(p,steps[1].item,steps).status,'下一件');
});

test('HUD 接入气泡复核、购买入口、进度与卡片样式', () => {
  const source = name => readFileSync(new URL('../dist/'+name,import.meta.url),'utf8');
  const app = source('app.js'), css = source('hud.css');
  assert.match(source('index.html'), /id="quick-buy"[^>]*hidden/);
  assert.match(app, /quickButton\.addEventListener[\s\S]*?quickPurchase\(world,modalType\)[\s\S]*?command\(\{type:'purchase',itemId:offer.item.id/);
  assert.match(app, /p.items.join\(\)!==shopInventoryKey/);
  assert.ok(app.includes("$('.dt-save').value=ratio"));
  for (const field of ['is-next','is-done','item-number','item-use','shoe-stage','item-status']) {
    assert.ok(app.includes(field) && css.includes('.'+field),field);
  }
  assert.match(css, /\.steps \.is-next\{[^}]*animation:shopNext/);
});
