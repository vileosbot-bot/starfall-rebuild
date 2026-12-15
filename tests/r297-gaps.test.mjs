import test from 'node:test';
import assert from 'node:assert/strict';
import { World, MAP, HEROES } from '../dist/sim.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const scene = () => new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'fighter', seed: 7 });

function focusScene() {
  const w = scene(), h = w.player;
  Object.assign(h, { x: 0, y: 0 });
  const [a,b] = w.entities.filter(e => e.type === 'hero' && e.team === 'red' && !['mage','marksman'].includes(e.heroId));
  Object.assign(a, { x: 10, y: 0 });
  Object.assign(b, { x: 9, y: 0 });
  const brain = w._teams.blue;
  brain.focusId = a.id;
  w._covering = () => null;
  w._killDamageEstimate = () => 0;
  return { w, h, a, b, brain };
}

test('GAP-517: only a live focus candidate rolls and anchors the three-second window', () => {
  const { w,h,a,b,brain } = focusScene();
  const profile = { focus: .6 };
  const sense = foes => ({ foes, friends: [] });
  let rolls = 0;
  w.random = () => (++rolls === 1 ? .2 : .9);
  w.time = 10;
  assert.equal(w._pickCombatTarget(h,sense([]),profile),undefined);
  assert.equal(w._pickCombatTarget(h,sense([b]),profile),b);
  a.alive = false;
  assert.equal(w._pickCombatTarget(h,sense([a,b]),profile),b);
  assert.equal(rolls,0); assert.equal(h._focusAt,undefined);
  a.alive = true;
  w.time = 12;
  assert.equal(w._pickCombatTarget(h,sense([a,b]),profile),a);
  assert.equal(rolls,1); assert.equal(h._focusAt,15); assert.equal(h._focusMood,true);
  w.time = 14.999;
  assert.equal(w._pickCombatTarget(h,sense([a,b]),profile),a);
  assert.equal(rolls,1);
  w.time = 15;
  assert.equal(w._pickCombatTarget(h,sense([b]),profile),b);
  assert.equal(rolls,1); assert.equal(h._focusAt,15);
  w.time = 17;
  assert.equal(w._pickCombatTarget(h,sense([a,b]),profile),b);
  assert.equal(rolls,2); assert.equal(h._focusAt,20); assert.equal(h._focusMood,false);
  brain.focusId = null;
  w.time = 20;
  assert.equal(w._pickCombatTarget(h,sense([a,b]),profile),b);
  assert.equal(rolls,2);
});

test('GAP-517: a quiet real think does not consume a focus roll, even after expiry', () => {
  const w = scene(), h = w.player;
  Object.assign(h, { _focusAt: 5, _focusMood: true });
  w.time = 8;
  w._sense = () => ({ foes: [], visibleFoes: [], adv: 1, danger: 0, friends: [], minions: [], foeStruct: null });
  w._dodgeArea = () => false; w._finish = () => false; w._supportFight = () => false;
  w._teams.blue.lanes = { top: {} }; h._task = 'lane'; h._taskLane = 'top';
  w._playLane = () => {};
  w.random = () => assert.fail('quiet think consumed random draw');
  w._thinkHero(h,'normal');
  assert.equal(h._focusAt,5); assert.equal(h._focusMood,true);
});

function edgeScene(enter) {
  const w = scene(), h = w.player, base = MAP.fountains.blue;
  const ally = w.entities.find(e => e.type === 'hero' && e.team === 'blue' && e !== h);
  for (const e of w.entities) if (e !== h && e !== ally && e.type === 'hero') { e.alive = false; e.respawnTimer = 100; }
  // Put the hero just .01 from the fountain boundary; contact with an ally
  // pushes it across by more than .01 in the actual separation pass.
  Object.assign(h, { x: base.x + MAP.fountainRadius + (enter ? .01 : -.01), y: base.y,
    hp: 1000, mp: 100, hpRegen: 0, manaRegen: 0, _buyTimer: 100 });
  Object.assign(ally, { x: h.x + (enter ? .5 : -.5), y: h.y, _buyTimer: 100 });
  w._buildGrid();
  return { w,h,base };
}

for (const enter of [true,false]) {
  test(`GAP-520: actual body separation ${enter ? 'enters' : 'leaves'} the fountain before healing`, () => {
    const { w,h,base } = edgeScene(enter);
    const hp = h.hp, mp = h.mp;
    w.step(.05);
    assert.equal(Math.hypot(h.x-base.x,h.y-base.y) <= MAP.fountainRadius,enter);
    close(h.hp,hp+(enter ? h.maxHp*.12*.05 : 0));
    close(h.mp,mp+(enter ? h.maxMp*.12*.05 : 0));
    close(h._fountainUntil,enter ? w.time+.3 : 0);
  });
}

test('GAP-520: mid-frame winner does not skip a living home hero; dead hero is excluded', () => {
  const w = scene(), h = w.player;
  const ally = w.entities.find(e => e.type === 'hero' && e.team === 'blue' && e !== h);
  const dead = w.entities.find(e => e.type === 'hero' && e.team === 'blue' && e !== h && e !== ally);
  Object.assign(ally, { ...MAP.fountains.blue, hp: 1000, mp: 100 });
  Object.assign(dead, { ...MAP.fountains.blue, alive: false, hp: 0, mp: 0, respawnTimer: 100 });
  const old = w._tickHero.bind(w);
  let allyTicked = false;
  w._tickHero = (e,dt) => {
    if (e === h) { w.winner = 'blue'; return; }
    if (e === ally) allyTicked = true;
    old(e,dt);
  };
  w.step(.05);
  assert.equal(allyTicked,false);
  close(ally.hp,1000+ally.maxHp*.12*.05); close(ally.mp,100+ally.maxMp*.12*.05);
  close(ally._fountainUntil,w.time+.3);
  assert.equal(dead.hp,0); assert.equal(dead.mp,0); assert.equal(dead._fountainUntil,0);
  assert.equal(HEROES.find(e => e.id === 'fighter').stats.speed,6.3);
});
