import test from 'node:test';
import assert from 'node:assert/strict';
import { World, ITEMS } from '../dist/sim.js';

const world = () => new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'tank' });
const item = id => ITEMS.find(i => i.id === id);
const shoeCost = () => item('boots_guard').price - Math.floor(item('boots').price * .6);
const advance = (w, ticks) => { for (let i = 0; i < ticks; i++) w.step(1 / 30); };

test('GAP-003~010: original item names and prices, unchanged stats', () => {
  const expected = {
    starfall_blade: ['收割斩马剑', 2100], sunchaser_bow: ['攻速角弓', 1900],
    phantom_edge: ['暴击吴钩', 2150], sage_codex: ['法强竹简', 2300]
  };
  for (const [id, [name, price]] of Object.entries(expected)) {
    assert.equal(item(id).name, name);
    assert.equal(item(id).price, price);
  }
  assert.deepEqual(item('starfall_blade').stats, { ad: 110, cdr: .1 });
});

test('GAP-011: staggered initial timers and 15-tick auto-buy interval', () => {
  const w = world(), h = w.player;
  const heroes = w.entities.filter(e => e.type === 'hero');
  assert.equal(heroes.length, 10);
  for (const team of ['blue', 'red']) {
    const timers = heroes.filter(e => e.team === team).map(e => e._buyTimer);
    assert.equal(timers.length, 5);
    assert.ok(timers.every(t => t > 0 && t <= .5));
    assert.equal(new Set(timers).size, 5);
  }
  h.autoBuy = true; h.gold = 10000;
  advance(w, 14); assert.deepEqual(h.items, [null,null,null,null,null,null]);
  advance(w, 1); assert.deepEqual(h.items, ['boots',null,null,null,null,null]);
  assert.equal(h._buyTimer, .5);
  advance(w, 14); assert.deepEqual(h.items, ['boots',null,null,null,null,null]);
  advance(w, 1); assert.deepEqual(h.items, ['boots','guardian_plate',null,null,null,null]);
  assert.equal(h._buyTimer, .5);
});

test('GAP-012: full inventory skips missing non-boots and upgrades shoes', () => {
  const w = world(), h = w.player;
  h.autoBuy = true; h.gold = shoeCost();
  h.items = ['boots', 'starweave_cloak', 'undying_heart', 'thorn_mail', 'winter_scepter', 'blood_scythe'];
  w._recalculate(h);
  w._autoPurchase(h);
  assert.deepEqual(h.items, ['boots_guard', 'starweave_cloak', 'undying_heart', 'thorn_mail', 'winter_scepter', 'blood_scythe']);
  assert.equal(h.gold, 0);
});

test('GAP-012: insufficient gold with free slots saves for the first item', () => {
  const w = world(), h = w.player;
  h.autoBuy = true; h.items = ['boots']; h.gold = shoeCost();
  assert.ok(h.gold < item('guardian_plate').price);
  w._recalculate(h);
  w._autoPurchase(h);
  assert.deepEqual(h.items, ['boots']);
  assert.equal(h.gold, shoeCost());
});

test('GAP-238: execution without killer shares XP only with nearby living opponents', () => {
  const w = world();
  const heroes = w.entities.filter(e => e.type === 'hero');
  const [a, b, far, dead] = heroes.filter(e => e.team === 'blue');
  const [victim, ally] = heroes.filter(e => e.team === 'red');
  for (const h of heroes) Object.assign(h, { x: 40, y: 40 });
  Object.assign(victim, { x: 0, y: 0 });
  Object.assign(a, { x: 2, y: 0 });
  Object.assign(b, { x: 0, y: 12 });
  Object.assign(far, { x: 13, y: 0 });
  Object.assign(dead, { x: 3, y: 0, alive: false, hp: 0 });
  Object.assign(ally, { x: 1, y: 1 });
  w._buildGrid();
  assert.equal(victim._damagers.size, 0);
  const ledger = () => heroes.map(h => [h.gold, h.goldEarned, h.kills, h.assists, h._streak, h._multiKill, h._lastKill]);
  const before = ledger();
  const expected = (140 + 28 * victim.level) * .7; // XP_SHARES[1]
  w._kill(victim, null);
  assert.equal(expected, 168 * .7);
  assert.equal(a.xp, expected); assert.equal(b.xp, expected);
  for (const h of heroes) {
    if (h !== a && h !== b) assert.equal(h.xp, 0);
  }
  assert.deepEqual(ledger(), before);
  assert.deepEqual(w.score, { blue: 0, red: 0 });
  assert.equal(w._firstBlood, false);
  assert.equal(victim.deaths, 1);
});

test('GAP-239: last traversed damager wins timestamp ties', () => {
  const w = world();
  const [first, last] = w.entities.filter(e => e.type === 'hero' && e.team === 'blue');
  const victim = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  w.time = 15;
  victim._damagers.set(first.id, w.time);
  victim._damagers.set(last.id, w.time);
  w._buildGrid();
  w._kill(victim, null);
  assert.equal(first.kills, 0);
  assert.equal(last.kills, 1);
  assert.equal(first.assists, 1);
  assert.equal(w.events.find(e => e.type === 'kill').killerId, last.id);
});

test('GAP-242: auto-buy and manual purchase report distinct flags and messages', () => {
  const w = world(), h = w.player;
  const purchases = () => w.events.filter(e => e.type === 'purchase');
  h.autoBuy = true; h.gold = 10000;
  w._autoPurchase(h);
  let e = purchases().at(-1);
  assert.equal(e.itemId, 'boots');
  assert.equal(e.auto, true);
  assert.equal(e.text, '已自动购买 ' + item('boots').name);
  const manual = w._purchase(h, 'guardian_plate');
  e = purchases().at(-1);
  assert.equal(e.itemId, 'guardian_plate');
  assert.equal(e.auto, false);
  assert.equal(e.text, '已购买 ' + item('guardian_plate').name);
  assert.deepEqual(manual, { ok: true, message: e.text });
  w._autoPurchase(h);
  e = purchases().at(-1);
  assert.equal(e.itemId, 'boots_guard');
  assert.equal(e.auto, true);
  assert.equal(e.text, '已自动升级 ' + item('boots_guard').name);
  const ai = w.entities.find(u => u.type === 'hero' && !u.isPlayer);
  ai.gold = 1000;
  const count = purchases().length;
  const result = w._purchase(ai, 'boots', true);
  assert.deepEqual(result, { ok: true, message: '已自动购买 ' + item('boots').name });
  assert.equal(purchases().length, count);
});

test('GAP-243: AI and player level events identify their owning unit', () => {
  const w = world(), h = w.player;
  const ai = w.entities.find(e => e.type === 'hero' && !e.isPlayer);
  w._gainXp(ai, ai.xpToNext);
  w._gainXp(h, h.xpToNext);
  const levels = w.events.filter(e => e.type === 'level');
  assert.deepEqual(levels.map(e => [e.unitId, e.level, e.isPlayer, e.text]), [
    [ai.id, 2, false, '等级提升 · Lv.2'],
    [h.id, 2, true, '等级提升 · Lv.2']
  ]);
});
