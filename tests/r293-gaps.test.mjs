import test from 'node:test';
import assert from 'node:assert/strict';
import { World, HEROES } from '../dist/sim.js';

const near = (a, b) => assert.ok(Math.abs(a-b) < 1e-8, `${a} != ${b}`);
function scene(heroId = 'fighter') {
  const w = new World({ heroId, noBots: true, noSpawns: true, autoBuy: false, seed: 293 });
  const h = w.player, e = w.entities.find(u => u.type === 'hero' && u.team === 'red');
  Object.assign(h, { x: 0, y: 0, skillLevels: [1, 1, 1] });
  Object.assign(e, { x: 8, y: 0, invulnerableTimer: 0 });
  e.visibleTo.blue = true; h.visibleTo.red = true;
  w.time = 100; w._buildGrid();
  return { w, h, e };
}

test('GAP-233 already aligned: separation uses capped .8 for terrain and building clearance', () => {
  const w = Object.create(World.prototype);
  Object.assign(w, { _buildings: [{ alive: true, x: 3, y: 0, radius: 1 }] });
  const e = { x: 0, y: 0, radius: 1.3 };
  assert.equal(w._offset(e, 1.1, 0), true, '1.9 gap fits navR .8, not full radius');
  assert.equal(w._offset(e, .2, 0), false, '1.7 gap is inside radius + navR');
  near(e.x, 1.1);
  w._buildings = [];
  Object.assign(e, { x: -40.2, y: 0, radius: .9 });
  assert.equal(w._offset(e, -.29, 0), false);
  e.radius = .5;
  assert.equal(w._offset(e, -.29, 0), true);
});

test('GAP-236: roll rechecks a building appearing after cast, stops at last free point', () => {
  const { w, h } = scene('marksman');
  w._buildings = [];
  assert.ok(w._cast(h, 1, 5, 0).ok);
  const fx = h._roll.castFx;
  near(fx.toX, 5);
  w._tickHero(h, .05);
  near(h.x, 1.3);
  const obstacle = { alive: true, x: 3, y: 0, radius: .5 };
  w._buildings.push(obstacle);
  w._tickHero(h, .05);
  assert.equal(h._roll, null);
  assert.equal(fx.endReason, 'wall');
  assert.ok(h.x > 1.3 && h.x <= 3 - obstacle.radius - h.radius);
  near(fx.toX, h.x); near(fx.toY, h.y);
  assert.ok(h._critUntil > w.time && h.hasteTimer > 0);
  assert.equal(w.effects.filter(f => f.vfx === 'marksman_s2_land').length, 1);
});

test('GAP-236: clear roll arrives, and interruption still discards landing buffs', () => {
  for (const interrupt of [false, true]) {
    const { w, h } = scene('marksman');
    assert.ok(w._cast(h, 1, 5, 0).ok);
    const fx = h._roll.castFx;
    w._tickHero(h, .05);
    if (interrupt) { h.stunTimer = .1; w._timers(h, .05); }
    else for (let i = 0; i < 4 && h._roll; i++) w._tickHero(h, .05);
    assert.equal(h._roll, null);
    if (interrupt) {
      near(h.x, 1.3); assert.equal(fx.endReason, 'interrupted');
      assert.equal(h.hasteTimer, 0); assert.equal(h._critUntil, 0);
    } else {
      near(h.x, 5); assert.equal(fx.endReason, 'arrived');
      assert.ok(h.hasteTimer > 0 && h._critUntil > w.time);
    }
  }
});

test('GAP-236: real terrain blocks the live roll; .2 slices retain navR-.05 clearance', () => {
  const { w, h } = scene('marksman');
  w._buildings = [];
  // A known wall lies to the west of this open point (GAP-084 fixture).
  Object.assign(h, { x: -40.2, y: 0 });
  assert.ok(w._cast(h, 1, -45.2, 0).ok);
  const fx = h._roll.castFx;
  for (let i = 0; i < 5 && h._roll; i++) w._tickHero(h, .05);
  assert.equal(h._roll, null);
  assert.equal(fx.endReason, 'wall');
  assert.ok(h.x < -40.2 && h.x > -45.2);
  near(fx.toX, h.x);
  assert.equal(w._dashEnd(h, h.x-.2, h.y, .2, false, h.radius-.05).x, h.x);
});

test('GAP-393: spinning Cheng Yaojin rejects red-buff slow, not burn; slow works at expiry', () => {
  const { w, h, e } = scene('fighter');
  h._spinUntil = w.time + .5;
  e._burnUntil = w.time + 70;
  w._applyBasic(e, h, 1, 'true', false);
  assert.deepEqual([h.slowAmount, h.slowTimer], [0, 0]);
  assert.equal(h._burn.sourceId, e.id);
  near(h._burn.until, w.time + 2);
  w.time = h._spinUntil;
  w._timers(h, 0);
  assert.deepEqual([h.slowAmount, h.slowTimer], [0, 0], 'no slow leakage after spin');
  w._applyBasic(e, h, 1, 'true', false);
  assert.deepEqual([h.slowAmount, h.slowTimer], [.15, 1]);
  h.slowAmount = .3; h.slowTimer = 2;
  w._applyBasic(e, h, 1, 'true', false);
  assert.deepEqual([h.slowAmount, h.slowTimer], [.3, 2]);
});

for (const [variant, buffType, field, label] of [
  ['frost_golem', 'blue', '_frostUntil', '蓝色'],
  ['ember_golem', 'red', '_burnUntil', '红色'],
]) {
  test(`GAP-395: ${buffType} buff carries one exact recipient/position event`, () => {
    const { w, h } = scene();
    const camp = w._camps.find(c => c.variant === variant);
    w._spawnCamp(camp);
    const m = w.getEntity(camp.members[0]);
    const other = w.entities.find(u => u.type === 'hero' && u.team === h.team && u !== h);
    other.name = h.name; other[field] = w.time + 70;
    Object.assign(h, { x: 1.5, y: -2.5 });
    w._buildGrid();
    w._damage(h, m, 1e7, 'true', 'skill');
    assert.equal(h[field], w.time + 70);
    const events = w.events.filter(ev => ev.type === 'buff' || ev.key === 'buff_gain');
    assert.equal(events.length, 1);
    const ev = events[0];
    assert.deepEqual([ev.type, ev.key, ev.buffType, ev.team, ev.unitId, ev.duration], ['buff', 'buff_gain', buffType, h.team, h.id, 70]);
    assert.deepEqual(ev.pos, { x: 1.5, y: -2.5 });
    assert.deepEqual([ev.x, ev.y], [1.5, -2.5]);
    assert.equal(ev.text, `${h.name} 获得${label}增益`);
    h.x = 9; h.y = 8;
    assert.deepEqual(ev.pos, { x: 1.5, y: -2.5 });
  });
  test(`GAP-395: dead claimant cannot acquire ${buffType} buff or event`, () => {
    const { w, h } = scene();
    const camp = w._camps.find(c => c.variant === variant);
    w._spawnCamp(camp);
    h.alive = false;
    w._kill(w.getEntity(camp.members[0]), h);
    assert.equal(h[field], 0);
    assert.equal(w.events.some(ev => ev.type === 'buff' || ev.key === 'buff_gain'), false);
  });
}

test('GAP-415: tower/core attacks cannot trigger reflection or cripple; hero attacks still do', () => {
  const { w, h, e } = scene();
  h.items[0] = 'guardian_plate'; h.items[1] = 'thorn_mail';
  h.armor = h.mr = 0;
  for (const type of ['tower', 'core']) {
    const b = w.entities.find(u => u.type === type && u.team === 'red' && (type === 'core' || u.tier === 1));
    // Make the structure damageable; a failed reflection must not pass by invulnerability alone.
    for (const tower of w.entities.filter(u => u.type === 'tower' && u.team === 'red' && u !== b)) tower.alive = false;
    assert.equal(w.isStructureVulnerable(b), true);
    const hp = b.hp, targetHp = h.hp;
    w._applyBasic(b, h, 100, 'true', false);
    near(h.hp, targetHp-100); near(b.hp, hp);
    assert.ok(!(b._crippledUntil > w.time));
    assert.equal(w.effects.filter(f => f.kind === 'hit' && f.targetId === b.id).length, 0);
  }
  e.mr = 0;
  const hp = e.hp;
  w._applyBasic(e, h, 100, 'true', false);
  near(e.hp, hp-18); near(e._crippledUntil, w.time+2);
});

test('GAP-416 already aligned: slow ceiling, speed floor, resistance and fighter base speed', () => {
  const { w, h } = scene('fighter');
  assert.equal(HEROES.find(x => x.id === 'fighter').stats.speed, 6.3);
  near(w._moveSpeed(h), 6.3);
  h.speed = 30; h.slowAmount = 1; h.slowTimer = 1;
  near(w._moveSpeed(h), 3);
  h.speed = 6.3; near(w._moveSpeed(h), 1.2);
  h.slowResist = .5; near(w._moveSpeed(h), 3.15);
  h._spinUntil = w.time + 1; near(w._moveSpeed(h), 6.3);
});

test('GAP-418: tank landing creates 12 quarter-second slow ticks lasting .5s', () => {
  const { w, h, e } = scene('tank');
  e.x = 4; w._buildGrid();
  assert.ok(w._cast(h, 2, 2, 0).ok);
  const leap = h._leap;
  w.time = leap.at;
  w._processPending();
  const z = w._zones.find(z => z.style === 'tank');
  assert.ok(z);
  assert.deepEqual([z.interval, z.status.slowDur, z.remaining], [.25, .5, 12]);
  near(z.until-z.started, 3);
  w._advanceZones();
  assert.equal(z.remaining, 11);
  near(e.slowTimer, .5);
  w.time = z.started + .249; w._advanceZones(); assert.equal(z.remaining, 11);
  w.time = z.started + .25; w._advanceZones(); assert.equal(z.remaining, 10);
  near(e.slowTimer, .5);
  for (let i = 2; i < 12; i++) { w.time = z.started + .25*i; w._advanceZones(); }
  assert.equal(z.remaining, 0);
  w.time = z.until + .01; w._advanceZones();
  assert.equal(w._zones.includes(z), false);
});

test('GAP-419: third attack adds magic to one mitigated shield/reflection/lifesteal packet', () => {
  const { w, h, e } = scene('tank');
  Object.assign(h, { hp: 1000, mr: 0, lifesteal: .2, armorPen: 0, magicPen: 0, _passiveHits: 2 });
  h.items[0] = 'sunchaser_bow';
  Object.assign(e, { hp: 1000, armor: 300, mr: 600, shield: 20 });
  e.items[0] = 'thorn_mail';
  const expected = 120*600/900 + (h.maxHp*.04+45)*600/1200;
  w._applyBasic(h, e, 120, 'physical', false);
  near(e.hp, 1000-(expected-20)); near(e.shield, 0);
  near(h.hp, 1000-expected*.18+expected*.2);
  near(h.heroDamage, expected-20);
  assert.equal(h._passiveHits, 0);
  assert.equal(e._shieldSlowUntil, w.time+1);
  assert.equal(w.effects.filter(f => f.kind === 'hit' && f.targetId === e.id).length, 1);
});

test('GAP-419: lethal combined hit gives one reward, capped lifesteal; buildings preserve charge', () => {
  const { w, h, e } = scene('tank');
  Object.assign(h, { hp: 1000, level: 15, lifesteal: .2, _passiveHits: 2 });
  Object.assign(e, { armor: 0, mr: 0, hp: 125 });
  const t = w.entities.find(u => u.type === 'tower' && u.team === 'red' && u.tier === 1);
  w._applyBasic(h, t, 100, 'physical', false);
  assert.equal(h._passiveHits, 2);
  near(h.hp, 1000);
  w._applyBasic(h, e, 100, 'physical', false);
  assert.equal(e.alive, false); assert.equal(h.kills, 1);
  near(h.hp, 1025); near(h.heroDamage, 125);
  assert.equal(w.effects.filter(f => f.kind === 'hit' && f.targetId === e.id).length, 1);
  assert.equal(h._passiveHits, 0);
});
