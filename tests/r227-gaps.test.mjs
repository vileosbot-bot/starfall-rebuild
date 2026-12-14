import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

const profile = { reaction: .28, awareness: 0, aggression: 1, dive: false };
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

function scene(heroId = 'mage', enemyId = 'tank') {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId, seed: 7 });
  const h = w.player;
  const e = w.entities.find(unit => unit.type === 'hero' && unit.team !== h.team && unit.heroId === enemyId);
  assert.ok(e);
  for (const unit of w.entities) if (unit.type === 'hero' && unit !== h && unit !== e) unit.alive = false;
  Object.assign(h, { x: 0, y: 0 });
  Object.assign(e, { x: 2, y: 0, targetId: null, visibleTo: { blue: true, red: true } });
  w._buildGrid();
  return { w, h, e };
}

function senseAt(w, h, e, time, visible, p = profile) {
  w.time = time;
  e.visibleTo[h.team] = visible;
  return w._sense(h, p);
}

// orig-ref/index.html sense @1834276: first sight and reappearance use distinct timestamps.
test('GAP-198: brief loss at exactly .7s preserves reaction; longer loss resets it', () => {
  const { w, h, e } = scene();
  const first = senseAt(w, h, e, 10, true);
  assert.ok(!first.visibleFoes.includes(e) && !first.foes.includes(e));
  assert.ok(first.adv < 9, 'visible enemy contributes to advantage even before reaction');
  const seen = h._seen;
  assert.deepEqual(seen.get(e.id), { seenSince: 10, lastSeenAt: 10 });
  assert.ok(!senseAt(w, h, e, 10.279, true).foes.includes(e));
  assert.ok(senseAt(w, h, e, 10.3, true).foes.includes(e));
  assert.ok(!senseAt(w, h, e, 10.5, false).visibleFoes.includes(e));
  assert.equal(h._seen, seen, 'do not replace sight history when a foe disappears');
  assert.deepEqual(seen.get(e.id), { seenSince: 10, lastSeenAt: 10.3 });
  assert.ok(senseAt(w, h, e, 10.3 + .7, true).foes.includes(e));
  assert.deepEqual(seen.get(e.id), { seenSince: 10, lastSeenAt: 11 });
  assert.ok(!senseAt(w, h, e, 11.2, false).foes.includes(e));
  const reappear = 11.701;
  assert.ok(!senseAt(w, h, e, reappear, true).foes.includes(e));
  assert.deepEqual(seen.get(e.id), { seenSince: reappear, lastSeenAt: reappear });
  assert.ok(!senseAt(w, h, e, reappear + .279, true).foes.includes(e));
  assert.ok(senseAt(w, h, e, reappear + .28, true).foes.includes(e));
});

test('GAP-198: a short disappearance does not restart an unfinished reaction', () => {
  const { w, h, e } = scene();
  const novice = { ...profile, reaction: .9 };
  assert.ok(!senseAt(w, h, e, 20, true, novice).foes.includes(e));
  assert.ok(!senseAt(w, h, e, 20.2, false, novice).foes.includes(e));
  assert.ok(!senseAt(w, h, e, 20.6, true, novice).foes.includes(e));
  assert.ok(!senseAt(w, h, e, 20.899, true, novice).foes.includes(e));
  assert.ok(senseAt(w, h, e, 20.9, true, novice).foes.includes(e));
  assert.equal(h._seen.get(e.id).seenSince, 20);
});

test('GAP-198: a legacy numeric sight entry uses the last sense time and migrates', () => {
  const { w, h, e } = scene();
  h._seen = new Map([[e.id, 29]]);
  h._senseAt = 29.9;
  assert.ok(senseAt(w, h, e, 30, true).foes.includes(e));
  assert.deepEqual(h._seen.get(e.id), { seenSince: 29, lastSeenAt: 30 });
});

// orig-ref/index.html threatReach @1836600; engageDist @1846211.
for (const [enemyId, slot, extra] of [['tank', 0, 9], ['fighter', 1, 5.5], ['assassin', 0, 6.5]]) {
  test(`GAP-199: ${enemyId} enemy reach uses remembered readyAt, own reach uses real cooldown`, () => {
    const { w, h, e } = scene('mage', enemyId);
    w.time = 100;
    e.skillLevels[slot] = 1;
    e._castAt[slot] = 99.9;
    e.cooldowns[slot] = 0;
    w._observeBots(h.team);
    const memory = w._teams[h.team].sight;
    const readyAt = memory.get(e.id).readyAt[slot];
    assert.ok(readyAt > w.time, 'observed cast must create an estimated cooldown');
    const base = e.range + e.radius + h.radius + .8;
    const engageBase = e.range + h.radius + (e.range >= 4 ? 2.5 : 3.5);
    near(w._threatReach(e, h, h, memory), base);
    near(w._threatReach(e, h, h), base);
    near(w._engageDist(e, h), engageBase + extra);

    // Unknown casts follow the memory's default readyAt=0, never the hidden real cooldown.
    e.cooldowns[slot] = 99;
    near(w._threatReach(e, h, h, new Map()), base + extra);
    near(w._engageDist(e, h), engageBase);
    w.time = readyAt - .001;
    near(w._threatReach(e, h, h), base);
    w.time = readyAt;
    near(w._threatReach(e, h, h), base + extra);
    near(w._engageDist(e, h), engageBase);

    e.skillLevels[slot] = 0;
    near(w._threatReach(e, h, h), base);
    e.cooldowns[slot] = 0;
    near(w._engageDist(e, h), engageBase);
  });
}

test('GAP-199: sense danger includes enemies in remembered mobility reach only', () => {
  const { w, h, e } = scene();
  const base = e.range + e.radius + h.radius + .8;
  e.x = base + 2;
  assert.ok(e.x < 15 && e.x > base + 1.5 && e.x < base + 9 + 1.5);
  e.skillLevels[0] = 1;
  e.cooldowns[0] = 0;
  e._castAt[0] = 99.9;
  w._buildGrid();
  const immediate = { ...profile, reaction: 0 };
  const blocked = senseAt(w, h, e, 100, true, immediate);
  assert.ok(blocked.foes.includes(e));
  assert.equal(blocked.danger, 0);
  const readyAt = w._teams[h.team].sight.get(e.id).readyAt[0];
  assert.ok(readyAt > w.time);
  e.cooldowns[0] = 99;
  const reachable = senseAt(w, h, e, readyAt, true, immediate);
  assert.ok(reachable.foes.includes(e));
  assert.ok(reachable.danger > 0);
});

function fightScene() {
  const { w, h, e } = scene();
  w.time = 100;
  // Force the isolated retaliation path: no kill/commit, no initiative or tower cover.
  Object.assign(e, { hp: 1e6, maxHp: 1e6, shield: 0 });
  Object.assign(h, { _respectUntil: 110, _forceFight: null, _fightId: null, _fightUntil: 0,
    _tradeStart: -100, _tradeEnd: -100, _trading: false });
  assert.ok(Math.hypot(h.x - e.x, h.y - e.y) <= h.range + e.radius);
  assert.equal(w._covering(h, h, .3), undefined);
  const sense = { foes: [e], friends: [], adv: 1 };
  return { w, h, e, sense };
}

// orig-ref/index.html combat @1847694: heroesOnMe || (inCombat && recentHit).
for (const [name, combatAge, hitAge, targeted, retaliate] of [
  ['recent hit without combat', 6, .5, false, false],
  ['combat exactly 5s old', 5, .5, false, false],
  ['combat just under 5s old', 4.999, .5, false, true],
  ['hit exactly 1.2s old', .5, 1.2, false, false],
  ['hit just under 1.2s old', .5, 1.199, false, true],
  ['hero targeting me bypasses both timers', 6, 2, true, true],
]) {
  test(`GAP-206: ${name}`, () => {
    const { w, h, e, sense } = fightScene();
    h._lastCombat = w.time - combatAge;
    h.lastHitTime = w.time - hitAge;
    e.targetId = targeted ? h.id : null;
    assert.equal(w._combat(h, sense, profile), retaliate ? e : undefined);
    assert.equal(h._trading, retaliate);
    assert.equal(h._tradeEnd, retaliate ? w.time : -100);
  });
}

test('GAP-206: retaliation retains the .95 + elapsed*.05 threshold', () => {
  const { w, h, e, sense } = fightScene();
  Object.assign(h, { _lastCombat: 99, lastHitTime: 99.5, _tradeStart: 98, _tradeEnd: 99 });
  const threshold = .95 + (w.time - h._tradeStart) * .05;
  sense.adv = threshold - .001;
  assert.equal(w._combat(h, sense, profile), undefined);
  assert.equal(h._tradeEnd, 99);
  sense.adv = threshold;
  assert.equal(w._combat(h, sense, profile), e);
  assert.equal(h._trading, true);
  assert.equal(h._tradeStart, 98);
  assert.equal(h._tradeEnd, 100);
});
