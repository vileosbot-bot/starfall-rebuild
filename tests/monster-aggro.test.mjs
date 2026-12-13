import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function spawn(w, variant) {
  const camp = w._camps.find(c => c.variant === variant && !c.members.length);
  w._spawnCamp(camp);
  w._buildGrid();
  return camp.members.map(id => w.getEntity(id));
}

function scene(variant = 'glimwing') {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'tank' });
  const pack = spawn(w, variant);
  const a = w.player, b = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  const home = pack[0]._home;
  Object.assign(a, { x: home.x + 3, y: home.y });
  Object.assign(b, { x: home.x - 3, y: home.y });
  w._buildGrid();
  return { w, a, b, pack, home };
}

test('GAP-050: idle camp heals 2.5% per second beside heroes and ignores zero damage', () => {
  const { w, a, pack } = scene();
  w._damage(a, pack[0], 0);
  for (const m of pack) {
    m.hp = m.maxHp * .99;
    const { x, y } = m;
    w._tickMonster(m, .2);
    assert.ok(Math.abs(m.hp - m.maxHp * .995) < 1e-8);
    w._tickMonster(m, .5);
    assert.equal(m.hp, m.maxHp);
    assert.deepEqual([m.targetId, m.attackTimer, m.x, m.y], [null, 0, x, y]);
  }
});

test('GAP-051: only a living non-neutral attacker wakes the hit camp, even on a lethal hit', () => {
  const { w, a, b, pack: [first, second] } = scene();
  const [other] = spawn(w, 'glimwing');
  b.alive = false;
  w._damage(b, first, 1);
  w._damage(other, first, 1);
  assert.deepEqual([first.targetId, second.targetId], [null, null]);
  w.time = 15;
  w._damage(a, first, first.maxHp * 10);
  assert.equal(first.alive, false);
  assert.deepEqual([second.targetId, second._aggroAt, other.targetId], [a.id, 15, null]);
});

test('GAP-052: both members keep a live target and replace a dead one on the next hit', () => {
  const { w, a, b, pack } = scene();
  w._damage(a, pack[0], 10);
  w._damage(b, pack[1], 20);
  assert.deepEqual(pack.map(m => m.targetId), [a.id, a.id]);
  assert.equal(pack[1]._lastAttackerId, b.id);
  a.alive = false;
  w._damage(b, pack[1], 1);
  assert.deepEqual(pack.map(m => m.targetId), [b.id, b.id]);
});

test('GAP-052/064: leash is inclusive at 11 and 9, return blocks hits and resets the clock', () => {
  const { w, a, b, pack: [d], home } = scene('abyss_drake');
  w.time = 130;
  w._damage(a, d, 10);
  assert.equal(d._specialAt, 134);
  w.time = 132;
  w._damage(b, d, 10);
  assert.equal(d._specialAt, 134);
  a.x = home.x + 11;
  d.x = home.x + 9;
  w._tickMonster(d, 0);
  assert.equal(d.targetId, a.id);
  a.x += .001;
  w._tickMonster(d, 0);
  assert.deepEqual([d.targetId, d._returning, d._specialAt], [null, true, -1]);
  w._damage(b, d, 1);
  assert.deepEqual([d.targetId, d._specialAt], [null, -1]);
  Object.assign(d, home);
  w._tickMonster(d, .1);
  assert.equal(d._returning, false);
  w.time = 140;
  w._damage(b, d, 10);
  assert.equal(d._specialAt, 144);
  d.x = home.x + 9.001;
  w._tickMonster(d, 0);
  assert.equal(d._specialAt, -1);
});

test('GAP-064/066: breath needs four seconds and range < 8, then locks for 1.7 seconds', () => {
  const { w, a, pack: [d], home } = scene('abyss_drake');
  w.time = 200;
  w._damage(a, d, 10);
  w.time = 203.999;
  a.x = home.x + 7;
  w._tickMonster(d, 0);
  assert.ok(d.moveTarget);
  w.time = 204;
  a.x = home.x + 8;
  w._tickMonster(d, 0);
  assert.equal(w._pending.length, 0);
  a.x -= .001;
  w._tickMonster(d, .05);
  assert.deepEqual([d._breathUntil, d._specialAt, d.moveTarget], [205.7, 216, null]);
  assert.equal(w._pending.length, 4);
  for (const [i, job] of w._pending.entries()) {
    assert.equal(job.kind, 'breath');
    assert.ok(Math.abs(job.at - (204.9 + i * .2)) < 1e-8);
    assert.equal(job.damage, d.ad * .75);
  }
  for (const [time, offset] of [[204.9, -7], [205.699, -3]]) {
    w.time = time;
    a.x = home.x + offset;
    w._tickMonster(d, .05);
    assert.deepEqual([d.x, d.y, d.facing, d.moveTarget, d.attackTimer], [home.x, home.y, 0, null, 0]);
  }
  w.time = 205.7;
  w._tickMonster(d, .05);
  assert.ok(d.attackTimer > 0);
});

for (const variant of ['abyss_drake', 'star_colossus', 'glimwing']) {
  test(`GAP-075: ${variant} mixed control, resonance and attack speed debuff`, () => {
    const { w, a, pack: [m] } = scene(variant);
    const epic = variant !== 'glimwing';
    Object.assign(m, { x: 2, y: 0 });
    w._buildGrid();
    w._circleDamage(a, { x: 1, y: 0 }, 3.4, 10, 'magic',
      { pull: 1.6, stun: .75, slow: .3, slowDur: 1.25 });
    assert.ok(m.hp < m.maxHp);
    assert.deepEqual([m.slowAmount, m.slowTimer], [.3, 1.25]);
    assert.equal(m.stunTimer, epic ? 0 : .75);
    assert.equal(m.x, epic ? 2 : 1);
    m.stunTimer = 0;
    const hp = m.hp;
    for (let i = 0; i < 3; i++) w._markResonance(a, m);
    assert.ok(m.hp < hp);
    assert.equal(m.stunTimer > 0, !epic);
    a.items.push('guardian_plate');
    w._damage(m, a, 10);
    assert.equal(m._crippledUntil > w.time, !epic);
  });
}

test('return immediately replaces chase and heals 20% per second until full at home', () => {
  for (const variant of ['glimwing', 'star_colossus']) {
    const { w, a, b, pack: [m], home } = scene(variant);
    w._damage(a, m, 1);
    m.hp = m.maxHp * .8;
    m.x = home.x + 4;
    w._setGoal(m, home.x + 10, home.y);
    a.alive = false;
    w._tickMonster(m, .05);
    assert.deepEqual(m.moveTarget, home);
    assert.deepEqual([m.targetId, m._aggroAt, m._returning], [null, -100, true]);
    assert.ok(Math.abs(m.hp - m.maxHp * .81) < 1e-8);
    Object.assign(m, home);
    for (let i = 0; i < 18; i++) w._tickMonster(m, .05);
    assert.equal(m.moveTarget, null);
    w._wakeCamp(m, b);
    assert.equal(m.targetId, null);
    w._tickMonster(m, .05);
    assert.equal(m.hp, m.maxHp);
    assert.equal(m._returning, false);
    w._damage(b, m, 1);
    assert.equal(m.targetId, b.id);
  }
});

test('one fixed cone warns before four pulses and the next warning waits 12 seconds', () => {
  const { w, a, b, pack: [d] } = scene('abyss_drake');
  w._damage(a, d, 1);
  w.time = 4;
  w._tickMonster(d, 0);
  const warnings = () => w.effects.filter(f => f.cone && f.unitId === d.id);
  const [fx] = warnings();
  assert.deepEqual([fx.kind, fx.life, fx.radius, fx.facing], ['cast', .9, 7.5, 0]);
  const hp = a.hp, safe = b.hp;
  let rolls = 0;
  w.random = () => { rolls++; return .2; };
  const profile = { reaction: .12, dodge: .5 };
  w.time = 4.119;
  w._dodgeArea(a, profile);
  assert.equal(rolls, 0);
  w.time = 4.12;
  w._dodgeArea(a, profile);
  assert.equal(rolls, 1);
  w.time = 4.899;
  w._processPending();
  assert.equal(a.hp, hp);
  w._dodgeArea(a, profile);
  assert.equal(rolls, 1);
  for (let i = 0; i < 4; i++) {
    const before = a.hp;
    w.time = 4.9 + i * .2;
    w._processPending();
    assert.ok(a.hp < before);
    assert.equal(b.hp, safe);
  }
  w.time = 15.999;
  w._tickMonster(d, 0);
  assert.equal(warnings().length, 1);
  w.time = 16;
  w._tickMonster(d, 0);
  assert.equal(warnings().length, 2);
});

test('killing the drake during warning or channel cancels remaining damage', () => {
  for (const at of [4.8, 5.1]) {
    const { w, a, pack: [d] } = scene('abyss_drake');
    w._damage(a, d, 1);
    w.time = 4;
    w._tickMonster(d, 0);
    w.time = at;
    w._processPending();
    w._damage(a, d, 1e6, 'true');
    const hp = a.hp;
    assert.ok(!w.effects.some(f => f.cone));
    w.time = 5.5;
    w._processPending();
    assert.equal(a.hp, hp);
    assert.ok(!w._pending.some(j => j.kind === 'breath'));
  }
});
