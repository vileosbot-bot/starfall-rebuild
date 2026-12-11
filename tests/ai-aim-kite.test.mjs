import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function scene(heroId, d = 6, targetHeroId = 'tank') {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId, seed: 7 });
  const h = w.player;
  const target = w.entities.find(e => e.type === 'hero' && e.team !== h.team && e.heroId === targetHeroId);
  assert.ok(target);
  for (const e of w.entities) if (e.type === 'hero' && e !== h && e !== target) e.alive = false;
  Object.assign(h, { x: 0, y: 0, hp: h.maxHp, mp: h.maxMp, skillLevels: [1, 1, 1], cooldowns: [0, 0, 0], _nextCastAt: 0 });
  Object.assign(target, { x: d * Math.SQRT1_2, y: -d * Math.SQRT1_2, hp: target.maxHp, shield: 0, stunTimer: 0, slowTimer: 0, moving: false, visibleTo: { blue: true, red: true } });
  w._buildGrid();
  return { w, h, target };
}

const positionSkill = { castType: 'position', castTime: .25 };

test('position aim leads measured target velocity', () => {
  const { w, h, target } = scene('mage');
  Object.assign(target, { _vx: 4, _vy: 0, stunTimer: 0 });
  const aim = w._aimPoint(h, target, positionSkill, 'hard', target);
  assert.ok(aim.x > target.x + .5);
});

test('position aim suppresses lead on a stunned target', () => {
  const { w, h, target } = scene('mage');
  Object.assign(target, { _vx: 4, _vy: 0, stunTimer: .5 });
  const aim = w._aimPoint(h, target, positionSkill, 'hard', target);
  const d = Math.hypot(target.x - h.x, target.y - h.y);
  assert.ok(Math.hypot(aim.x - target.x, aim.y - target.y) <= d * .03 + .01);
});

test('position aim suppresses abnormal target velocity', () => {
  const { w, h, target } = scene('mage');
  Object.assign(target, { _vx: 20, _vy: 0, stunTimer: 0 });
  const aim = w._aimPoint(h, target, positionSkill, 'hard', target);
  const d = Math.hypot(target.x - h.x, target.y - h.y);
  assert.ok(Math.hypot(aim.x - target.x, aim.y - target.y) <= d * .03 + .01);
});

test('assassin s2 detects an enemy minion on the shot line', () => {
  const { w, h, target } = scene('assassin');
  const x = (h.x + target.x) / 2, y = (h.y + target.y) / 2;
  w._spawnMinion({ team: target.team, lane: 'mid', variant: 'melee', x, y });
  const minion = w.entities.find(e => e.type === 'minion' && e.team !== h.team);
  assert.ok(minion);
  Object.assign(minion, { alive: true, x, y });
  assert.equal(w._minionBlocks(h, target), true);
  minion.x += 2 * Math.SQRT1_2;
  minion.y += 2 * Math.SQRT1_2;
  assert.equal(w._minionBlocks(h, target), false);
});

test('nearest walkable corrects an out-of-bounds tank escape point', () => {
  const { w, h } = scene('tank');
  const point = { x: -57, y: 0 }; // +57 side is under enemy tower cover
  const corrected = w._nearestWalkable(h, point);
  assert.ok(corrected);
  assert.ok(Math.abs(corrected.x) <= 56.5 && corrected.x > point.x);
  assert.ok(Math.hypot(corrected.x - point.x, corrected.y - point.y) <= 3 + 1e-9);
});

test('nearest walkable keeps a valid middle-lane point', () => {
  const { w, h } = scene('tank');
  const point = { x: 0, y: 0 };
  assert.deepEqual(w._nearestWalkable(h, point), point);
});

// Source-level guards: these pin decision conditions, not full AI behavior.
test('offensive mobility checks the path before tower cover', () => {
  const source = World.prototype._aiSkills.toString();
  const offensive = source.indexOf('const offensive = heroFight && !(roll && rollAim !== target);');
  const path = source.indexOf('if (offensive && !clearLine(h, end, Math.min(h.radius, .72), this._buildings, h.radius)) continue;');
  const cover = source.indexOf('const cover = this._covering(h, end, h.radius);');
  assert.ok(offensive >= 0 && path > offensive && cover > path);
});

test('harass attack uses ranged and melee distance tolerances', () => {
  const source = World.prototype._playLane.toString();
  assert.ok(source.includes('distance(h,poke)-poke.radius<=h.range+(h.range>=4?.8:.3)'));
  assert.ok(source.includes('(h.range >= 4 ? h.attackTimer <= .25 : adv >= 1)'));
});

test('blocked kite point falls back to an attack order', () => {
  const source = World.prototype._thinkHero.toString();
  assert.ok(source.includes('terrainFree(point.x,point.y,h.radius) && structuresClear(point,point,h.radius,this._buildings) && !this._covering(h,point)'));
  assert.ok(source.includes('else { h.targetId = target.id; h._attackOrder = true; this._stop(h); }'));
});
