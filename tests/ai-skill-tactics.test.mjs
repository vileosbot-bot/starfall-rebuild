import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function scene(heroId, d = 6, targetHeroId = 'tank') {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId, seed: 7 });
  const h = w.player;
  const target = w.entities.find(e => e.type === 'hero' && e.team !== h.team && e.heroId === targetHeroId);
  assert.ok(target);
  // Isolate a single opponent on the middle lane, away from base towers.
  for (const e of w.entities) if (e.type === 'hero' && e !== h && e !== target) e.alive = false;
  Object.assign(h, { x: 0, y: 0, hp: h.maxHp, mp: h.maxMp, skillLevels: [1, 1, 1], cooldowns: [0, 0, 0], _nextCastAt: 0 });
  Object.assign(target, { x: d * Math.SQRT1_2, y: -d * Math.SQRT1_2, hp: target.maxHp, shield: 0, stunTimer: 0, slowTimer: 0, moving: false, visibleTo: { blue: true, red: true } });
  w._buildGrid();
  return { w, h, target };
}

function fight({ w, h, target }, adv = 1) {
  return w._aiSkills(h, target, true, 'normal', adv);
}

test('tank ult needs a tactical reason against a single opponent', () => {
  const full = scene('tank');
  fight(full);
  assert.equal(full.h.cooldowns[2], 0);
  const weak = scene('tank');
  weak.target.hp = weak.target.maxHp * .5;
  assert.equal(fight(weak), true);
  assert.ok(weak.h.cooldowns[2] > 0);
});

test('assassin reserves ult for a kill and tries s2 before s1', () => {
  const full = scene('assassin');
  assert.equal(fight(full), true);
  assert.equal(full.h.cooldowns[2], 0);
  assert.ok(full.h.cooldowns[1] > 0);
  assert.equal(full.h.cooldowns[0], 0);
  const weak = scene('assassin');
  weak.target.hp = 1;
  assert.equal(fight(weak), true);
  assert.ok(weak.h.cooldowns[2] > 0);
});

test('mage ult needs a tactical reason when s2 is unavailable', () => {
  const full = scene('mage');
  full.h.cooldowns[1] = 1;
  fight(full);
  assert.equal(full.h.cooldowns[2], 0);
  const slowed = scene('mage');
  slowed.h.cooldowns[1] = 1;
  slowed.target.slowTimer = 1;
  assert.equal(fight(slowed), true);
  assert.ok(slowed.h.cooldowns[2] > 0);
});

test('marksman rolls defensively against a nearby melee threat, not a ranged one', () => {
  const melee = scene('marksman', 3, 'tank');
  assert.equal(fight(melee), true);
  assert.ok(melee.h.cooldowns[1] > 0);
  const ranged = scene('marksman', 3, 'mage');
  fight(ranged);
  assert.equal(ranged.h.cooldowns[1], 0);
});

test('marksman can roll toward a weak enemy outside basic attack range', () => {
  const s = scene('marksman', 10, 'tank');
  s.target.hp = s.target.maxHp * .2;
  // S1 and ult take priority over an offensive roll. Both must stay on cooldown.
  s.h.cooldowns[0] = 1;
  s.h.cooldowns[2] = 1;
  assert.equal(fight(s, 1.2), true);
  assert.ok(s.h.cooldowns[1] > 0);
  assert.equal(s.h.cooldowns[0], 1);
  assert.equal(s.h.cooldowns[2], 1);
});

test('fighter waits for the ember attack instead of casting a skill', () => {
  const s = scene('fighter', 2);
  s.h._burnUntil = s.w.time + 10;
  s.h.attackTimer = .1;
  assert.equal(fight(s), undefined);
  assert.deepEqual(s.h.cooldowns, [0, 0, 0]);
});

test('AOE center counts both enemies and keeps target on a hit-count tie', () => {
  const { w, h, target } = scene('mage');
  const second = w.entities.find(e => e.type === 'hero' && e.team !== h.team && e !== target);
  assert.ok(second);
  Object.assign(second, { alive: true, x: target.x + 3, y: target.y });
  assert.deepEqual(w._aoeCenter(h, target, 3, 15), { x: target.x, y: target.y, hits: 2 });
});

test('mage poke preserves mana after casting s1', () => {
  const low = scene('mage');
  low.h.mp = low.h.maxMp * .4;
  assert.equal(low.w._aiSkills(low.h, low.target, true, 'normal', 1, low.w._pokeSlots(low.h), true), undefined);
  assert.deepEqual(low.h.cooldowns, [0, 0, 0]);
  const enough = scene('mage');
  enough.h.mp = enough.h.maxMp * .6;
  assert.equal(enough.w._aiSkills(enough.h, enough.target, true, 'normal', 1, enough.w._pokeSlots(enough.h), true), true);
  assert.ok(enough.h.cooldowns[0] > 0);
});

test('assassin poke selects s2, not s1', () => {
  const { w, h, target } = scene('assassin');
  assert.equal(w._aiSkills(h, target, true, 'normal', 1, w._pokeSlots(h), true), true);
  assert.ok(h.cooldowns[1] > 0);
  assert.equal(h.cooldowns[0], 0);
});

test('a successful escape cast starts the ordinary cast gap', () => {
  const { w, h, target } = scene('mage', 3);
  assert.equal(w._escapeSkill(h, target, { x: -5, y: 5 }), true);
  assert.ok(h.cooldowns[1] > 0);
  assert.ok(h._nextCastAt > w.time);
});
