import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const scene = (variant = 'glimwing') => {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'tank' });
  const hero = w.player;
  const heroB = w.entities.find(e => e.type === 'hero' && e.team === hero.team && e.id !== hero.id && e.heroId !== 'mage');
  const camp = w._camps.find(c => c.variant === variant);
  w._spawnCamp(camp);
  w._buildGrid();
  return { w, hero, heroB, camp, monsters: camp.members.map(id => w.getEntity(id)) };
};

function holdMonster(monster) {
  // Keep the state-machine tick deterministic while still allowing _setGoal calls.
  monster.stunTimer = 1;
}

// orig-ref/index.html GAP-048 / GAP-049: quadrant-adjusted pair offsets and per-member home.
test('GAP-048/049: glimwing members spawn at their own homes around a shared camp center', () => {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'tank' });
  const camps = w._camps.filter(c => c.variant === 'glimwing');
  for (const camp of camps) {
    w._spawnCamp(camp);
    const [first, second] = camp.members.map(id => w.getEntity(id));
    const sx = camp.x < 0 ? -1 : 1, sy = camp.y < 0 ? -1 : 1;
    assert.ok(Math.abs(first.x - (camp.x - sx)) < 1e-9);
    assert.ok(Math.abs(first.y - (camp.y - .2 * sy)) < 1e-9);
    assert.ok(Math.abs(second.x - (camp.x + sx)) < 1e-9);
    assert.ok(Math.abs(second.y - (camp.y + .3 * sy)) < 1e-9);
    for (const member of [first, second]) {
      assert.deepEqual(member._home, { x: member.x, y: member.y });
      assert.deepEqual(member._campHome, { x: camp.x, y: camp.y });
    }
    assert.notDeepEqual(first._home, first._campHome);
    assert.notDeepEqual(second._home, second._campHome);
  }
});

test('GAP-049: each returning glimwing member routes to its own spawn point', () => {
  const { w, camp, monsters: [, monster] } = scene('glimwing');
  monster._returning = true;
  monster.targetId = null;
  monster.x = monster._home.x + 2;
  monster.y = monster._home.y;
  holdMonster(monster);
  w._tickMonster(monster, .05);
  assert.deepEqual(monster.moveTarget, monster._home);
  assert.notDeepEqual(monster.moveTarget, { x: camp.x, y: camp.y });
});

// GAP-053: a recent valid attacker takes over after the current target becomes invalid.
test('GAP-053: recent valid last attacker takes over an invalid target inside the camp', () => {
  const { w, hero, heroB, monsters: [monster], camp } = scene('mossback');
  Object.assign(hero, { x: camp.x + 1, y: camp.y });
  Object.assign(heroB, { x: camp.x + 2, y: camp.y });
  w._buildGrid();
  w._damage(hero, monster, 10, 'physical', 'attack');
  w._damage(heroB, monster, 10, 'physical', 'attack');
  assert.equal(monster.targetId, hero.id, 'a valid current target is not replaced by the second hit');
  assert.equal(monster._lastAttackerId, heroB.id);
  hero.invulnerableTimer = 1;
  holdMonster(monster);
  w._tickMonster(monster, .05);
  assert.equal(monster.targetId, heroB.id);
  assert.equal(monster._returning, false);
});

// GAP-053: no takeover is allowed after the 2.5-second attacker window expires.
test('GAP-053: stale last attacker does not prevent return to camp', () => {
  const { w, hero, monsters: [monster], camp } = scene('mossback');
  Object.assign(hero, { x: camp.x + 1, y: camp.y });
  w._buildGrid();
  w._damage(hero, monster, 10, 'physical', 'attack');
  hero.invulnerableTimer = 1;
  monster.x = monster._home.x + 1;
  w.time = monster.lastHitTime + 2.51;
  holdMonster(monster);
  w._tickMonster(monster, .05);
  assert.equal(monster.targetId, null);
  assert.equal(monster._returning, true);
});

// GAP-053: a recent attacker outside the 9-unit camp radius is not eligible to take over.
test('GAP-053: last attacker outside camp radius cannot take over', () => {
  const { w, hero, heroB, monsters: [monster], camp } = scene('mossback');
  Object.assign(hero, { x: camp.x + 1, y: camp.y });
  Object.assign(heroB, { x: camp.x + 9.5, y: camp.y });
  w._buildGrid();
  w._damage(hero, monster, 10, 'physical', 'attack');
  w._damage(heroB, monster, 10, 'physical', 'attack');
  hero.invulnerableTimer = 1;
  monster.x = monster._home.x + 1;
  holdMonster(monster);
  w._tickMonster(monster, .05);
  assert.equal(monster.targetId, null);
  assert.equal(monster._returning, true);
});

test('GAP-053: monster outside the 9-unit camp radius cannot take over a recent attacker', () => {
  const { w, hero, heroB, monsters: [monster], camp } = scene('mossback');
  Object.assign(hero, { x: camp.x + 1, y: camp.y });
  Object.assign(heroB, { x: camp.x + 2, y: camp.y });
  Object.assign(monster, { x: camp.x + 9.5, y: camp.y });
  w._buildGrid();
  w._damage(hero, monster, 10, 'physical', 'attack');
  w._damage(heroB, monster, 10, 'physical', 'attack');
  hero.invulnerableTimer = 1;
  holdMonster(monster);
  w._tickMonster(monster, .05);
  assert.equal(monster.targetId, null);
  assert.equal(monster._returning, true);
});

// GAP-054: current target validation uses _validTarget every monster tick.
for (const [label, invalidate] of [
  ['invulnerable', hero => { hero.invulnerableTimer = 1; }],
  ['untargetable', (hero, w) => { hero._untargetableUntil = w.time + 1; }],
  ['not visible to neutral source', hero => { hero.visibleTo.neutral = false; }]
]) {
  test(`GAP-054: ${label} target is cleared immediately`, () => {
    const { w, hero, monsters: [monster] } = scene('mossback');
    monster.targetId = hero.id;
    monster.x = monster._home.x + 1;
    monster._lastAttackerId = null;
    monster.lastHitTime = -100;
    invalidate(hero, w);
    holdMonster(monster);
    w._tickMonster(monster, .05);
    assert.equal(monster.targetId, null);
    assert.equal(monster._returning, true);
  });
}

// GAP-049 / GAP-056: target leash is measured from camp center, at 12 units.
test('GAP-056: target at 11.5 from camp center stays aggroed even when farther from member home', () => {
  const { w, hero, camp, monsters: [, monster] } = scene('glimwing');
  Object.assign(monster, { x: camp.x, y: camp.y });
  const sx = camp.x < 0 ? -1 : 1, sy = camp.y < 0 ? -1 : 1;
  Object.assign(hero, { x: camp.x - sx * 11.5, y: camp.y });
  assert.ok(Math.abs(dist(hero, camp) - 11.5) < 1e-8);
  assert.ok(dist(hero, monster._home) > 12, 'fixture distinguishes _campHome from the member home');
  monster.targetId = hero.id;
  holdMonster(monster);
  w._tickMonster(monster, .05);
  assert.equal(monster.targetId, hero.id);
  assert.equal(monster._returning, false);
});

test('GAP-052/056: a second hit keeps both members on a target at the camp leash boundary', () => {
  const { w, hero, heroB, camp, monsters } = scene('glimwing');
  const sx = camp.x < 0 ? -1 : 1;
  Object.assign(hero, { x: camp.x - sx * 12, y: camp.y });
  Object.assign(heroB, { x: camp.x + 2, y: camp.y });
  w._damage(hero, monsters[0], 10);
  w._damage(heroB, monsters[1], 10);
  assert.deepEqual(monsters.map(m => m.targetId), [hero.id, hero.id]);
});

test('GAP-056: target at 12.5 from camp center triggers leash return', () => {
  const { w, hero, camp, monsters: [monster] } = scene('mossback');
  Object.assign(monster, { x: camp.x + 1, y: camp.y });
  Object.assign(hero, { x: camp.x + 12.5, y: camp.y });
  monster.targetId = hero.id;
  monster._lastAttackerId = null;
  holdMonster(monster);
  w._tickMonster(monster, .05);
  assert.equal(monster.targetId, null);
  assert.equal(monster._returning, true);
});

// GAP-057 / GAP-059: per-second healing rates are fractions of maximum HP.
test('GAP-057: returning monster heals 0.25 max HP per second', () => {
  const { w, monsters: [monster] } = scene('mossback');
  monster._returning = true;
  monster.targetId = null;
  monster.hp = monster.maxHp * .4;
  monster.x = monster._home.x + 2;
  holdMonster(monster);
  const before = monster.hp;
  w._tickMonster(monster, 1);
  assert.ok(Math.abs(monster.hp - (before + monster.maxHp * .25)) < 1e-8);
});

test('GAP-059: idle monster heals 0.05 max HP per second', () => {
  const { w, monsters: [monster] } = scene('mossback');
  monster._returning = false;
  monster.targetId = null;
  monster.hp = monster.maxHp * .4;
  holdMonster(monster);
  const before = monster.hp;
  w._tickMonster(monster, 1);
  assert.ok(Math.abs(monster.hp - (before + monster.maxHp * .05)) < 1e-8);
});

// GAP-058: returning ends on proximity to individual spawn point, not full health.
test('GAP-058: reaching 0.3 from own home ends return before full health', () => {
  const { w, monsters: [monster] } = scene('mossback');
  monster._returning = true;
  monster.targetId = null;
  monster.x = monster._home.x + .25;
  monster.y = monster._home.y;
  monster.hp = monster.maxHp * .4;
  holdMonster(monster);
  w._tickMonster(monster, .05);
  assert.equal(monster._returning, false);
  assert.equal(monster.moveTarget, null);
  assert.ok(monster.hp < monster.maxHp);
});

// GAP-060: an idle monster displaced by more than 0.6 returns using normal path movement.
test('GAP-060: idle monster more than 0.6 from home moves back toward its spawn', () => {
  const { w, monsters: [monster] } = scene('mossback');
  monster.targetId = null;
  monster._returning = false;
  monster.x = monster._home.x + 1;
  monster.y = monster._home.y;
  const before = dist(monster, monster._home);
  w._tickMonster(monster, .05);
  assert.ok(dist(monster, monster._home) < before);
  assert.ok(monster.moveTarget, 'normal path goal is installed');
});
