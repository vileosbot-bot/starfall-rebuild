import test from 'node:test';
import assert from 'node:assert/strict';
import { World, HEROES, MAP } from '../dist/sim.js';

const scene = (options = {}) => new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'tank', ...options });

test('GAP-349: every hero retains a distinct personal spawn', () => {
  const w = scene();
  const heroes = w.entities.filter(h => h.type === 'hero');
  assert.equal(heroes.length, 10);
  for (const h of heroes) assert.deepEqual(h.spawn, { x: h.x, y: h.y });
  assert.equal(new Set(heroes.map(h => h.spawn.x + ',' + h.spawn.y)).size, 10);
  assert.deepEqual(w.player.spawn, MAP.fountains.blue);
  const fighter = heroes.find(h => h.team === 'red' && h.heroId === 'fighter');
  assert.deepEqual(fighter.spawn, { x: 54.6, y: -52.2 });
  const spawnX = fighter.spawn.x;
  fighter.x = 0;
  assert.equal(fighter.spawn.x, spawnX);
});

test('GAP-349: simultaneous respawns restore personal coordinates', () => {
  const w = scene();
  const blue = w.entities.find(h => h.type === 'hero' && h.team === 'blue' && h.heroId === 'fighter');
  const red = w.entities.find(h => h.type === 'hero' && h.team === 'red' && h.heroId === 'mage');
  const spawns = [{ ...blue.spawn }, { ...red.spawn }];
  for (const h of [blue, red]) Object.assign(h, { x: 0, y: 0, alive: false, hp: 0, respawnTimer: 0 });
  w.step(.05);
  for (const [i, h] of [blue, red].entries()) {
    assert.equal(h.alive, true);
    assert.deepEqual({ x: h.x, y: h.y }, spawns[i]);
    assert.notDeepEqual({ x: h.x, y: h.y }, MAP.fountains[h.team]);
  }
  assert.notDeepEqual({ x: blue.x, y: blue.y }, { x: red.x, y: red.y });
});

test('GAP-349: missing personal spawn falls back to fountain center', () => {
  const w = scene();
  const h = w.entities.find(h => h.type === 'hero' && h.team === 'blue' && h.heroId === 'fighter');
  const spawn = { ...h.spawn };
  delete h.spawn;
  Object.assign(h, { x: 0, y: 0, alive: false, hp: 0, respawnTimer: 0 });
  w.step(.05);
  assert.equal(h.alive, true);
  const fountainDistance = Math.hypot(h.x - MAP.fountains[h.team].x, h.y - MAP.fountains[h.team].y);
  const spawnDistance = Math.hypot(h.x - spawn.x, h.y - spawn.y);
  assert.ok(fountainDistance < 2);
  assert.ok(spawnDistance > 1 && spawnDistance > fountainDistance + .5);
});

test('GAP-349: recall still returns to fountain center, not personal spawn', () => {
  const w = scene();
  const h = w.entities.find(h => h.type === 'hero' && h.team === 'blue' && h.heroId === 'fighter');
  Object.assign(h, { x: 0, y: 0, recallTimer: .01 });
  w.step(.05);
  const fountainDistance = Math.hypot(h.x - MAP.fountains.blue.x, h.y - MAP.fountains.blue.y);
  const spawnDistance = Math.hypot(h.x - h.spawn.x, h.y - h.spawn.y);
  assert.ok(fountainDistance < 2);
  assert.ok(spawnDistance > 1 && spawnDistance > fountainDistance + .5);
});

test('GAP-350: level and item attack speed multiply for all heroes with a 2.5 cap', () => {
  const w = scene();
  const heroes = w.entities.filter(h => h.type === 'hero' && h.team === 'blue');
  const fighter = heroes.find(h => h.heroId === 'fighter');
  const tank = heroes.find(h => h.heroId === 'tank');
  const marksman = heroes.find(h => h.heroId === 'marksman');
  Object.assign(fighter, { level: 15, items: ['sunchaser_bow', null, null, null, null, null] });
  w._recalculate(fighter);
  assert.ok(Math.abs(fighter.attackSpeed - 1.58922) < 1e-9);
  Object.assign(tank, { level: 11, items: ['boots_fury', null, null, null, null, null] });
  w._recalculate(tank);
  assert.ok(Math.abs(tank.attackSpeed - 1.15) < 1e-9);
  Object.assign(marksman, { level: 15, items: ['sunchaser_bow', 'boots_fury', null, null, null, null] });
  w._recalculate(marksman);
  assert.ok(Math.abs(marksman.attackSpeed - 2.1584) < 1e-9);
  fighter.items.fill(null);
  w._recalculate(fighter);
  assert.ok(Math.abs(fighter.attackSpeed - 1.1772) < 1e-9);
  marksman.items.fill('sunchaser_bow');
  w._recalculate(marksman);
  assert.equal(marksman.attackSpeed, 2.5);
  for (const def of HEROES) {
    const h = heroes.find(h => h.heroId === def.id);
    Object.assign(h, { level: 10, items: [null, null, null, null, null, null] });
    const base = def.stats.attackSpeed * (1 + def.growth.attackSpeedPct * 9);
    w._recalculate(h);
    assert.ok(Math.abs(h.attackSpeed - base) < 1e-9, def.id);
    h.items[0] = 'sunchaser_bow';
    w._recalculate(h);
    assert.ok(Math.abs(h.attackSpeed - Math.min(2.5, base * 1.35)) < 1e-9, def.id);
  }
});

test('GAP-353: nonpositive rounded gold and NaN never enter the ledger', () => {
  const w = scene(), h = w.player;
  const gold = h.gold, earned = h.goldEarned, events = w.events.length, effects = w.effects.length;
  for (const amount of [-50, 0, .4, -.4, NaN]) {
    w._earnGold(h, amount, 'kill');
    assert.equal(h.gold, gold);
    assert.equal(h.goldEarned, earned);
    assert.equal(w.events.length, events);
    assert.equal(w.effects.length, effects);
  }
  w._earnGold(h, 10, 'kill');
  assert.equal(h.gold, gold + 10);
  assert.equal(h.goldEarned, earned + 10);
  assert.equal(w.events.length, events + 1);
  assert.equal(w.events.at(-1).type, 'gold');
});

test('GAP-351: player and AI purchase flags follow independent options', () => {
  for (const [options, playerAuto, aiAuto] of [
    [{}, false, false],
    [{ autoBuy: true }, true, true],
    [{ aiAutoBuy: true }, false, true],
    [{ autoBuy: true, aiAutoBuy: false }, true, false],
  ]) {
    const w = scene(options);
    const bots = w.entities.filter(h => h.type === 'hero' && !h.isPlayer);
    assert.equal(w.player.autoBuy, playerAuto);
    assert.equal(bots.length, 9);
    for (const h of bots) {
      assert.equal(h.autoBuy, false);
      assert.equal(h._aiAutoBuy, aiAuto);
    }
  }
});

test('GAP-351: toggling player autoBuy does not toggle AI purchases', () => {
  const w = scene({ autoBuy: true }), player = w.player;
  const bots = w.entities.filter(h => h.type === 'hero' && !h.isPlayer);
  const ai = bots.find(h => h.team === 'red' && h.heroId === 'tank');
  const disabled = bots.find(h => h !== ai);
  w.command({ type: 'autoBuy', enabled: false });
  assert.equal(player.autoBuy, false);
  for (const h of bots) assert.equal(h._aiAutoBuy, true);
  ai.gold = 10000;
  player.gold = 10000;
  w._autoPurchase(ai);
  w._autoPurchase(player);
  assert.ok(ai.items.includes('boots'));
  assert.ok(player.items.every(id => id === null));

  w.command({ type: 'autoBuy', enabled: true });
  assert.equal(player.autoBuy, true);
  disabled._aiAutoBuy = false;
  disabled.gold = 10000;
  w._autoPurchase(disabled);
  w._autoPurchase(player);
  assert.ok(disabled.items.every(id => id === null));
  assert.ok(player.items.includes('boots'));
  assert.equal(disabled.autoBuy, false);
  assert.equal(disabled._aiAutoBuy, false);
});

test('GAP-351: selling a recommended item disables only player autoBuy', () => {
  const w = scene({ autoBuy: true }), player = w.player;
  const bots = w.entities.filter(h => h.type === 'hero' && !h.isPlayer);
  const ai = bots.find(h => h.team === 'red' && h.heroId === 'tank');
  player.items[0] = 'boots';
  assert.equal(w._sell(player, 0).ok, true);
  assert.equal(player.autoBuy, false);
  for (const h of bots) assert.equal(h._aiAutoBuy, true);

  w.command({ type: 'autoBuy', enabled: true });
  ai.items[0] = 'boots';
  assert.equal(w._sell(ai, 0).ok, true);
  assert.equal(ai.autoBuy, false);
  assert.equal(ai._aiAutoBuy, true);
  assert.equal(player.autoBuy, true);
});

test('GAP-352: purchase failures retain messages and distinguish reasons', () => {
  const w = scene(), h = w.player;
  h.gold = 10000;
  assert.deepEqual(w._purchase(h, '__unknown_item__'), { ok: false, reason: 'unknown', message: '没有这件装备' });
  h.items[0] = 'boots';
  assert.deepEqual(w._purchase(h, 'boots'), { ok: false, reason: 'boots_same', message: '已拥有鞋类装备' });
  h.items[0] = 'boots_guard';
  assert.deepEqual(w._purchase(h, 'boots'), { ok: false, reason: 'boots_owned', message: '已拥有鞋类装备' });
  h.items.fill('guardian_plate');
  assert.deepEqual(w._purchase(h, 'guardian_plate'), { ok: false, reason: 'full', message: '装备栏已满' });
  h.items.fill(null);
  h.gold = 0;
  assert.deepEqual(w._purchase(h, 'boots'), { ok: false, reason: 'gold', message: '还差 250 金币' });
});

test('GAP-352: boots rejection precedes full slots and gold rejection', () => {
  const w = scene(), h = w.player;
  h.gold = 0;
  h.items.fill('guardian_plate');
  h.items[0] = 'boots';
  assert.deepEqual(w._purchase(h, 'boots'), { ok: false, reason: 'boots_same', message: '已拥有鞋类装备' });
  h.items[0] = 'guardian_plate';
  assert.deepEqual(w._purchase(h, 'guardian_plate'), { ok: false, reason: 'full', message: '装备栏已满' });
});

test('GAP-352: reject events are emitted only for manual player purchase failures', () => {
  const w = scene(), player = w.player;
  const ai = w.entities.find(h => h.type === 'hero' && !h.isPlayer);
  player.gold = 0;
  ai.gold = 0;
  const before = w.events.length;
  const result = w._purchase(player, 'boots');
  assert.deepEqual(result, { ok: false, reason: 'gold', message: '还差 250 金币' });
  assert.equal(w.events.length, before + 1);
  const reject = w.events[before];
  assert.equal(reject.type, 'reject');
  assert.equal(reject.itemId, 'boots');
  assert.equal(reject.reason, result.reason);
  assert.equal(reject.auto, false);
  assert.equal(reject.team, player.team);
  assert.equal(reject.text, result.message);

  assert.equal(w._purchase(ai, 'boots').reason, 'gold');
  assert.equal(w.events.length, before + 1);
  assert.equal(w._purchase(player, 'boots', true).reason, 'gold');
  assert.equal(w.events.length, before + 1);

  player.gold = 250;
  const success = w._purchase(player, 'boots');
  assert.deepEqual(success, { ok: true, message: success.message });
  assert.ok(player.items.includes('boots'));
  assert.equal(w.events.length, before + 2);
  const purchase = w.events[before + 1];
  assert.equal(purchase.type, 'purchase');
  assert.equal(purchase.itemId, 'boots');
  assert.equal(purchase.auto, false);
  assert.equal(purchase.team, player.team);
  assert.equal(purchase.text, success.message);
});
