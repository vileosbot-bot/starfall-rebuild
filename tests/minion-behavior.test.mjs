import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function world() {
  return new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'tank' });
}

function scene() {
  const w = world();
  const hero = w.entities.find(e => e.type === 'hero' && e.team === 'blue');
  const foe = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  w.entities = [hero, foe];
  Object.assign(hero, { x: 0, y: 2 });
  Object.assign(foe, { x: 30, y: -30 });
  foe.visibleTo.blue = true;
  return { w, hero, foe };
}

function spawn(w, team, x, y = 0, variant = 'melee') {
  w._spawnMinion({ team, lane: 'mid', variant, x, y });
  return w.entities.at(-1);
}

function think(w, e) {
  e._think = 0;
  w._buildGrid();
  w._tickMinion(e, .05);
}

function place(e, x, y = 0) { Object.assign(e, { x, y }); }

test('GAP-033: closer hero does not outrank nearest enemy minion', () => {
  const { w, foe } = scene();
  const m = spawn(w, 'blue', 0), a = spawn(w, 'red', 7);
  spawn(w, 'red', -7.5);
  place(foe, 3);
  assert.ok(w._validTarget(m, foe));
  think(w, m);
  assert.equal(m.targetId, a.id);
});

test('GAP-032: acquisition uses edge distance', () => {
  const { w } = scene();
  const m = spawn(w, 'blue', 0), a = spawn(w, 'red', 9);
  assert.equal(a.radius, .5);
  think(w, m);
  assert.equal(m.targetId, null);
  place(m, 0); place(a, 8.4);
  think(w, m);
  assert.equal(m.targetId, a.id);
});

test('GAP-034: actual hero damage overrides held minion and expires', () => {
  const { w, hero, foe } = scene();
  w.time = 10;
  const m = spawn(w, 'blue', 0), a = spawn(w, 'red', 7);
  place(foe, 3);
  think(w, m);
  assert.equal(m.targetId, a.id);
  const hp = hero.hp;
  w._damage(foe, hero, 10);
  assert.ok(hero.hp < hp);
  assert.equal(foe._hitHeroAt, w.time);
  assert.equal(foe._hitHeroTeam, hero.team);
  place(m, 0);
  think(w, m);
  assert.equal(m.targetId, foe.id);
  foe._hitHeroAt = w.time - 3;
  place(m, 0);
  think(w, m);
  assert.equal(m.targetId, a.id);
});

test('GAP-035: held target stays at 11 and is dropped beyond 11', () => {
  const { w } = scene();
  const m = spawn(w, 'blue', 0), a = spawn(w, 'red', 7);
  think(w, m);
  assert.equal(m.targetId, a.id);
  const b = spawn(w, 'red', 4);
  place(m, 0); place(a, 11);
  think(w, m);
  assert.equal(m.targetId, a.id);
  place(m, 0); place(a, 11.1);
  think(w, m);
  assert.equal(m.targetId, b.id);
});

test('GAP-036: off-lane minion drops hero even during helping', () => {
  const { w, hero, foe } = scene();
  const m = spawn(w, 'blue', 0);
  place(foe, 3);
  think(w, m);
  assert.equal(m.targetId, foe.id);
  place(m, 10, 10); place(foe, 13, 10);
  w._buildGrid();
  w._damage(foe, hero, 10);
  assert.equal(foe._hitHeroTeam, hero.team);
  think(w, m);
  assert.equal(m.targetId, null);
  place(m, 10, 10);
  const a = spawn(w, 'red', 17, 10);
  think(w, m);
  assert.equal(m.targetId, a.id);
});

test('GAP-037: dead target clears without waiting for think', () => {
  const { w } = scene();
  const m = spawn(w, 'blue', 0), a = spawn(w, 'red', 5);
  think(w, m);
  assert.equal(m.targetId, a.id);
  a.alive = false; a.hp = 0;
  w._buildGrid(); w._tickMinion(m, .05);
  assert.ok(m._think > 0);
  assert.equal(m.targetId, null);
});

test('GAP-046: stunned minion does not retarget, attack or move', () => {
  const { w } = scene();
  const m = spawn(w, 'blue', 0), a = spawn(w, 'red', 4);
  think(w, m);
  assert.equal(m.targetId, a.id);
  place(m, 0); place(a, 2);
  m.stunTimer = 1;
  const b = spawn(w, 'red', 1.5), hp = a.hp, bhp = b.hp;
  const basicAttack = w._basicAttack, move = w._move;
  w._basicAttack = () => assert.fail('stunned minion attempted an attack');
  w._move = () => assert.fail('stunned minion attempted to move');
  try {
    think(w, m);
    assert.equal(m.targetId, a.id);
    assert.ok(m._think <= 0);
    assert.equal(a.hp, hp); assert.equal(b.hp, bhp);
    assert.deepEqual([m.x, m.y], [0, 0]);
    a.alive = false; a.hp = 0;
    think(w, m);
    assert.equal(m.targetId, null);
  } finally {
    w._basicAttack = basicAttack; w._move = move;
  }
});

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

function grantBlessing(w, team) {
  w._blessing[team] = w.time + 80;
  w._applyBlessing(team, true);
}

test('GAP-045: siege and ranged pending projectiles use 14 and 18', () => {
  for (const [variant, dist, speed] of [['siege', 8, 14], ['ranged', 6, 18]]) {
    const { w } = scene();
    const m = spawn(w, 'blue', 0, 0, variant), a = spawn(w, 'red', dist);
    w._buildGrid();
    w._basicAttack(m, a);
    const shot = w._pending.find(p => p.kind === 'basic' && p.sourceId === m.id && p.targetId === a.id);
    assert.ok(shot);
    close(shot.at - w.time, dist / speed);
  }
});

test('GAP-047: blessing updates existing and newborn minions without stacking', () => {
  const { w } = scene();
  const a = spawn(w, 'blue', 0), enemy = spawn(w, 'red', 20);
  const legacy = spawn(w, 'blue', -20);
  delete legacy._baseMaxHp; delete legacy._baseAd;
  const baseHp = a.maxHp, baseAd = a.ad, enemyHp = enemy.maxHp, enemyAd = enemy.ad;
  const legacyHp = legacy.maxHp, legacyAd = legacy.ad;
  a.hp = baseHp * .5;
  grantBlessing(w, 'blue');
  assert.equal(a._blessed, true);
  close(a.maxHp, baseHp * 1.4); close(a.ad, baseAd * 1.4);
  close(a.hp, baseHp * .5 + (a.maxHp - baseHp));
  assert.equal(enemy._blessed, false);
  close(enemy.maxHp, enemyHp); close(enemy.ad, enemyAd);
  close(legacy.maxHp, legacyHp); close(legacy.hp, legacyHp); close(legacy.ad, legacyAd);
  w.time += 1;
  const b = spawn(w, 'blue', -7);
  assert.equal(b._blessed, true);
  close(b.maxHp, b._baseMaxHp * 1.4); close(b.ad, b._baseAd * 1.4); close(b.hp, b.maxHp);
  const oldHp = a.hp, newbornHp = b.hp;
  grantBlessing(w, 'blue');
  assert.equal(w._blessing.blue, w.time + 80);
  for (const m of [a, b]) {
    close(m.maxHp, m._baseMaxHp * 1.4); close(m.ad, m._baseAd * 1.4);
  }
  close(a.hp, oldHp); close(b.hp, newbornHp);
});

test('GAP-047: step expires blessing and clamps HP; later spawns are unboosted', () => {
  const w = world();
  const hero = w.entities.find(e => e.type === 'hero' && e.team === 'blue');
  const a = spawn(w, 'blue', hero.x, hero.y);
  grantBlessing(w, 'blue');
  const b = spawn(w, 'blue', hero.x + 1, hero.y);
  assert.equal(a._blessed, true); assert.equal(b._blessed, true);
  a.hp = a.maxHp; b.hp = b._baseMaxHp * .6;
  a.stunTimer = 1; b.stunTimer = 1;
  const woundedHp = b.hp;
  w.time = w._blessing.blue - .025;
  w._buildGrid(); w.step(.05);
  assert.equal(w._blessing.blue, 0);
  for (const m of [a, b]) {
    assert.equal(m._blessed, false);
    close(m.maxHp, m._baseMaxHp); close(m.ad, m._baseAd);
  }
  close(a.hp, a._baseMaxHp); close(b.hp, woundedHp);
  const c = spawn(w, 'blue', hero.x, hero.y + 1);
  assert.equal(c._blessed, false);
  close(c.maxHp, c._baseMaxHp); close(c.ad, c._baseAd); close(c.hp, c.maxHp);
});

test('losing a chase immediately resumes the lane despite navigation cooldown', () => {
  const { w } = scene();
  const m = spawn(w, 'blue', 0), enemy = spawn(w, 'red', -6);
  think(w, m);
  assert.equal(m.moveTarget.x, -6);
  enemy.alive = false;
  w._tickMinion(m, .05);
  assert.equal(m.targetId, null);
  assert.ok(m.moveTarget.x > 0);
});

test('helping redirects a moving minion and expiry restores its push', () => {
  const { w, hero, foe } = scene();
  const m = spawn(w, 'blue', 0), enemy = spawn(w, 'red', 6);
  place(foe, -5);
  think(w, m);
  w._damage(foe, hero, 10);
  think(w, m);
  assert.equal(m.moveTarget.x, foe.x);
  w.time = 2.001;
  think(w, m);
  assert.equal(m.moveTarget.x, enemy.x);
});
