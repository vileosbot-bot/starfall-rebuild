import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

const advance = (w, seconds) => { for (let i = 0; i < Math.round(seconds * 20); i++) w.step(.05); };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const pos = e => ({ x: e.x, y: e.y });

function spawn(w, variant) {
  const camp = w._camps.find(c => c.variant === variant);
  w._spawnCamp(camp);
  w._buildGrid();
  return camp.members.map(id => w.getEntity(id));
}

function scene(variant = 'glimwing') {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'tank' });
  const hero = w.player;
  const heroB = w.entities.find(e => e.type === 'hero' && e.team === hero.team && e.id !== hero.id && e.heroId !== 'mage');
  const monsters = spawn(w, variant);
  return { w, hero, heroB, monsters };
}

// orig-ref/index.html zW @1887000: proximity does not wake idle monsters.
test('GAP-050: nearby hero does not wake either idle glimwing', () => {
  const { w, hero, monsters } = scene();
  assert.equal(monsters.length, 2);
  const [m1] = monsters;
  Object.assign(hero, { x: m1.x, y: m1.y + 2 });
  w._buildGrid();
  const starts = monsters.map(pos);
  assert.equal(dist(hero, m1), 2);
  advance(w, 5);
  assert.ok(hero.alive);
  for (const [i, m] of monsters.entries()) {
    assert.equal(m.targetId, null);
    assert.ok(dist(m, starts[i]) < .05);
  }
});

// orig-ref/index.html DW @1886925: a hit wakes every idle member, not returning members.
test('GAP-051: one hit wakes both idle camp members', () => {
  const { w, hero, monsters: [m1, m2] } = scene();
  w._damage(hero, m1, 10, 'physical', 'attack');
  assert.equal(m1.targetId, hero.id);
  assert.equal(m2.targetId, hero.id);
});

test('GAP-051: a returning camp member is not woken by a hit on its campmate', () => {
  const { w, hero, monsters: [m1, m2] } = scene();
  m2._returning = true;
  w._damage(hero, m1, 10, 'physical', 'attack');
  assert.equal(m1.targetId, hero.id);
  assert.equal(m2.targetId, null);
  assert.equal(m2._returning, true);
  w._damage(hero, m2, 10, 'physical', 'attack');
  assert.equal(m2.targetId, null);
});

// orig-ref/index.html zW @1887000: valid current target wins over a new attacker.
test('GAP-052: a second attacker does not replace a live current target', () => {
  const { w, hero, heroB, monsters: [m1, m2] } = scene();
  w._damage(hero, m1, 10, 'physical', 'attack');
  assert.equal(m1.targetId, hero.id);
  w._damage(heroB, m1, 10, 'physical', 'attack');
  assert.equal(m1.targetId, hero.id);
  assert.equal(m2.targetId, hero.id);
  assert.equal(m1._lastAttackerId, heroB.id);
});

test('GAP-052: a new hit retargets when the current target is dead', () => {
  const { w, hero, heroB, monsters: [m1] } = scene();
  w._damage(hero, m1, 10, 'physical', 'attack');
  assert.equal(m1.targetId, hero.id);
  hero.hp = 0; hero.alive = false;
  w._damage(heroB, m1, 10, 'physical', 'attack');
  assert.equal(m1.targetId, heroB.id);
  assert.equal(m1._lastAttackerId, heroB.id);
});

// Place heroes on the river diagonal, outside body-contact range at distance 7.
function placeOnRiver(w, e, origin, distance) {
  const d = distance / Math.SQRT2;
  Object.assign(e, { x: origin.x + d, y: origin.y + d });
  w._buildGrid();
}

function idleDrake() {
  const { w, hero, monsters: [drake] } = scene('abyss_drake');
  advance(w, 10);
  return { w, hero, drake };
}

function engagedDrake() {
  const { w, hero, drake } = idleDrake();
  placeOnRiver(w, hero, drake, 7);
  w._damage(hero, drake, 10, 'physical', 'attack');
  advance(w, .1);
  return { w, hero, drake };
}

// orig-ref/index.html zW @1887000: idle time never starts the first-breath clock.
test('GAP-064: a drake idle for ten seconds has no special timer', () => {
  const { w, drake } = idleDrake();
  assert.ok(w.time >= 10 - 1e-8);
  assert.equal(drake.targetId, null);
  assert.equal(drake._specialAt, -1);
});

test('GAP-064: the first breath is due four seconds after combat begins', () => {
  const { w, hero, drake } = engagedDrake();
  assert.equal(drake.targetId, hero.id);
  assert.ok(Math.abs(drake._specialAt - (w.time + 4)) < .15);
});

test('GAP-064: leashing resets the first-breath timer', () => {
  const { w, hero, drake } = engagedDrake();
  assert.ok(Math.abs(drake._specialAt - (w.time + 4)) < .15);
  // Start away from home so the returning state cannot finish on its entry tick.
  placeOnRiver(w, drake, drake._home, 4);
  placeOnRiver(w, hero, drake._home, 31);
  w.step(.05);
  assert.equal(drake.targetId, null);
  assert.equal(drake._returning, true);
  assert.equal(drake._specialAt, -1);
  advance(w, .95);
  assert.equal(drake._specialAt, -1);
});

// orig-ref/index.html PW @1886399: locked facing and no chase/basic attack during breath.
test('GAP-066: breath holds its position and direction for 1.7 seconds', () => {
  const { w, hero, monsters: [drake] } = scene('abyss_drake');
  // r222 GAP-065: start inside the 6.5 trigger radius but outside basic-attack range.
  placeOnRiver(w, hero, drake, 6);
  w._damage(hero, drake, 10, 'physical', 'attack');
  drake._specialAt = w.time;
  const start = pos(drake), heroStart = pos(hero);
  const facing = Math.atan2(hero.y - drake.y, hero.x - drake.x);
  w.step(.05);
  assert.ok(Math.abs(drake._breathUntil - (w.time + 1.7)) < 1e-8);
  assert.equal(drake.facing, facing);
  assert.ok(dist(drake, start) < .01);
  assert.equal(drake.attackTimer, 0);
  advance(w, .5);
  assert.equal(drake.facing, facing);
  assert.ok(dist(drake, start) < .01);
  // Change facing and enter basic-attack range while breath is still active.
  placeOnRiver(w, hero, start, -3.5);
  assert.ok(dist(hero, drake) < drake.range + hero.radius);
  advance(w, .7);
  assert.equal(drake.facing, facing);
  assert.ok(dist(drake, start) < .01);
  assert.equal(drake.attackTimer, 0);
  assert.equal(w._pending.some(job => job.kind === 'basic' && job.sourceId === drake.id), false);
  Object.assign(hero, heroStart); w._buildGrid();
  advance(w, .6);
  assert.ok(w.time >= drake._breathUntil);
  assert.ok(dist(drake, hero) < dist(start, hero));
});

// orig-ref/index.html iS @1902619: epic monsters reject stun but accept slow.
test('GAP-075: epic stun immunity does not remove slow or normal-monster stun', () => {
  const { w, hero, monsters: [drake] } = scene('abyss_drake');
  const [colossus] = spawn(w, 'star_colossus');
  const [glimwing] = spawn(w, 'glimwing');
  assert.notEqual(hero.heroId, 'mage');
  w._skillHit(hero, drake, 10, 'physical', { stun: 1 });
  assert.equal(drake.stunTimer, 0);
  w._skillHit(hero, colossus, 10, 'physical', { stun: 1 });
  assert.equal(colossus.stunTimer, 0);
  w._skillHit(hero, glimwing, 10, 'physical', { stun: 1 });
  assert.equal(glimwing.stunTimer, 1);
  w._skillHit(hero, drake, 10, 'physical', { slow: .3, slowDur: 1 });
  assert.ok(drake.slowTimer > 0);
});
