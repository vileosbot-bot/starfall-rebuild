import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

const EPS = 1e-8;
const approx = (actual, expected) => assert.ok(Math.abs(actual - expected) < EPS, `${actual} != ${expected}`);
const heroes = w => w.entities.filter(e => e.type === 'hero');
const earned = (w, unit, reason) => w.events.filter(e => e.type === 'gold' && e.unitId === unit.id && e.reason === reason).reduce((sum, e) => sum + e.amount, 0);
const epicAnnouncements = w => w.events.filter(e => e.type === 'announce' && e.key === 'epic_slain');
const breathJobs = (w, m) => w._pending.filter(j => j.kind === 'breath' && j.sourceId === m.id);
const finish = (w, source, target) => {
  w._damage(source, target, 1e7, 'true', 'attack');
  assert.equal(target.alive, false);
};

function scene(variant = 'mossback', team = 'blue') {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'tank' });
  w.time = 100;
  w._spawnWave();
  w._processPending();
  const camp = w._camps.find(c => c.variant === variant);
  w._spawnCamp(camp);
  const monsters = camp.members.map(id => w.getEntity(id));
  const monster = monsters[0];
  // Isolate personal XP from sharing; no movement ticks are needed for reward tests.
  for (const h of heroes(w)) Object.assign(h, { x: monster.x + 20, y: monster.y });
  const hero = heroes(w).find(h => h.team === team);
  const previous = heroes(w).find(h => h.team !== team);
  const minion = w.entities.find(e => e.type === 'minion' && e.team !== team);
  const allyMinion = w.entities.find(e => e.type === 'minion' && e.team === team);
  w._buildGrid();
  return { w, hero, previous, minion, allyMinion, camp, monster, monsters };
}

// GAP-070/071: NW @1888290; attribution survives multiple non-hero hits.
for (const [variant, team, personal, epic, xp, teamXp] of [
  ['abyss_drake', 'blue', 80, 90, 120, 160],
  ['star_colossus', 'red', 120, 120, 180, 0],
]) {
  test(`GAP-070/071: ${variant} non-hero last hit credits the latest hero and its team`, () => {
    const { w, hero, previous, minion, allyMinion, monster } = scene(variant, team);
    const before = new Map(heroes(w).map(h => [h.id, h.gold]));
    const allyAd = allyMinion.ad, allyHp = allyMinion.maxHp;
    w._damage(previous, monster, 1, 'true', 'attack');
    w._damage(hero, monster, 1, 'true', 'attack');
    w._damage(minion, monster, 1, 'true', 'attack');
    assert.equal(monster._lastAttackerId, minion.id, 'GAP-053 aggro attribution is unchanged');
    finish(w, minion, monster);
    assert.equal(hero.cs, 1);
    assert.equal(previous.cs, 0);
    assert.equal(earned(w, hero, 'monster'), personal);
    assert.equal(hero.level, 2);
    approx(hero.xp, xp + teamXp - 160);
    for (const h of heroes(w)) {
      assert.equal(h.gold - before.get(h.id), h.team === team ? epic + (h === hero ? personal : 0) : 0);
      if (h !== hero) {
        assert.equal(h.cs, 0);
        assert.equal(h.level, h.team === team && teamXp ? 2 : 1);
        assert.equal(h.xp, 0);
      }
    }
    const notices = epicAnnouncements(w);
    assert.equal(notices.length, 1);
    assert.deepEqual([notices[0].killerId, notices[0].team, notices[0].variant], [hero.id, team, variant]);
    if (variant === 'star_colossus') {
      assert.equal(w._blessing[team], w.time + 80);
      assert.equal(allyMinion._blessed, true);
      approx(allyMinion.ad, allyAd * 1.4);
      approx(allyMinion.maxHp, allyHp * 1.4);
    }
    assert.equal(w._blessing[previous.team], 0);
  });
}

test('GAP-070/071: a direct hero last hit takes priority over an earlier hero', () => {
  const { w, hero, previous, monster } = scene();
  w._damage(previous, monster, 1, 'true', 'attack');
  finish(w, hero, monster);
  assert.deepEqual([hero.cs, previous.cs, earned(w, hero, 'monster'), hero.xp], [1, 0, 54, 77]);
});

test('GAP-070: non-hero-only damage never fabricates a hero reward or an epic announcement', () => {
  const { w, minion, monster } = scene('star_colossus');
  const before = heroes(w).map(h => [h.gold, h.xp, h.cs]);
  w._damage(minion, monster, 1, 'true', 'attack');
  finish(w, minion, monster);
  assert.deepEqual(heroes(w).map(h => [h.gold, h.xp, h.cs]), before);
  assert.equal(epicAnnouncements(w).length, 0);
  assert.deepEqual(w._blessing, { blue: 0, red: 0 });
});

for (const [variant, key] of [['frost_golem', '_frostUntil'], ['ember_golem', '_burnUntil']]) {
  test(`GAP-071/072: living hero gets ${variant} reward, CS and 70-second buff`, () => {
    const { w, hero, monster } = scene(variant);
    finish(w, hero, monster);
    assert.deepEqual([hero.cs, earned(w, hero, 'monster'), hero.xp, hero[key]], [1, 97, 138, w.time + 70]);
    assert.equal(w.events.filter(e => e.type === 'buff' && e.team === hero.team).length, 1);
  });
  for (const direct of [true, false]) {
    test(`GAP-072: dead hero gets ${variant} reward without buff (${direct ? 'direct' : 'fallback'})`, () => {
      const { w, hero, minion, monster } = scene(variant);
      w._damage(hero, monster, 1, 'true', 'attack');
      hero.alive = false; hero.hp = 0;
      finish(w, direct ? hero : minion, monster);
      assert.deepEqual([hero.cs, earned(w, hero, 'monster'), hero.xp, hero[key]], [1, 97, 138, 0]);
      assert.equal(w.events.filter(e => e.type === 'buff' && e.team === hero.team).length, 0);
    });
  }
}

test('GAP-073: four level-scaled true-damage ticks at .5, 1, 1.5 and 2 seconds', () => {
  const { w, hero, previous: target } = scene();
  const start = w.time + .03;
  w.time = start;
  hero.level = 4;
  hero._burnUntil = start + 70;
  target.armor = target.mr = 10000;
  w._applyBasic(hero, target, 1, 'true', false);
  const hp = target.hp, tick = 14 + 3 * hero.level;
  approx(target._burn.until, start + 2);
  approx(target._burn.next, start + .5);
  for (const [elapsed, count] of [[.49, 0], [.5, 1], [.99, 1], [1, 2], [1.49, 2], [1.5, 3], [1.99, 3], [2 - 1e-10, 4], [2.5, 4], [3, 4]]) {
    w.time = start + elapsed;
    w._timers(target, 0);
    approx(target.hp, hp - count * tick);
  }
  assert.equal(target._burn, null);
});

test('GAP-074: red-buff slow is 15% for one second and does not shorten a longer slow', () => {
  const { w, hero, previous: target } = scene();
  hero._burnUntil = w.time + 70;
  w._applyBasic(hero, target, 1, 'true', false);
  assert.deepEqual([target.slowAmount, target.slowTimer], [.15, 1]);
  for (let i = 0; i < 20; i++) w._timers(target, .05);
  approx(target.slowTimer, 0);
  target.slowAmount = .3; target.slowTimer = 2;
  w._applyBasic(hero, target, 1, 'true', false);
  assert.deepEqual([target.slowAmount, target.slowTimer], [.3, 2]);
});

function castingDrake() {
  const fixture = scene('abyss_drake');
  const { w, hero, monster } = fixture;
  Object.assign(hero, { x: monster.x + 5, y: monster.y });
  w._buildGrid();
  w._damage(hero, monster, 1, 'true', 'attack');
  monster._specialAt = w.time;
  w._tickMonster(monster, 0);
  assert.equal(breathJobs(w, monster).length, 4);
  return fixture;
}

test('GAP-077: death removes all queued breath hits and the drake telegraph', () => {
  const { w, hero, monster } = castingDrake();
  const jobs = breathJobs(w, monster);
  assert.ok(w.effects.some(fx => fx.cone && fx.sourceId === monster.id));
  finish(w, hero, monster);
  assert.equal(breathJobs(w, monster).length, 0);
  assert.equal(monster._breathUntil, 0);
  assert.ok(!w.effects.some(fx => fx.cone && fx.sourceId === monster.id));
  const hp = hero.hp;
  // A stale job from a saved or already-held queue must still be harmless.
  w._pending.push(jobs[0]);
  w.time = jobs[0].at;
  w._processPending();
  assert.equal(hero.hp, hp);
  assert.equal(breathJobs(w, monster).length, 0);
});

test('GAP-077: a live breath hits; a later kill in pending processing cancels already-retained jobs', () => {
  const { w, hero, minion, monster } = castingDrake();
  const jobs = breathJobs(w, monster);
  const hp = hero.hp;
  w.time = jobs[0].at;
  w._processPending();
  assert.ok(hero.hp < hp, 'living drake breath still hits');
  const otherHp = minion.hp;
  // The future breath jobs have already been copied to remaining before this kill.
  w._pending.push({ kind: 'basic', at: w.time, sourceId: hero.id, targetId: monster.id, amount: 1e7, dtype: 'true', critical: false });
  w._pending.push({ kind: 'basic', at: w.time, sourceId: hero.id, targetId: minion.id, amount: 10, dtype: 'true', critical: false });
  w._processPending();
  assert.equal(monster.alive, false);
  assert.equal(breathJobs(w, monster).length, 0);
  assert.equal(minion.hp, otherHp - 10, 'unrelated pending attacks survive');
  const after = hero.hp;
  w.time = jobs.at(-1).at;
  w._processPending();
  assert.equal(hero.hp, after);
});

test('GAP-078: each camp member faces the map center at its own spawn and on return', () => {
  const { w } = scene();
  for (const camp of w._camps) {
    if (!camp.members.length) w._spawnCamp(camp);
    for (const id of camp.members) {
      const m = w.getEntity(id);
      approx(m.facing, Math.atan2(-m.y, -m.x));
      m.facing += 1;
      m._returning = true;
      m.targetId = null;
      m.x = m._home.x + .2; m.y = m._home.y;
      w._tickMonster(m, 0);
      assert.equal(m._returning, false);
      assert.equal(m.moveTarget, null);
      approx(m.facing, Math.atan2(-m._home.y, -m._home.x));
    }
  }
});
