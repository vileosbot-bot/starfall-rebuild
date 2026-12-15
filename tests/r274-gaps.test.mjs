import test from 'node:test';
import assert from 'node:assert/strict';
import { World, MAP } from '../dist/sim.js';

function scene() {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'fighter', seed: 7 });
  const h = w.player;
  const foes = w.entities.filter(e => e.type === 'hero' && e.team !== h.team);
  const preferred = foes.find(e => e.heroId === 'tank');
  const alternative = foes.find(e => e.heroId === 'mage');
  assert.ok(preferred && alternative);
  for (const e of w.entities) if (e.type === 'hero' && e !== h) e.alive = false;
  const tower = w._buildings.find(b => b.team !== h.team && b.type === 'tower');
  for (const b of w._buildings) if (b.team !== h.team) b.alive = false;
  Object.assign(tower, { alive: true, x: 10, y: 0, targetId: null });
  Object.assign(h, { x: 0, y: 0, hp: h.maxHp, mp: h.maxMp,
    skillLevels: [1, 1, 1], cooldowns: [0, 0, 0], _nextCastAt: 0,
    _harassUntil: 10, _harass: true, attackTimer: 0, targetId: null, _attackOrder: false });
  Object.assign(preferred, { alive: true, x: 3.2, y: 0, hp: preferred.maxHp * .2,
    shield: 0, radius: .75, moving: false, visibleTo: { blue: true, red: true } });
  Object.assign(alternative, { alive: true, x: -2, y: 0, hp: alternative.maxHp,
    shield: 0, moving: false, visibleTo: { blue: true, red: true } });
  w.wave = 1;
  w._buildGrid();
  const state = { foe: tower, own: w._buildings.find(b => b.team === h.team && b.type === 'tower'),
    foeHeroes: 2, threatMinions: 0, allyFront: 0 };
  const sense = { adv: 1.2, danger: 0, foes: [alternative, preferred], visibleFoes: [alternative, preferred],
    friends: [], minions: [], alliedMinions: [], foeStruct: null, aggro: 0, outnumbered: false };
  const profile = { lastHitSkip: 0, lastHitError: 0, harass: 1 };
  w._laneAnchor = () => ({ x: h.x, y: h.y });
  return { w, h, tower, preferred, alternative, state, sense, profile };
}

test('GAP-340: legal diving bypasses tower geometry but never the enemy fountain', () => {
  const { w, h, tower, preferred } = scene();
  assert.equal(w._unsafeApproach(h, preferred), true);
  assert.equal(w._unsafeApproach(h, preferred, false), true);
  assert.equal(w._unsafeApproach(h, preferred, true), false);
  assert.equal(w._unsafeApproach(h, tower), false);
  const fountain = { ...MAP.fountains[preferred.team], type: 'hero', radius: preferred.radius };
  assert.equal(w._unsafeApproach(h, fountain, false), true);
  assert.equal(w._unsafeApproach(h, fountain, true), true);
  assert.equal(w._unsafeApproach(h, { x: 4, y: 0 }), true);
});

test('GAP-340: last-hit selection uses the explicit legal dive decision', () => {
  for (const diving of [false, true]) {
    const { w, h, preferred, state, sense, profile } = scene();
    const before = new Set(w.entities.map(e => e.id));
    w._spawnMinion({ team: preferred.team, lane: 'mid', variant: 'melee', x: 4, y: 0 });
    const minion = w.entities.find(e => e.type === 'minion' && !before.has(e.id));
    assert.ok(minion);
    Object.assign(minion, { x: 4, y: 0, hp: 1, radius: .5, alive: true });
    sense.minions = [minion];
    sense.foes = [];
    w._buildGrid();
    assert.equal(w._unsafeApproach(h, minion), true);
    w._playLane(h, state, 'lane', sense, profile, 'normal', diving);
    assert.equal(h.targetId, diving ? minion.id : null);
    assert.equal(h._attackOrder, diving);
  }
});

test('GAP-340: thinkHero forwards the current dive decision, not a latched flag', () => {
  for (const legal of [false, true]) {
    const { w, h, tower, preferred, state, sense } = scene();
    h.x = 2;
    h._task = 'lane'; h._taskLane = 'mid';
    sense.foeStruct = tower;
    w._teams[h.team].lanes = { mid: state };
    w._buildGrid();
    w._sense = () => sense;
    w._pickCombatTarget = () => preferred;
    w._diveOk = (hero, target, structure) => {
      assert.equal(hero, h);
      assert.equal(target, preferred);
      assert.equal(structure, tower);
      return legal;
    };
    // A safe tower cover prevents the unrelated leave-tower branch.
    w._towerCover = () => ({ tankers: 2, tankHp: 1000, unsafe: false });
    w._finish = () => false;
    w._combat = () => undefined;
    w._supportFight = () => false;
    let observed = null;
    w._playLane = (...args) => { observed = args[6]; };
    w._thinkHero(h, 'normal');
    assert.equal(observed, legal);
  }
});

test('GAP-465: unsafe best poke target still gets the skill, never a basic order or fallback', () => {
  const { w, h, preferred, alternative, state, sense, profile } = scene();
  assert.equal(w._unsafeApproach(h, preferred), true);
  assert.equal(w._unsafeApproach(h, alternative), false);
  assert.ok(Math.hypot(preferred.x - h.x, preferred.y - h.y) - preferred.radius <= h.range + .3);
  assert.equal(w._covering(h, h, h.radius), undefined);
  const calls = [], original = w._aiSkills;
  w._aiSkills = function (...args) { calls.push(args); return original.apply(this, args); };
  w._playLane(h, state, 'lane', sense, profile, 'normal');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], preferred);
  assert.deepEqual(calls[0][5], [0]);
  assert.equal(calls[0][6], true);
  assert.ok(h.cooldowns[0] > 0);
  assert.equal(h.targetId, null);
  assert.equal(h._attackOrder, false);
});

test('GAP-465: safe best target or legal dive still receives the ordinary basic poke', () => {
  for (const diving of [false, true]) {
    const { w, h, preferred, alternative, state, sense, profile } = scene();
    if (!diving) sense.foes = [alternative];
    w._playLane(h, state, 'lane', sense, profile, 'normal', diving);
    assert.ok(h.cooldowns[0] > 0);
    assert.equal(h.targetId, (diving ? preferred : alternative).id);
    assert.equal(h._attackOrder, true);
  }
});
