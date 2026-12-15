import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const fixture = () => new World({ heroId: 'tank', noBots: true, noSpawns: true, autoBuy: false });
const shots = (w, source) => w._pending.filter(job => job.kind === 'basic' && job.sourceId === source.id);
const place = (h, source, d) => { h.x = source.x + d; h.y = source.y; };
function monsterScene(variant = 'glimwing') {
  const w = fixture();
  w.time = 100;
  const camp = w._camps.find(c => c.variant === variant);
  w._spawnCamp(camp);
  const m = w.getEntity(camp.members[0]), h = w.player;
  const b = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  place(h, m, 1.5);
  place(b, m, -1.5);
  Object.assign(h, { hp: 20000, maxHp: 20000, armor: 0, mr: 0, items: [] });
  w._buildGrid();
  w._damage(h, m, 10, 'true');
  assert.equal(m.targetId, h.id);
  return { w, m, h, b, camp };
}
function structureScene(type) {
  const w = fixture();
  w.time = 100;
  const e = w.entities.find(u => u.type === type && u.team === 'blue' && (type === 'core' || u.lane === 'mid' && u.tier === 1));
  const [a, b, ...others] = w.entities.filter(u => u.type === 'hero' && u.team === 'red');
  for (const h of [a, b]) {
    Object.assign(h, { hp: 20000, maxHp: 20000, armor: 0, mr: 0, items: [] });
    h.visibleTo.blue = true;
  }
  for (const h of others) h.alive = false;
  place(a, e, 8);
  place(b, e, 2);
  b.alive = false;
  w._buildGrid();
  return { w, e, a, b };
}

// GAP-062: ij @1899475, tW @1870944, all six base speeds yield .245s.
test('GAP-062: six monster variants wind up for .245s, then hit or launch exactly once', () => {
  for (const variant of ['mossback', 'glimwing', 'frost_golem', 'ember_golem', 'abyss_drake', 'star_colossus']) {
    const { w, m, h } = monsterScene(variant);
    const hp = h.hp, start = w.time, effectCount = w.effects.length;
    w._tickMonster(m, 0);
    close(m._basicWindup.at, start + .245);
    close(m.attackTimer, 1 / m.attackSpeed);
    assert.equal(m._basicWindup.targetId, h.id);
    assert.equal(h.hp, hp);
    assert.equal(shots(w, m).length, 0);
    assert.equal(w.effects.length, effectCount);
    assert.equal(w._basicAttack(m, h), false, 'no duplicate windup');
    const position = [m.x, m.y];
    w.time = start + .244;
    w._tickMonster(m, 0);
    w._processPending();
    assert.deepEqual([m.x, m.y], position);
    assert.equal(h.hp, hp);
    assert.equal(shots(w, m).length, 0);
    w.time = start + .245;
    w._tickMonster(m, 0);
    assert.equal(m._basicWindup, null);
    if (m.range > 3) {
      const [shot] = shots(w, m);
      assert.equal(shots(w, m).length, 1);
      assert.equal(shot.targetId, h.id);
      close(shot.at, start + .245 + 1.5 / 18);
      assert.equal(shot.flight.speed, 18);
      assert.equal(h.hp, hp);
      // GAP-251: static contact is earlier than the initial center ETA.
      const hitAt = start + .245 + (1.5 - h.radius * .5) / 18;
      w.time = hitAt - .001;
      w._processPending();
      assert.equal(h.hp, hp);
      assert.deepEqual(shots(w, m), [shot]);
      w.time = hitAt;
      w._processPending();
      assert.equal(shots(w, m).length, 0);
    } else {
      assert.equal(shots(w, m).length, 0);
    }
    close(hp - h.hp, m.ad);
    const after = h.hp;
    w._tickMonster(m, 0);
    w._processPending();
    assert.equal(h.hp, after, variant);
  }
});

test('GAP-062: locked monster target is retained at +2 and cancelled beyond it, before release', () => {
  for (const beyond of [0, .001]) {
    const { w, m, h } = monsterScene();
    const hp = h.hp, start = w.time;
    w._tickMonster(m, 0);
    place(h, m, m.range + h.radius + 2 + beyond);
    w.time = start + .1;
    w._buildGrid();
    w._tickMonster(m, 0);
    if (beyond) {
      assert.equal(m._basicWindup, null);
      assert.equal(m.attackTimer, 0);
      assert.equal(shots(w, m).length, 0);
      assert.equal(h.hp, hp);
      place(h, m, 1.5);
      w._tickMonster(m, 0);
      close(m._basicWindup.at, w.time + .245);
    } else {
      assert.equal(m._basicWindup.targetId, h.id);
      w.time = start + .245;
      w._tickMonster(m, 0);
      assert.equal(shots(w, m).length, 1);
      assert.equal(shots(w, m)[0].targetId, h.id);
      assert.equal(h.hp, hp);
    }
  }
});

test('GAP-062: recent attacker takeover discards the old windup and starts a fresh one immediately', () => {
  const { w, m, h, b, camp } = monsterScene();
  const start = w.time;
  w._tickMonster(m, 0);
  w.time += .1;
  w._damage(b, m, 10, 'true');
  assert.equal(m.targetId, h.id, 'live target retained until leash validation');
  h.x = camp.x + 12.001; h.y = camp.y;
  w._buildGrid();
  w._tickMonster(m, 0);
  assert.equal(m.targetId, b.id);
  assert.equal(m._basicWindup.targetId, b.id);
  close(m._basicWindup.at, start + .1 + .245);
  w.time = start + .245;
  w._tickMonster(m, 0);
  assert.equal(shots(w, m).length, 0, 'cancelled target cannot launch');
  w.time = start + .1 + .245;
  w._tickMonster(m, 0);
  assert.equal(shots(w, m).length, 1);
  assert.equal(shots(w, m)[0].targetId, b.id);
});

test('GAP-062: leash clears residual cooldown after a released hit; return and wake do not inherit it', () => {
  const { w, m, h, camp } = monsterScene('mossback');
  w._tickMonster(m, 0);
  w.time += .245;
  w._tickMonster(m, 0);
  assert.equal(m._basicWindup, null);
  assert.ok(m.attackTimer > 0, 'released attack still has cooldown');
  h.x = camp.x + 12.01; h.y = camp.y;
  m.x = m._home.x + 1;
  w._buildGrid();
  w._tickMonster(m, 0);
  assert.equal(m.targetId, null);
  assert.equal(m._returning, true);
  assert.equal(m.attackTimer, 0);
  assert.equal(m._basicWindup, null);
  Object.assign(m, m._home);
  w._tickMonster(m, 0);
  assert.equal(m._returning, false);
  assert.equal(m.attackTimer, 0);
  // Simulate residual state from an older save while idle: wake must clear it too.
  m.attackTimer = .7;
  place(h, m, 1.5);
  w._buildGrid();
  w._damage(h, m, 10, 'true');
  assert.equal(m.attackTimer, 0);
  w._tickMonster(m, 0);
  assert.equal(m._basicWindup.targetId, h.id);
  close(m._basicWindup.at, w.time + .245);
});

test('GAP-062: a dead or untargetable monster target cancels before the release deadline', () => {
  for (const mode of ['death', 'untargetable']) {
    const { w, m, h } = monsterScene();
    const start = w.time, hp = h.hp;
    w._tickMonster(m, 0);
    if (mode === 'death') h.alive = false;
    else h._untargetableUntil = start + 1;
    w.time = start + .1;
    w._tickMonster(m, 0);
    assert.equal(m._basicWindup, null);
    assert.equal(m.attackTimer, 0);
    assert.equal(m.targetId, null);
    w.time = start + .245;
    w._tickMonster(m, 0);
    assert.equal(shots(w, m).length, 0);
    assert.equal(h.hp, hp);
  }
});

test('GAP-062: stun cancels a normal monster windup and clears cooldown', () => {
  const { w, m, h } = monsterScene('mossback');
  w._tickMonster(m, 0);
  const hp = h.hp;
  w.time += .1;
  m.stunTimer = .5;
  w._tickMonster(m, 0);
  assert.equal(m._basicWindup, null);
  assert.equal(m.attackTimer, 0);
  assert.equal(h.hp, hp);
  m.stunTimer = 0;
  w._tickMonster(m, 0);
  close(m._basicWindup.at, w.time + .245);
});

test('GAP-062/067: drake breath interrupts an unreleased basic, then starts a fresh windup after recovery', () => {
  const { w, m, h } = monsterScene('abyss_drake');
  w.time = m._specialAt - .1;
  w._tickMonster(m, 0);
  assert.ok(m._basicWindup);
  w.time = m._specialAt;
  w._tickMonster(m, 0);
  assert.equal(m._basicWindup, null);
  assert.equal(shots(w, m).length, 0);
  assert.equal(w._pending.filter(j => j.kind === 'breath' && j.sourceId === m.id).length, 4);
  w.time = m._breathUntil;
  w._tickMonster(m, 0);
  assert.equal(m.attackTimer, .5);
  w.time += .5;
  w._timers(m, .5);
  w._tickMonster(m, 0);
  close(m._basicWindup.at, w.time + .245);
  assert.equal(shots(w, m).length, 0);
  w.time += .245;
  w._tickMonster(m, 0);
  assert.equal(shots(w, m).length, 1);
  assert.equal(shots(w, m)[0].targetId, h.id);
});

// GAP-103: Bo @1896761 / Qd @8479. Later tiers must have no extra multiplier.
test('GAP-103: tier 2, tier 3 and core use only backdoor and the 660s ramp', () => {
  for (const tier of [2, 3, 'core']) for (const time of [0, 599, 630, 660, 700, 780]) {
    const w = fixture();
    w.time = time;
    const target = w.entities.find(e => e.team === 'red' && (tier === 'core' ? e.type === 'core' : e.type === 'tower' && e.lane === 'mid' && e.tier === tier));
    assert.equal(w.isStructureVulnerable(target), false);
    assert.equal(w._damage(w.player, target, 100, 'true'), 0, 'protection chain remains');
    for (const e of w.entities) if (e.type === 'tower' && e.team === 'red' && e.lane === 'mid' && (tier === 'core' || e.tier < tier)) e.alive = false;
    w._buildGrid();
    assert.equal(w.isStructureVulnerable(target), true);
    const ramp = 1 + Math.max(0, time - 660) / 60 * .2;
    close(w._damage(w.player, target, 100, 'true'), 40 * ramp);
    const minion = w._unit('minion', 'blue', target.x + 1, target.y, 'escort');
    minion.variant = 'melee';
    w.entities.push(minion);
    w._buildGrid();
    close(w._damage(w.player, target, 100, 'true'), 100 * ramp);
  }
});

// GAP-104: QV/JV, ij. Both structures launch at .21 and use projectile speed 26.
for (const type of ['tower', 'core']) {
  test(`GAP-104/251: ${type} holds .21s and hits on half-radius contact at speed 26`, () => {
    const { w, e, a } = structureScene(type);
    const start = w.time, hp = a.hp, effects = w.effects.length;
    w._tickStructure(e, 0);
    assert.equal(e._basicWindup.targetId, a.id);
    close(e._basicWindup.at, start + .21);
    assert.equal(e.attackTimer, 1);
    assert.equal(shots(w, e).length, 0);
    assert.equal(w.effects.length, effects);
    assert.equal(w._basicAttack(e, a), false);
    w.time = start + .209;
    w._tickStructure(e, 0);
    w._processPending();
    assert.equal(shots(w, e).length, 0);
    assert.equal(a.hp, hp);
    w.time = start + .21;
    w._tickStructure(e, 0);
    assert.equal(e._basicWindup, null);
    assert.equal(shots(w, e).length, 1);
    const [shot] = shots(w, e);
    close(shot.at, start + .21 + 8 / 26);
    assert.equal(shot.flight.speed, 26);
    // GAP-251: preserve .21s release and speed; check actual contact, not ETA.
    const hitAt = start + .21 + (8 - a.radius * .5) / 26;
    w.time = hitAt - .001;
    w._processPending();
    assert.equal(a.hp, hp);
    assert.deepEqual(shots(w, e), [shot]);
    w.time = hitAt;
    w._processPending();
    close(hp - a.hp, e.ad);
    assert.equal(shots(w, e).length, 0);
  });

  test(`GAP-105: ${type} keeps the locked target through inclusive +2 tolerance`, () => {
    const { w, e, a, b } = structureScene(type);
    const start = w.time;
    w._tickStructure(e, 0);
    place(a, e, e.range + a.radius + 2);
    b.alive = true;
    b._hitHeroAt = w.time;
    w._buildGrid();
    w.time = start + .1;
    w._tickStructure(e, .1);
    assert.equal(e._basicWindup.targetId, a.id, 'new aggressor cannot steal a locked attack');
    assert.equal(shots(w, e).length, 0);
    w.time = start + .21;
    w._tickStructure(e, 0);
    assert.equal(shots(w, e).length, 1);
    assert.equal(shots(w, e)[0].targetId, a.id);
    close(shots(w, e)[0].at, start + .21 + (e.range + a.radius + 2) / 26);
  });

  test(`GAP-105: ${type} starts a replacement windup on the very tick the old target dies`, () => {
    const { w, e, a, b } = structureScene(type);
    const start = w.time;
    w._tickStructure(e, 0);
    a.alive = false;
    b.alive = true;
    w._buildGrid();
    w.time = start + .1;
    w._tickStructure(e, .1);
    assert.equal(e._basicWindup.targetId, b.id);
    close(e._basicWindup.at, start + .1 + .21);
    assert.equal(e.attackTimer, 1);
    assert.equal(shots(w, e).length, 0);
  });

  test(`GAP-105: ${type} cancels on death, untargetability or out-of-range; clears cooldown`, () => {
    for (const mode of ['death', 'untargetable', 'range']) {
      const { w, e, a, b } = structureScene(type);
      const start = w.time, hp = a.hp;
      w._tickStructure(e, 0);
      if (mode === 'death') a.alive = false;
      if (mode === 'untargetable') a._untargetableUntil = start + 1;
      if (mode === 'range') place(a, e, e.range + a.radius + 2.001);
      w._buildGrid();
      w.time = start + .1;
      w._tickStructure(e, .1);
      assert.equal(e._basicWindup, null, mode);
      assert.equal(e.attackTimer, 0, mode);
      assert.equal(shots(w, e).length, 0, mode);
      assert.equal(a.hp, hp);
      b.alive = true;
      w._buildGrid();
      w._tickStructure(e, .1);
      assert.equal(e._basicWindup.targetId, b.id);
      close(e._basicWindup.at, start + .1 + .21);
      w.time = start + .21;
      w._tickStructure(e, 0);
      assert.equal(shots(w, e).length, 0, 'old deadline is not the replacement deadline');
      w.time = start + .1 + .21;
      w._tickStructure(e, 0);
      assert.equal(shots(w, e).length, 1);
      assert.equal(shots(w, e)[0].targetId, b.id);
    }
  });
}
