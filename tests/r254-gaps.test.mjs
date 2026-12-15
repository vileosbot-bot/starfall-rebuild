import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function scene(heroId, x = 2) {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId, seed: 7 });
  const h = w.player;
  const foes = w.entities.filter(e => e.type === 'hero' && e.team !== h.team);
  const t = foes.find(e => e.heroId === 'tank');
  for (const e of w.entities) if (e.type === 'hero' && e !== h) e.alive = false;
  Object.assign(h, { x: 0, y: 0, skillLevels: [1, 1, 1], cooldowns: [0, 0, 0],
    _nextCastAt: 0, hp: h.maxHp, mp: h.maxMp });
  Object.assign(t, { alive: true, x, y: 0, shield: 0, targetId: null,
    visibleTo: { blue: true, red: true } });
  w._buildGrid();
  return { w, h, t, foes };
}

// GAP-002: regression for the already integrated reaction/survive/combat chain.
test('GAP-002: first sight does not activate danger or respect before reaction', () => {
  const { w, h, t } = scene('tank');
  w.time = 100;
  h._seen = new Map();
  h._respectUntil = 0;
  t.ad = 10 * h.maxHp;
  const profile = { reaction: .28, awareness: .4 };
  const first = w._sense(h, profile);
  assert.ok(!first.foes.includes(t));
  assert.equal(first.danger, 0);
  assert.equal(h._respectUntil, 0);
  w.time = 100.28;
  const reacted = w._sense(h, profile);
  assert.ok(reacted.foes.includes(t));
  assert.ok(reacted.danger >= .8 && reacted.adv < 1.2);
  assert.ok(h._respectUntil > w.time);
});

for (const [label, hp, targeting, trading] of [
  ['finishable enemy', 1, false, false],
  ['retaliation', 1e6, true, true],
]) {
  test(`GAP-002: active respect does not preempt ${label} in thinkHero`, () => {
    const { w, h, t } = scene('tank');
    w.time = 100;
    Object.assign(t, { hp, maxHp: 1e6, targetId: targeting ? h.id : null });
    const sensed = w._sense(h, { reaction: 0, awareness: 0 });
    assert.ok(sensed.foes.includes(t));
    // Keep the real combat chooser but isolate this test from the survive/tower inputs.
    w._sense = () => ({ ...sensed, adv: 1, advantageAt: () => 1, danger: 0, foeStruct: null });
    w._covering = () => undefined;
    Object.assign(h, { _respectUntil: 110, _fleeUntil: 0, _retreating: false,
      _shakenUntil: 0, _tradeStart: -100, _tradeEnd: -100, _nextCastAt: Infinity });
    w._thinkHero(h, 'normal');
    assert.equal(h.targetId, t.id);
    assert.equal(h._attackOrder, true);
    assert.equal(h._trading, trading);
    assert.equal(h._respectUntil, 110);
  });
}

// orig-ref/index.html nV @1805633. General combat dive permission must not
// override the tank ultimate's own landing gate.
test('GAP-317: covered resolved leap landing is forbidden even with legal dive; safe landing casts', () => {
  const { w, h, t } = scene('tank', 13);
  const tower = { type: 'tower' };
  let covered = true, diveChecks = 0, resolutions = 0;
  w._dashEnd = (hero, x, y, range, passWalls) => {
    assert.equal(hero, h);
    assert.equal(range, 9.5);
    assert.equal(passWalls, true);
    resolutions++;
    // Model a different endpoint after range/terrain resolution. The aim itself is not covered.
    return { x: 8, y: 0 };
  };
  w._covering = (_, point) => covered && point.x === 8 && point.y === 0 ? tower : undefined;
  w._diveOk = () => { diveChecks++; return true; };
  const beforeMp = h.mp;
  assert.equal(w._aiSkills(h, t, true, 'normal', 1.5), undefined);
  assert.deepEqual(h.cooldowns, [0, 0, 0]);
  assert.equal(h.mp, beforeMp);
  assert.ok(!h._leap);
  assert.equal(resolutions, 1);
  assert.equal(diveChecks, 0);
  covered = false;
  assert.equal(w._aiSkills(h, t, true, 'normal', 1.5), true);
  assert.ok(h.cooldowns[2] > 0 && h.cooldowns[0] === 0 && h.cooldowns[1] === 0);
  assert.deepEqual({ x: h._leap.x, y: h._leap.y }, { x: 8, y: 0 });
  assert.equal(resolutions, 3);
  assert.equal(diveChecks, 0);
});

// orig-ref/index.html nV @1805633 / Kd. Search the melee subset first;
// the closer ranged enemy must not mask a genuine melee threat.
test('GAP-320: nearby ranged foe does not mask the nearest melee threat during combo gap', () => {
  const { w, h, t, foes } = scene('marksman');
  const ranged = foes.find(e => e.heroId === 'marksman');
  const fartherMelee = foes.find(e => e.heroId === 'fighter');
  Object.assign(ranged, { alive: true, x: 1, y: 0, range: 7 });
  Object.assign(fartherMelee, { alive: true, x: 0, y: 3, range: 2 });
  h._nextCastAt = w.time + 1;
  const attempts = [];
  w._dashClear = (_, foe, end, adv, difficulty, defensive) => {
    assert.equal(foe, t);
    assert.equal(defensive, true);
    attempts.push(end);
    return attempts.length === 2;
  };
  w._buildGrid();
  assert.equal(w._aiSkills(h, ranged, true, 'normal', 1), true);
  assert.equal(attempts.length, 2);
  assert.ok(attempts[0].x < -4.99 && Math.abs(attempts[0].y) < 1e-8);
  assert.ok(attempts[1].x < -4 && attempts[1].y < -2);
  assert.ok(h.cooldowns[1] > 0 && h.cooldowns[0] === 0 && h.cooldowns[2] === 0);
  assert.equal(h._nextCastAt, w.time + .5);
});

test('GAP-320: ranged foes and melee exactly 3.4 away do not trigger defensive roll', () => {
  const { w, h, t, foes } = scene('marksman', 3.4);
  const ranged = foes.find(e => e.heroId === 'marksman');
  Object.assign(ranged, { alive: true, x: 1, y: 0, range: 7 });
  h._nextCastAt = w.time + 1;
  w._dashClear = () => assert.fail('no eligible melee threat');
  w._buildGrid();
  assert.equal(w._aiSkills(h, ranged, true, 'normal', 1), undefined);
  assert.deepEqual(h.cooldowns, [0, 0, 0]);
  assert.equal(h._nextCastAt, w.time + 1);
  t.x = 3.39;
  w._dashClear = (_, foe) => { assert.equal(foe, t); return true; };
  w._buildGrid();
  assert.equal(w._aiSkills(h, ranged, true, 'normal', 1), true);
  assert.ok(h.cooldowns[1] > 0);
});

// GAP-322: characterization only. Original candidate visibility is unverified.
// Existing Zp geometry is preserved; this assertion is not evidence of original parity.
test('GAP-322 baseline: Zp counts living hidden enemy heroes, but not allies or dead enemies', () => {
  const { w, h, t, foes } = scene('mage', 5);
  const hidden = foes.find(e => e.heroId === 'marksman');
  const dead = foes.find(e => e.heroId === 'fighter');
  const ally = w.entities.find(e => e.type === 'hero' && e.team === h.team && e !== h);
  Object.assign(hidden, { alive: true, x: 9, y: 0, visibleTo: { blue: false, red: true } });
  Object.assign(dead, { alive: false, x: 7, y: 0 });
  Object.assign(ally, { alive: true, x: 7, y: 0 });
  w._buildGrid();
  assert.deepEqual(w._aoeCenter(h, t, 3, 7), { x: 7, y: 0, hits: 2 });
  hidden.alive = false;
  assert.deepEqual(w._aoeCenter(h, t, 3, 7), { x: 5, y: 0, hits: 1 });
});
