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
  target.alive = true;
  w._buildGrid();
  return { w, h, target };
}

const profile = { aggression: 1, gankCooldown: 34, reaction: .28 };
const sense = { visibleFoes: [], allies: [], advantageAt: () => 2 };

test('GAP-342: gank evaluation advances before eligibility checks', () => {
  const { w, h } = scene('assassin');
  w.time = 100;
  Object.assign(h, { level: 1, hp: h.maxHp, mp: h.maxMp, _gankId: null, _gankAt: 0, _gankEval: 0 });
  assert.equal(w._gank(h, sense, profile), false);
  assert.equal(h._gankEval, 101);
  h.level = 5;
  w.time = 100.5;
  assert.equal(w._gank(h, sense, profile), false);
  assert.equal(h._gankEval, 101);
  w.time = 101;
  assert.equal(w._gank(h, sense, profile), false);
  assert.equal(h._gankEval, 102);
});

test('GAP-342: cooldown blocks gank evaluation advancement', () => {
  const { w, h } = scene('assassin');
  w.time = 100;
  Object.assign(h, { level: 5, _gankId: null, _gankAt: 200, _gankEval: 0 });
  assert.equal(w._gank(h, sense, profile), false);
  assert.equal(h._gankEval, 0);
});

test('GAP-343: timeout takes precedence over target death', () => {
  const { w, h, target } = scene('assassin');
  Object.assign(h, { _gankId: target.id, _gankUntil: 100 });
  target.alive = false;
  w.time = 100.5;
  assert.equal(w._gank(h, sense, profile), false);
  assert.equal(h._gankId, null);
  assert.ok(Math.abs(h._gankAt - 120.9) < 1e-9);
});

test('GAP-343: exactly 24 seconds is not a timeout', () => {
  const { w, h, target } = scene('assassin');
  Object.assign(h, { _gankId: target.id, _gankUntil: 100 });
  target.alive = false;
  w.time = 100;
  assert.equal(w._gank(h, sense, profile), false);
  assert.equal(h._gankId, null);
  assert.equal(h._gankAt, 134);
});

test('GAP-343: non-timeout cancellation of a living target keeps the .6 cooldown', () => {
  const { w, h, target } = scene('assassin');
  Object.assign(h, { _gankId: target.id, _gankUntil: 200 });
  Object.assign(target, { alive: true, visibleTo: { blue: false, red: true } });
  w.time = 100;
  w._teams[h.team].sight = new Map([[target.id, { x: 6, y: 0, time: 90, cd: [0, 0, 0], readyAt: [0, 0, 0] }]]);
  assert.equal(w._gank(h, sense, profile), false);
  assert.equal(h._gankId, null);
  assert.ok(Math.abs(h._gankAt - 120.4) < 1e-9);
});

test('GAP-348: active gank uses team visibility without reaction delay', () => {
  const { w, h, target } = scene('assassin');
  Object.assign(target, { x: 8, y: 0, alive: true, visibleTo: { blue: true, red: true } });
  Object.assign(h, { _gankId: target.id, _gankUntil: 200 });
  w.time = 100;
  w._buildGrid();
  assert.equal(w._gank(h, sense, profile), true);
  assert.ok(Math.hypot(h.moveTarget.x - 8, h.moveTarget.y) < 1e-9);
  assert.ok(Math.hypot(h._gankSpot.x - 8, h._gankSpot.y) < 1e-9);
  assert.equal(h._gankSeen, 100);
});

test('GAP-348: hidden target is pursued at the latest team sight position', () => {
  const { w, h, target } = scene('assassin');
  Object.assign(target, { x: 30, y: 0, alive: true, visibleTo: { blue: false, red: true } });
  Object.assign(h, { _gankId: target.id, _gankUntil: 200, _gankSeen: 90, _gankSpot: { x: 1, y: 1 } });
  w.time = 100;
  w._teams[h.team].sight = new Map([[target.id, { x: 6, y: 0, time: 99, cd: [0, 0, 0], readyAt: [0, 0, 0] }]]);
  w._buildGrid();
  assert.equal(w._gank(h, sense, profile), true);
  assert.ok(Math.hypot(h.moveTarget.x - 6, h.moveTarget.y) < 1e-9);
  assert.equal(h._gankSeen, 99);
});

test('GAP-343/348: gank execution source guards', () => {
  const source = World.prototype._gank.toString();
  assert.ok(source.includes('gank.visibleTo[h.team]'));
  assert.ok(source.includes('this.time > h._gankUntil'));
  assert.ok(!source.includes('sense.visibleFoes.includes(gank)'));
  assert.ok(!source.includes('this.time < h._gankUntil'));
});

const epicFixture = () => ({ x: -15, y: -15, hp: 9000, maxHp: 9000, campId: 12, radius: 2 });
const base = { x: -54, y: 54 };

test('GAP-344: epic rally distance and destination use camp center', () => {
  const { w, h } = scene('assassin');
  const epic = epicFixture();
  const goal = w._epicGoal(h, epic, base, [], 2);
  assert.equal(goal.action, 'rally');
  assert.ok(Math.abs(Math.hypot(goal.x+24, goal.y+24)-5) < 1e-9);
  assert.ok(goal.x < -24 && goal.y > -24);
  Object.assign(epic, { x: 0, y: 0 });
  assert.equal(w._epicGoal(h, epic, base, [], 2).action, 'rally');
});

test('GAP-345: epic wait movement uses camp center', () => {
  const { w, h } = scene('assassin');
  const epic = epicFixture();
  Object.assign(h, { x: -20, y: -20 });
  assert.equal(w._epicGoal(h, epic, base, [], 2).action, 'stop');
  Object.assign(h, { x: -17, y: -17 });
  const goal = w._epicGoal(h, epic, base, [], 2);
  assert.equal(goal.action, 'wait');
  assert.ok(Math.hypot(goal.x+24, goal.y+24) < 1e-9);
});

test('GAP-345: epic higher-HP friend check uses camp radius', () => {
  const { w, h } = scene('assassin');
  const epic = epicFixture();
  Object.assign(h, { x: -20, y: -20, hp: 500 });
  const friends = [{ x: -15, y: -15, hp: 900 }];
  assert.equal(w._epicGoal(h, epic, base, friends, 1).action, 'attack');
  Object.assign(friends[0], { x: -20, y: -24 });
  assert.equal(w._epicGoal(h, epic, base, friends, 1).action, 'stop');
});

test('GAP-345: injured epic still uses actual monster position for attack', () => {
  const { w, h } = scene('assassin');
  const epic = epicFixture();
  epic.hp = 8000;
  Object.assign(h, { x: -20, y: -20 });
  const goal = w._epicGoal(h, epic, base, [], 3);
  assert.equal(goal.action, 'attack');
  assert.equal(goal.x, -15);
  assert.equal(goal.y, -15);
});

test('GAP-344: missing camp falls back to monster position', () => {
  const { w, h } = scene('assassin');
  const epic = epicFixture();
  epic.campId = 999;
  const goal = w._epicGoal(h, epic, base, [], 2);
  assert.equal(goal.action, 'rally');
  assert.ok(Math.abs(Math.hypot(goal.x-epic.x, goal.y-epic.y)-5) < 1e-9);
});

test('GAP-346: hero death clears camp assignment', () => {
  const { w, h, target } = scene('assassin');
  h._campId = 5;
  w._kill(h, target);
  assert.equal(h._campId, null);
  assert.equal(h.alive, false);
  assert.ok(World.prototype._kill.toString().includes('target._campId = null'));
});

test('GAP-347: retreat clears gank target without changing cooldown', () => {
  const source = World.prototype._thinkHero.toString();
  assert.ok(source.includes('disengage(); h._gankId = null;'));
  assert.ok(!source.includes('_gankAt'));
  const { w, h, target } = scene('fighter');
  Object.assign(h, { hp: h.maxHp*.1, mp: h.maxMp, _gankId: target.id, _gankAt: 12345 });
  target.alive = false;
  w.time = 100;
  w._buildGrid();
  w._thinkHero(h,'normal');
  assert.equal(h._retreating, true);
  assert.equal(h._gankId, null);
  assert.equal(h._gankAt, 12345);
});

test('GAP-344/345: epic camp center source guards', () => {
  const source = World.prototype._epicGoal.toString();
  assert.ok(source.includes('distance(a,camp)<=12'));
  assert.ok(source.includes('dCamp > 11'));
  assert.ok(!source.includes('distance(a,e)<=12'));
  assert.ok(World.prototype._thinkHero.toString().includes('this._epicGoal(h, e, base, sense.friends, brain.epicNeed)'));
});
