import test from 'node:test';
import assert from 'node:assert/strict';
import { World, MAP } from '../dist/sim.js';

function scene(heroId = 'tank') {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId, seed: 7 });
  w.time = 20;
  const h = w.player;
  const t = w.entities.find(e => e.type === 'hero' && e.team !== h.team);
  Object.assign(h, { x: 0, y: 0, skillLevels: [1,1,1], cooldowns: [0,0,0], _nextCastAt: 0 });
  Object.assign(t, { x: 2, y: 0, hp: 1, shield: 0, armor: 0, mr: 0 });
  w._buildGrid();
  return { w, h, t };
}

const almost = (actual, expected) => assert.ok(Math.abs(actual-expected) < 1e-9, `${actual} != ${expected}`);

test('GAP-201: active slow adds remaining duration * fraction * 1.5 to the existing kill window', () => {
  const { w, h, t } = scene();
  w._buildings = [{ x: 20, y: 0, team: 'red', alive: true, range: 8 }];
  Object.assign(t, { speed: 6, stunTimer: 0, slowTimer: 0, slowAmount: .4 });
  const base = w._killWindow(h,t,[]);
  t.stunTimer = .5;
  almost(w._killWindow(h,t,[]), base+.5);
  t.slowTimer = 2;
  almost(w._killWindow(h,t,[]), base+.5+2*.4*1.5);
  t._spinUntil = w.time+1;
  almost(w._killWindow(h,t,[]), base+.5);
  t._spinUntil = 0; t.slowTimer = 0;
  almost(w._killWindow(h,t,[]), base+.5);
});

test('GAP-202: two expected attacks plus one ready dagger hit, Dk, Lk, armor penetration and mana', () => {
  const { w, h, t } = scene('assassin');
  Object.assign(h, { ad: 200, critChance: .25, critDamage: 2, armorPen: .25, mp: 50, skillLevels: [0,1,0] });
  Object.assign(t, { maxHp: 2000, hp: 300, armor: 200, reductionTimer: 3, reduction: .4 });
  const factor = 1.18*.6*600/(600+200*.75);
  const basic = 200*1.25*factor;
  const dagger = (165+.65*200)*factor;
  almost(w._basicDamageEstimate(h,t), basic);
  almost(w._killDamageEstimate(h,t), 2*basic+dagger);
  h.mp = 49;
  almost(w._killDamageEstimate(h,t), 2*basic);
  h.mp = 50; h.cooldowns[1] = .001;
  almost(w._killDamageEstimate(h,t), 2*basic);
  h.cooldowns[1] = 0;
  t.type = 'monster';
  almost(w._killDamageEstimate(h,t), (2*basic+dagger)*1.25);
  t.type = 'tower';
  almost(w._basicDamageEstimate(h,t), basic/1.18);
  t.type = 'hero'; t.hp = 800; t.reductionTimer = 0;
  almost(w._basicDamageEstimate(h,t), 200*1.25*600/750);
});

test('GAP-202: dive uses the single-hit burst threshold rather than counting all daggers', () => {
  const { w, h, t } = scene('assassin');
  Object.assign(h, { ad: 200, critChance: .25, critDamage: 2, armorPen: .25, mp: 50, skillLevels: [0,1,0] });
  Object.assign(t, { maxHp: 2000, hp: 400, armor: 200, reductionTimer: 3, reduction: .4 });
  const tower = { type: 'tower', ad: 0 };
  w._towerCover = () => ({ tankers: 0 });
  assert.equal(w._diveOk(h,t,tower,1,{ dive: true }), false);
  t.hp = 390;
  assert.equal(w._diveOk(h,t,tower,1,{ dive: true }), true);
  assert.equal(w._diveOk(h,t,tower,1,{ dive: false }), false);
});

function thinker() {
  const { w, h, t } = scene();
  const sense = { foes: [], friends: [], minions: [], alliedMinions: [], adv: 1, danger: 0 };
  Object.assign(h, { _focusAt: Infinity, _nextCastAt: Infinity, flashCooldown: 90, _dmgRate: 0 });
  w._sense = () => sense;
  w._dodgeArea = () => false;
  w._combat = () => undefined;
  w._engageDist = () => 0;
  w._supportFight = () => true;
  w._teams[h.team].lanes = {};
  w._safeSpot = () => MAP.fountains[h.team];
  w._setGoal = (hero,x,y) => { hero.moveTarget = { x,y }; };
  w._covering = () => undefined;
  return { w,h,t,sense };
}

test('GAP-204: far attacking hero and different near hero trigger pressure retreat, with strict bounds', () => {
  for (const [near,adv,attacks,expected] of [[8.999,.84,true,true],[9,.84,true,false],
    [8.999,.85,true,false],[8.999,.84,false,false]]) {
    const { w,h,t,sense } = thinker();
    const far = w.entities.find(e => e.type === 'hero' && e.team !== h.team && e !== t);
    Object.assign(t, { x: near, hp: t.maxHp, targetId: null });
    Object.assign(far, { x: 13, y: 0, targetId: attacks ? h.id : null });
    sense.foes = [far,t]; sense.adv = adv;
    w._thinkHero(h,'normal');
    assert.equal(h._fleeUntil > w.time,expected, `near=${near}, adv=${adv}, attacks=${attacks}`);
  }
});

test('GAP-204: recent hit without a current threat still does not start a flee lock', () => {
  const { w,h } = thinker();
  h.hp = h.maxHp*.1; h.lastHitTime = w.time-.1;
  w._thinkHero(h,'normal');
  assert.equal(h._fleeUntil > w.time,false);
});

function finishing(heroId, slot, distance) {
  const { w,h,t } = scene(heroId);
  h.skillLevels = [0,1,2].map(i => Number(i === slot));
  t.x = distance;
  w._buildings = [];
  w._aimPoint = (_,target) => target; // test decision geometry without random aim error
  const casts = [];
  w._botCast = (_,s,aim) => { casts.push([s,aim.x,aim.y]); return true; };
  const sense = { foes: [t], adv: 2, advantageAt: () => 1 };
  return { w,h,t,sense,casts };
}

for (const [heroId,slot,limit] of [['tank',0,9.4],['fighter',0,5.3],['fighter',1,6.3],
  ['mage',0,12.2],['marksman',0,13.6],['assassin',1,8.4],['assassin',2,8.3]]) {
  test(`GAP-207: ${heroId} slot ${slot} finish distance is inclusive at ${limit}`, () => {
    const { w,h,t,sense,casts } = finishing(heroId,slot,limit);
    assert.equal(w._finish(h,sense,'normal',false),true);
    assert.deepEqual(casts,[[slot,limit,0]]);
    t.x = limit+.001; casts.length = 0;
    assert.equal(w._finish(h,sense,'normal',false),false);
    assert.deepEqual(casts,[]);
  });
}

test('GAP-207: finish requires at most 30% HP and enough damage for HP plus shield', () => {
  const { w,h,t,sense,casts } = finishing('mage',0,5);
  Object.assign(t, { maxHp: 100, hp: 30.001 });
  assert.equal(w._finish(h,sense,'normal',false),false);
  t.hp = 30; t.shield = 10000;
  assert.equal(w._finish(h,sense,'normal',false),false);
  t.shield = 0;
  assert.equal(w._finish(h,sense,'normal',false),true);
  assert.equal(casts.length,1);
});

test('GAP-207: assassin dagger finish refuses an obstructed line', () => {
  const { w,h,t,sense,casts } = finishing('assassin',1,8);
  w._buildings.push({ x: 3, y: 0, radius: 1, alive: true, team: h.team, type: 'tower' });
  assert.equal(w._finish(h,sense,'normal',false),false);
  assert.deepEqual(casts,[]);
  w._buildings.length = 0;
  assert.equal(w._finish(h,sense,'normal',false),true);
});

test('GAP-207: assassin R tests advantage at the target and tower coverage, not actor advantage', () => {
  for (const [at,covered,dive,expected] of [[.799,false,false,false],[.8,false,false,true],
    [1,true,false,false],[.8,true,true,true]]) {
    const { w,h,t,sense,casts } = finishing('assassin',2,8.3);
    sense.adv = 9;
    sense.advantageAt = point => { assert.equal(point,t); return at; };
    w._covering = () => covered ? { type: 'tower' } : undefined;
    assert.equal(w._finish(h,sense,'normal',dive),expected);
    assert.equal(casts.length,Number(expected));
  }
});

test('GAP-212: expected crit/penetration threshold and a single roll per six-second eligibility window', () => {
  const { w,h,t } = scene('assassin');
  Object.assign(h, { ad: 200, critChance: .5, critDamage: 2, armorPen: .25 });
  Object.assign(t, { maxHp: 2000, hp: 100, armor: 200, reductionTimer: 0 });
  const threshold = w._basicDamageEstimate(h,t)*1.6;
  almost(threshold,200*1.5*1.18*600/750*1.6);
  let rolls = 0;
  w.random = () => [ .9,.1 ][rolls++];
  const profile = { flashKill: .5 };
  t.hp = threshold+.001;
  assert.equal(w._flashKillReady(h,t,profile),false);
  assert.equal(rolls,0);
  t.hp = threshold;
  assert.equal(w._flashKillReady(h,t,profile),false);
  w.time = 25.999;
  assert.equal(w._flashKillReady(h,t,profile),false);
  assert.equal(rolls,1);
  w.time = 26;
  assert.equal(w._flashKillReady(h,t,profile),true);
  assert.equal(rolls,2);
  w.time = 31.999;
  assert.equal(w._flashKillReady(h,t,profile),true);
  assert.equal(rolls,2);
});

test('GAP-213: five-second combat boundary and independent tower heal/recall gates', () => {
  for (const [age,tower,restore,hp,heals,retreats] of [[4.999,false,false,.4,false,true],
    [5,false,false,.4,true,false],[5,true,false,.4,false,false],[4.999,true,false,.4,false,true],
    [1,false,true,.4,false,false],[1,false,true,.19,false,true]]) {
    const { w,h,sense } = thinker();
    Object.assign(h, { hp: h.maxHp*hp, mp: h.maxMp*.1, _lastCombat: w.time-age,
      healCooldown: restore ? 10 : 0, _restore: restore ? { ticksLeft: 3 } : null });
    if (tower) {
      sense.foeStruct = { x: 5, y: 0, range: 8, alive: true };
      w._pickCombatTarget = () => undefined;
      w._towerCover = () => ({ unsafe: false });
    }
    w._thinkHero(h,'normal');
    assert.equal(h.healCooldown === 60,heals);
    assert.equal(h._retreating,retreats);
  }
});

function defend(mode, cooldown) {
  const { w,h } = scene('mage');
  Object.assign(h, { x: 54, y: -54, recallTimer: 0, recallCooldown: cooldown, _dmgRate: 0 });
  const anchor = MAP.fountains[h.team];
  const building = { id: -1, x: 54, y: -44, radius: 1, range: 8.5, alive: true };
  const state = { foe: building, foeHeroes: 0, threatMinions: 0 };
  const sense = { adv: 1, foes: [], friends: [], minions: [], alliedMinions: [], foeStruct: building };
  w.wave = 1;
  w._laneAnchor = () => anchor;
  w._validTarget = () => true;
  w._towerCover = () => ({ unsafe: false });
  w._setGoal = (hero,x,y) => { hero.moveTarget = { x,y }; };
  w._playLane(h,state,mode,sense,{},'normal');
  return { h,anchor,building };
}

test('GAP-218: eligible long-distance defend recalls even with siege=true; otherwise walks', () => {
  const recalled = defend('defend',0);
  assert.equal(recalled.h.recallTimer,5);
  assert.equal(recalled.h.moveTarget,null);
  const walking = defend('defend',1);
  assert.equal(walking.h.recallTimer,0);
  assert.deepEqual(walking.h.moveTarget,walking.anchor);
  const pushing = defend('push',0);
  assert.equal(pushing.h.recallTimer,0);
  // GAP-220: E1 @1814858 returns to the anchor before siege when gap > 17.
  assert.deepEqual([pushing.h.targetId,pushing.h.moveTarget],[null,pushing.anchor]);
});

const monster = (x,alive = true) => ({ x, y: 0, radius: .5, alive, type: 'monster' });

test('GAP-223: tank jungle/epic casts only S2, at exactly 25% mana and inclusive radius', () => {
  const { w,h } = scene();
  h.mp = h.maxMp*.25;
  const far = monster(7), near = monster(5);
  assert.equal(w._jungleSkills(h,far,'normal',[far,near]),true);
  assert.equal(h.cooldowns[0],0);
  assert.ok(h.cooldowns[1] > 0);
  assert.ok(h.shield > 0);
  const epic = scene();
  epic.h.mp = epic.h.maxMp*.25;
  assert.equal(epic.w._jungleSkills(epic.h,near,'normal'),true);
  assert.equal(epic.h.cooldowns[0],0);
  assert.ok(epic.h.cooldowns[1] > 0);
});

test('GAP-223: no S1 fallback with low mana, no live target in radius, or S2 unavailable', () => {
  for (const [mana,x,alive,cd,rank] of [[.249,4,true,0,1],[.25,5.001,true,0,1],
    [.25,4,false,0,1],[.25,4,true,.1,1],[.25,4,true,0,0]]) {
    const { w,h } = scene();
    h.mp = h.maxMp*mana; h.cooldowns[1] = cd; h.skillLevels[1] = rank;
    const target = monster(x,alive);
    assert.equal(w._jungleSkills(h,target,'normal'),false);
    assert.equal(h.cooldowns[0],0);
    assert.equal(h.cooldowns[1],cd);
  }
});
