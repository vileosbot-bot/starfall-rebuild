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
    assert.equal(m.targetId, a.id);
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
    assert.ok(w._basicAttack(m, a));
    // r221 (GAP-044): flight starts at windup completion, even if the tick ends later.
    const launchAt = w.time + .245;
    w.time += .25;
    w._tickMinion(m, .25);
    const shot = w._pending.find(p => p.kind === 'basic' && p.sourceId === m.id && p.targetId === a.id);
    assert.ok(shot);
    close(shot.at - launchAt, dist / speed);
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

test('GAP-033: same-type candidates compare edge distance', () => {
  const { w } = scene();
  const m = spawn(w, 'blue', 0);
  spawn(w, 'red', 5);
  const siege = spawn(w, 'red', 5.2, 0, 'siege');
  think(w, m);
  assert.equal(m.targetId, siege.id);
});

test('GAP-033: a new minion cannot displace a held hero within 11', () => {
  const { w, foe } = scene();
  const m = spawn(w, 'blue', 0);
  place(foe, 4);
  think(w, m);
  assert.equal(m.targetId, foe.id);
  const a = spawn(w, 'red', 3);
  place(m, 0); place(foe, 11);
  think(w, m);
  assert.equal(m.targetId, foe.id);
  place(m, 0); place(foe, 11.1);
  think(w, m);
  assert.equal(m.targetId, a.id);
});

test('GAP-034: minion aggression holds through two seconds then forces fresh selection', () => {
  const { w, hero } = scene();
  w.time = 10;
  const m = spawn(w, 'blue', 0), near = spawn(w, 'red', 4), attacker = spawn(w, 'red', 7);
  think(w, m);
  assert.equal(m.targetId, near.id);
  w._damage(attacker, hero, 10);
  assert.equal(attacker._hitHeroAt, 10);
  assert.equal(hero._damagers.has(attacker.id), false);
  for (const time of [10, 12, 12.25]) {
    w.time = time;
    place(m, 0);
    think(w, m);
    assert.equal(m.targetId, time <= 12 ? attacker.id : near.id);
  }
});

test('GAP-034: helping keeps a valid attacker while another qualifies, then switches on loss', () => {
  const { w, hero, foe } = scene();
  const m = spawn(w, 'blue', 0), a = spawn(w, 'red', 7);
  place(foe, 3);
  w._damage(a, hero, 10);
  think(w, m);
  assert.equal(m.targetId, a.id);
  w.time = 1;
  w._damage(foe, hero, 10);
  for (const time of [1, 2.25]) {
    w.time = time;
    place(m, 0);
    think(w, m);
    assert.equal(m.targetId, a.id);
  }
  place(m, 0); place(a, 12);
  think(w, m);
  assert.equal(m.targetId, foe.id);
});

test('GAP-047: killing the colossus grants 80s to living allied minions only', () => {
  const w = world();
  w.time = 300;
  const hero = w.player;
  const a = spawn(w, hero.team, 0), dead = spawn(w, hero.team, 2), enemy = spawn(w, 'red', 5);
  a.hp -= 70;
  dead.alive = false; dead.hp = 0;
  w._spawnCamp(w._camps.find(c => c.variant === 'star_colossus'));
  const boss = w.entities.at(-1);
  w._buildGrid();
  w._damage(hero, boss, 1e7, 'true', 'skill');
  assert.equal(boss.alive, false);
  assert.equal(w._blessing[hero.team], 380);
  close(a.maxHp, a._baseMaxHp * 1.4); close(a.hp, a.maxHp - 70); close(a.ad, a._baseAd * 1.4);
  for (const other of [dead, enemy]) {
    close(other.maxHp, other._baseMaxHp); close(other.ad, other._baseAd);
  }
  assert.equal(dead.hp, 0);
});

test('GAP-033/034: hero outranks a closer tower until it attacks, then nearest edge wins', () => {
  const { w, hero, foe } = scene();
  const m = spawn(w, 'blue', 0);
  const tower = w._buildings.find(t => t.type === 'tower' && t.team === 'red' && t.tier === 1);
  w.entities.push(tower);
  tower.visibleTo.blue = true;
  place(tower, 5); place(foe, 8);
  think(w, m);
  assert.equal(m.targetId, foe.id);
  place(m, 0);
  const a = spawn(w, 'red', 4.5);
  w._buildGrid();
  w._damage(a, hero, 10);
  w._damage(tower, hero, 10);
  assert.ok(tower.x - tower.radius < a.x - a.radius);
  think(w, m);
  assert.equal(m.targetId, tower.id);
});
