import test from 'node:test';
import assert from 'node:assert/strict';
import { World, HEROES } from '../dist/sim.js';

function scene(heroId = 'marksman', options = {}) {
  const w = new World({ heroId, seed: 7, noBots: true, noSpawns: true, autoBuy: false, ...options });
  w.time = 20;
  const h = w.player;
  const foe = w.entities.find(e => e.type === 'hero' && e.team === 'red' && e.heroId === 'fighter');
  Object.assign(h, { x: 0, y: 0, hp: h.maxHp, mp: h.maxMp, skillLevels: [1, 1, 1], cooldowns: [0, 0, 0], _nextCastAt: 0, _castingUntil: 0 });
  Object.assign(foe, { x: 2, y: 0, hp: foe.maxHp, visibleTo: { blue: true, red: true }, invulnerableTimer: 0, invisibleTimer: 0, _think: 100 });
  w.entities = [h, foe];
  w._buildings = [];
  w._teamAt = Infinity;
  w._fountainAt = Infinity;
  w._buildGrid();
  return { w, h, foe };
}

for (const heroId of ['tank', 'fighter', 'mage', 'marksman', 'assassin', 'future-hero']) {
  test(`GAP-468: ${heroId} busy camp casting never queues; next decision uses live aim`, () => {
    const { w, h } = scene(heroId === 'future-hero' ? 'tank' : heroId);
    h.heroId = heroId;
    const m = { x: 3, y: 0, hp: 100, radius: .5, alive: true, type: 'monster' };
    const calls = [];
    w._botCast = (hero, slot, aim) => { calls.push([hero, slot, aim.x, aim.y]); return true; };
    w._aiSkills = (hero, aim, heroFight) => { assert.equal(heroFight, false); calls.push([hero, -1, aim.x, aim.y]); return true; };
    for (const busy of [{ stunTimer: .2 }, { _roll: {} }, { _dash: {} }, { _castingUntil: w.time + .2 }]) {
      Object.assign(h, { stunTimer: 0, _roll: null, _dash: null, _castingUntil: 0 }, busy);
      const next = h._nextCastAt;
      assert.equal(w._jungleSkills(h, m, 'normal'), false);
      assert.deepEqual(calls, []);
      assert.equal(h._nextCastAt, next);
      assert.equal(h._pendingCast, undefined);
      assert.equal(h._roll?.next, undefined);
    }
    Object.assign(h, { stunTimer: 0, _roll: null, _dash: null, _castingUntil: w.time });
    m.x = 3.5;
    assert.equal(w._jungleSkills(h, m, 'normal'), true);
    assert.deepEqual(calls, [[h, heroId === 'future-hero' ? -1 : (heroId === 'tank' || heroId === 'assassin') ? 1 : 0, heroId === 'tank' ? h.x : m.x, 0]]);
  });
}

for (const state of ['stun', 'roll', 'dash']) {
  test(`GAP-510: ${state} advances think and real sight, without issuing busy actions`, () => {
    const { w, h, foe } = scene('marksman', { noBots: false, demo: true });
    h._think = .025;
    if (state === 'stun') h.stunTimer = 1;
    if (state === 'roll') h._roll = {};
    if (state === 'dash') h._dash = {};
    w._dodgeArea = () => assert.fail('busy AI reached the decision/action stage');
    w._runBots(.05);
    assert.equal(h._senseAt, w.time);
    assert.equal(h._seen.get(foe.id).lastSeenAt, w.time);
    assert.equal(w._teams[h.team].sight.get(foe.id).time, w.time);
    const remaining = h._think;
    assert.ok(remaining > .01);
    w.time += .01;
    w._runBots(.01);
    assert.equal(h._think, remaining - .01);
    assert.equal(h._senseAt, w.time - .01);
    Object.assign(h, { stunTimer: 0, _dash: null, _roll: null });
    let decisions = 0;
    w._dodgeArea = () => { decisions++; return true; };
    const due = h._think;
    w.time += due;
    w._runBots(due);
    assert.equal(decisions, 1);
    assert.equal(h._senseAt, w.time);
    assert.ok(h._think > 0);
  });
}

test('GAP-515: step thinks both teams before any unit movement and visits both directions', () => {
  const { w, h: blue, foe: red } = scene('marksman', { noBots: false, demo: true });
  const seen = new Set(), calls = [];
  w._thinkHero = (h) => calls.push(['think', h.team, blue.x, red.x]);
  w._tickHero = (h) => { calls.push(['update', h.team]); h.x += .1; };
  w._separateBodies = () => {};
  for (let i = 0; i < 32; i++) {
    blue._think = red._think = 0;
    calls.length = 0;
    const positions = [blue.x, red.x], seed = w._seed;
    w.step(.05);
    assert.equal(calls.length, 4);
    assert.deepEqual(calls.map(c => c[0]), ['think', 'think', 'update', 'update']);
    assert.deepEqual(calls[0].slice(2), positions);
    assert.deepEqual(calls[1].slice(2), positions);
    assert.notEqual(calls[0][1], calls[1][1]);
    seen.add(calls[0][1]);
    assert.equal(w._seed, seed, 'the scheduling direction must not consume the gameplay RNG');
  }
  assert.deepEqual([...seen].sort(), ['blue', 'red']);
  w.options.demo = false;
  blue._think = red._think = 0;
  calls.length = 0;
  w._runBots(.05);
  assert.deepEqual(calls.map(c => c.slice(0, 2)), [['think', 'red']]);
  assert.equal(blue._think, 0);
  w.options.noBots = true;
  calls.length = 0;
  red._think = 0;
  w._runBots(.05);
  assert.deepEqual(calls, []);
  assert.equal(red._think, 0);
});

for (const type of ['tower', 'core']) {
  for (const invalid of ['invisible', 'untargetable', 'dead']) {
    test(`GAP-534: ${type} drops ${invalid} current target without early acquisition`, () => {
      const { w } = scene();
      const e = w._unit(type, 'blue', 0, 0, 'structure');
      const a = w._unit('minion', 'red', 4, 0, 'infantry');
      const b = w._unit('minion', 'red', 5, 0, 'siege');
      Object.assign(e, { range: 8.5, _think: .09, attackTimer: 1, targetId: a.id });
      a.variant = 'melee'; b.variant = 'siege';
      w.entities = [e, a, b];
      w._buildGrid();
      if (invalid === 'invisible') a.invisibleTimer = 1;
      if (invalid === 'untargetable') a._untargetableUntil = w.time + 1;
      if (invalid === 'dead') a.alive = false;
      w._tickStructure(e, .03);
      assert.equal(e.targetId, null);
      assert.equal(e._think, .09 - .03);
      assert.equal(e._basicWindup, undefined);
      Object.assign(a, { alive: true, invisibleTimer: 0, _untargetableUntil: 0 });
      w._buildGrid();
      w._tickStructure(e, .09 - .03);
      assert.equal(e.targetId, b.id, 'restored infantry no longer has current-target priority');
    });
  }
  test(`GAP-534: ${type} retains a valid out-of-range target until the normal think`, () => {
    const { w } = scene();
    const e = w._unit(type, 'blue', 0, 0, 'structure');
    const a = w._unit('minion', 'red', 9.2, 0, 'infantry');
    Object.assign(e, { range: 8.5, _think: .09, attackTimer: 1, targetId: a.id });
    a.variant = 'melee'; w.entities = [e, a]; w._buildGrid();
    w._tickStructure(e, .03);
    assert.equal(e.targetId, a.id);
    assert.equal(e._think, .09 - .03);
  });
}

test('GAP-567: live bot chase reuses navigation throttle and preserves a live kite path', () => {
  const { w, h, foe } = scene('marksman', { demo: true });
  foe.x = 10;
  h._attackOrder = true; h.targetId = foe.id;
  w._setGoal(h, foe.x, foe.y);
  const planned = h._navPlannedAt;
  const path = h._path;
  foe.x = 10.2; w.time += .05;
  w._tickHero(h, .05);
  assert.deepEqual(h.moveTarget, { x: foe.x, y: foe.y });
  assert.equal(h._navPlannedAt, planned);
  assert.equal(h._path, path);
  h._kite = true;
  w._setGoal(h, 0, 3, true);
  foe.x = 11; w.time += .05;
  w._tickHero(h, .05);
  assert.deepEqual(h.moveTarget, { x: 0, y: 3 });
  w._stop(h);
  w._tickHero(h, .05);
  assert.deepEqual(h.moveTarget, { x: foe.x, y: foe.y });
  assert.equal(h.targetId, foe.id);
  h._kite = false;
  foe.x = h.x + 1; foe.y = h.y; h.attackTimer = 1;
  w._tickHero(h, .05);
  assert.equal(h.moveTarget, null);
  foe.alive = false;
  w._tickHero(h, .05);
  assert.equal(h.targetId, null);
  assert.equal(h._attackOrder, false);
});

test('GAP-567: lane attack orders follow the live target with the authored stand-off point', () => {
  const { w, h } = scene('marksman', { demo: true });
  const m = w._unit('minion', 'red', 12, 0, 'minion');
  m.variant = 'melee'; w.entities.push(m);
  h._anchor = { x: 0, y: 0 }; h._attackOrder = true; h.targetId = m.id;
  w._tickHero(h, .05);
  assert.ok(Math.abs(h.moveTarget.x - (m.x - h.range - m.radius + .2)) < 1e-8);
  m.x += .3; w.time += .05;
  w._tickHero(h, .05);
  assert.ok(Math.abs(h.moveTarget.x - (m.x - h.range - m.radius + .2)) < 1e-8);
});

test('GAP-568: disarm time participates in ranged kite; expiry restores the attack fallback', () => {
  const { w, h, foe } = scene();
  w._sense = () => ({ foes: [foe], adv: 1.5, danger: 0, minions: [], friends: [], foeStruct: null });
  w._dodgeArea = () => false;
  w._finish = () => false;
  w._combat = () => foe;
  w._aiSkills = () => false;
  w._covering = () => false;
  h.attackTimer = 0;
  h._disarmUntil = w.time + 1;
  w._thinkHero(h, 'hard');
  assert.equal(h._kite, true);
  assert.ok(h.moveTarget);
  assert.equal(h.targetId, foe.id);
  assert.equal(h._attackOrder, true);
  h._disarmUntil = w.time;
  w._thinkHero(h, 'hard');
  assert.equal(h._kite, false);
  assert.equal(h.moveTarget, null);
  assert.equal(h.targetId, foe.id);
  assert.equal(h._attackOrder, true);
  h.attackTimer = 1;
  w._thinkHero(h, 'hard');
  assert.equal(h._kite, true);
  assert.equal(HEROES.find(d => d.id === 'fighter').stats.speed, 6.3);
});
