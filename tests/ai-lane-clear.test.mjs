import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';
function scene(heroId, d = 6, targetHeroId = 'tank') {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId, seed: 7 });
  const h = w.player;
  const target = w.entities.find(e => e.type === 'hero' && e.team !== h.team && e.heroId === targetHeroId);
  assert.ok(target);
  for (const e of w.entities) if (e.type === 'hero' && e !== h) e.alive = false;
  Object.assign(h, { x: 0, y: 0, hp: h.maxHp, mp: h.maxMp, skillLevels: [1, 1, 1], cooldowns: [0, 0, 0], _nextCastAt: 0 });
  Object.assign(target, { x: d * Math.SQRT1_2, y: -d * Math.SQRT1_2, hp: target.maxHp, shield: 0, stunTimer: 0, slowTimer: 0, moving: false, visibleTo: { blue: true, red: true } });
  w._buildGrid();
  return { w, h, target };
}

function spawnMinion(w, team, x, y) {
  const before = new Set(w.entities.map(e => e.id));
  w._spawnMinion({ team, lane: 'mid', variant: 'melee', x, y });
  const minion = w.entities.find(e => e.type === 'minion' && e.team === team && !before.has(e.id));
  assert.ok(minion);
  Object.assign(minion, { alive: true, x, y, radius: .5 });
  w._buildGrid();
  return minion;
}

function towerScene() {
  const { w, h, target } = scene('fighter');
  const tower = w._buildings.find(b => b.team !== h.team && b.type === 'tower');
  assert.ok(tower);
  for (const b of w._buildings) if (b.team !== h.team) b.alive = false;
  Object.assign(tower, { alive: true, x: 10, y: 0, targetId: null });
  w._buildGrid();
  const e = spawnMinion(w, target.team, 4, 0);
  return { w, h, tower, e };
}

test('GAP-336: structure incoming damage includes the minion multiplier', () => {
  const { w } = scene('mage');
  const e = { id: 99 }, attackers = [{ ad: 100, attackSpeed: 1 }];
  const own = { targetId: 99, ad: 100, attackSpeed: 1 };
  assert.equal(w._lastHitIncoming(1, e, attackers, own), 240);
  own.targetId = 98;
  assert.equal(w._lastHitIncoming(1, e, attackers, own), 100);
  own.targetId = 99;
  assert.equal(w._lastHitIncoming(.5, e, attackers, own), 120);
});

test('GAP-337/341: arrival uses target radius and live movement speed', () => {
  const { w, h, target } = scene('mage');
  Object.assign(h, { attackTimer: 0, slowTimer: 1, slowAmount: .5 });
  Object.assign(target, { x: 6.5, y: 0, radius: .5 });
  w._buildGrid();
  assert.ok(Math.abs(w._lastHitArrival(h, target, 2.75) - 1.25) < 1e-9);
  h.slowTimer = 0;
  assert.ok(Math.abs(w._lastHitArrival(h, target, 2.75) - .75) < 1e-9);
});

test('GAP-340: safe-to-hit geometry and strict tank HP threshold', () => {
  const { w, h, tower, e } = towerScene();
  assert.equal(w._unsafeApproach(h, e), true);
  e.x = 2;
  w._buildGrid();
  assert.equal(w._unsafeApproach(h, e), false);
  e.x = 4;
  w._buildGrid();
  const ally = spawnMinion(w, h.team, 6, 0);
  ally.hp = 501;
  w._buildGrid();
  assert.equal(w._unsafeApproach(h, e), false);
  ally.hp = 500;
  w._buildGrid();
  assert.equal(w._unsafeApproach(h, e), true);
  ally.hp = 501;
  tower.targetId = h.id;
  w._buildGrid();
  assert.equal(w._unsafeApproach(h, e), true);
});

test('GAP-340: enemy fountain, structure targets and bare points', () => {
  const { w, h, tower, e } = towerScene();
  Object.assign(e, { x: 54, y: -54 });
  w._buildGrid();
  assert.equal(w._unsafeApproach(h, e), true);
  assert.equal(w._unsafeApproach(h, tower), false);
  assert.equal(w._unsafeApproach(h, { x: 4, y: 0 }), true);
});

// Source-level guards: these pin decision conditions, not full AI behavior.
test('GAP-336/337/340/341: lane last-hit and safe-to-hit source guards', () => {
  const lane = World.prototype._playLane.toString();
  const safe = World.prototype._unsafeApproach.toString();
  assert.ok(lane.includes('this._lastHitIncoming(resist, e, attackers, state.own)'));
  assert.ok(lane.includes('this._lastHitArrival(h, e, approach)'));
  assert.ok(!lane.includes('approach/h.speed'));
  assert.ok(safe.includes('cover.tankHp > 500'));
  assert.ok(safe.includes('MAP.fountainRadius + 1.5'));
});

function clearScene(heroId, points) {
  const { w, h, target } = scene(heroId);
  const minions = points.map(([x, y]) => spawnMinion(w, target.team, x, y));
  w._buildGrid();
  return { w, h, minions };
}

test('GAP-338: mage s1 clears three aligned minions', () => {
  const { w, h, minions } = clearScene('mage', [[4, 0], [6, 0], [8, 0]]);
  assert.equal(w._laneClear(h, minions, 'normal'), true);
  assert.ok(h.cooldowns[0] > 0);
  assert.equal(h.cooldowns[1], 0);
});

test('GAP-338: mage falls back to s2 for a four-minion cluster', () => {
  const { w, h, minions } = clearScene('mage', [[5, 1.5], [5, -1.5], [6.5, 0], [3.5, 0]]);
  assert.equal(w._laneClear(h, minions, 'normal'), true);
  assert.ok(h.cooldowns[1] > 0);
  assert.equal(h.cooldowns[0], 0);
});

test('GAP-338: mage reserve is measured after paying mana cost', () => {
  const { w, h, minions } = clearScene('mage', [[4, 0], [6, 0], [8, 0]]);
  h.mp = h.maxMp * .55;
  assert.equal(w._laneClear(h, minions, 'normal'), false);
  assert.deepEqual(h.cooldowns, [0, 0, 0]);
});

test('GAP-338: tank s2 needs four nearby minions', () => {
  const points = [[2, 0], [3, 1], [3, -1], [4, 0]];
  const { w, h, minions } = clearScene('tank', points);
  assert.equal(w._laneClear(h, minions, 'normal'), true);
  assert.ok(h.cooldowns[1] > 0);
  const fewer = clearScene('tank', points.slice(0, 3));
  assert.equal(fewer.w._laneClear(fewer.h, fewer.minions, 'normal'), false);
});

test('GAP-338: fighter s1 clears a three-minion cluster', () => {
  const { w, h, minions } = clearScene('fighter', [[3, 0], [3.5, 1], [3.5, -1]]);
  assert.equal(w._laneClear(h, minions, 'normal'), true);
  assert.ok(h.cooldowns[0] > 0);
});

test('GAP-338: marksman s1 clears three aligned minions', () => {
  const { w, h, minions } = clearScene('marksman', [[5, 0], [7, 0], [9, 0]]);
  assert.equal(w._laneClear(h, minions, 'normal'), true);
  assert.ok(h.cooldowns[0] > 0);
});

test('GAP-338: assassin prioritizes s2 for the nearest minion', () => {
  const { w, h, minions } = clearScene('assassin', [[3, 0], [8, 0], [9, 0]]);
  assert.equal(w._laneClear(h, minions, 'normal'), true);
  assert.ok(h.cooldowns[1] > 0);
  assert.equal(h.cooldowns[0], 0);
});

test('GAP-338: assassin uses s1 on an unobstructed mid-lane line', () => {
  const { w, h, minions } = clearScene('assassin', [[3, -3], [3.6, -3.6], [4.2, -4.2]]);
  assert.equal(w._laneClear(h, minions, 'normal'), true);
  assert.ok(h.cooldowns[0] > 0);
  assert.equal(h.cooldowns[1], 0);
});

test('GAP-338: a busy hero must not queue lane-clear casts', () => {
  const { w, h, minions } = clearScene('mage', [[4, 0], [6, 0], [8, 0]]);
  h._castingUntil = w.time + 1;
  assert.equal(w._laneClear(h, minions, 'normal'), false);
  assert.deepEqual(h.cooldowns, [0, 0, 0]);
});

test('GAP-339: lane clear does not depend on a push target or pre-cast mana ratio', () => {
  const source = World.prototype._playLane.toString();
  assert.ok(source.includes('sense.minions.length >= 3'));
  assert.ok(source.includes('this._laneClear(h,sense.minions,difficulty)'));
  assert.ok(!source.includes('mp > .55 && push'));
  assert.ok(!source.includes('_aiSkills(h,push'));
});
