import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES, World } from '../dist/sim.js';

const tankS2 = HEROES.find(d => d.id === 'tank').skills[1].values;
const s2Amount = h => tankS2.shield[0] + tankS2.hpRatio * h.maxHp;
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8);

function scene(heroId = 'tank') {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId });
  const h = w.player, e = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  h.skillLevels[1] = 1;
  return { w, h, e };
}

function castS2(w, h) {
  const result = w._cast(h, 1, h.x, h.y);
  assert.equal(result.ok, true);
  assert.notEqual(result.queued, true);
}

test('GAP-247: casting tank s2 again replaces the remaining shield', () => {
  const { w, h } = scene();
  const amount = s2Amount(h);
  castS2(w, h);
  close(h.shield, amount);
  w._damage(null, h, 40, 'true', 'skill');
  close(h.shield, amount - 40);
  w.time = h._castingUntil;
  h.cooldowns[1] = 0; h.mp = h.maxMp;
  castS2(w, h);
  close(h.shield, amount);
  assert.equal(h._shields.length, 1);
  close(h._shields[0].until, w.time + tankS2.duration);
});

for (const first of ['tank_s2', 'starweave']) {
  test('GAP-247: independent shield expiration, first = ' + first, () => {
    const { w, h } = scene();
    h.gold = 100000;
    assert.equal(w._purchase(h, 'starweave_cloak').ok, true);
    const tank = s2Amount(h), cloak = 600 + h.level * 60;
    const proc = () => {
      h.hp = h.maxHp * .3;
      w._damage(null, h, 1, 'true', 'skill');
    };
    if (first === 'tank_s2') {
      castS2(w, h);
      w.time = 1;
      proc();
      close(h.shield, tank - 1 + cloak);
    } else {
      proc();
      w.time = 1;
      castS2(w, h);
      close(h.shield, cloak + tank);
    }
    assert.equal(h._shields.length, 2);
    w.time = 4;
    w._timers(h, 3);
    close(h.shield, first === 'tank_s2' ? cloak : tank);
    close(h.shieldTimer, 1);
    assert.deepEqual(h._shields.map(p => p.key), [first === 'tank_s2' ? 'starweave' : 'tank_s2']);
    w.time = 5;
    w._timers(h, 1);
    assert.equal(h.shield, 0);
    assert.equal(h.shieldTimer, 0);
    assert.equal(h._shields.length, 0);
  });
}

test('GAP-247: damage consumes the earliest-expiring pool first', () => {
  const { w, h } = scene(), hp = h.hp;
  w._addShield(h, 'starweave', 200, 4);
  w._addShield(h, 'tank_s2', 100, 2);
  w._damage(null, h, 60, 'true', 'skill');
  assert.equal(h.hp, hp);
  assert.equal(h.shield, 240);
  assert.equal(h._shields.find(p => p.key === 'tank_s2').amount, 40);
  assert.equal(h._shields.find(p => p.key === 'starweave').amount, 200);
  w.time = 2;
  w._damage(null, h, 50, 'true', 'skill');
  assert.equal(h.shield, 150);
  assert.deepEqual(h._shields.map(p => p.key), ['starweave']);
});

test('GAP-247: direct legacy shield assignment still absorbs and expires', () => {
  const { w, h } = scene(), hp = h.hp;
  h.shield = 100; h.shieldTimer = 1;
  w._damage(null, h, 40, 'true', 'skill');
  assert.equal(h.hp, hp);
  assert.equal(h.shield, 60);
  w.time = 1;
  w._timers(h, 1);
  assert.equal(h.shield, 0);
});

test('GAP-248: spin rejects skill slow on application but not stun', () => {
  const { w, h, e } = scene('fighter');
  h._spinUntil = w.time + 5;
  w._skillHit(e, h, 10, 'magic', { slow: .4, slowDur: 2, stun: .5 });
  assert.equal(h.slowTimer, 0);
  assert.equal(h.slowAmount, 0);
  assert.equal(h.stunTimer, .5);
  w.time = h._spinUntil;
  w._skillHit(e, h, 10, 'magic', { slow: .4, slowDur: 2 });
  assert.equal(h.slowTimer, 2);
  assert.equal(h.slowAmount, .4);
});

test('GAP-248: spin also rejects winter scepter slow on application', () => {
  const { w, h, e } = scene('fighter');
  e.items[0] = 'winter_scepter';
  h._spinUntil = w.time + 5;
  w._skillHit(e, h, 10, 'magic');
  assert.equal(h.slowTimer, 0);
  assert.equal(h.slowAmount, 0);
  w.time = h._spinUntil;
  w._skillHit(e, h, 10, 'magic');
  assert.equal(h.slowTimer, 1);
  assert.equal(h.slowAmount, .2);
});
