import test from 'node:test';
import assert from 'node:assert/strict';
import { healthBarModel, stepHealthTrail, HEALTH_TRAIL_DELAY, HEALTH_TRAIL_RATE } from '../dist/hud.js';

function approx(actual, expected) {
  assert.ok(Math.abs(actual - expected) <= 1e-9, `${actual} != ${expected}`);
}

test('health bar without shield', () => {
  const m=healthBarModel({hp:1500,maxHp:3000,shield:0,alive:true});
  assert.equal(m.denom,3000);
  approx(m.hpPct,50);
  approx(m.shieldPct,0);
  approx(m.shieldLeftPct,50);
  approx(m.tickPct,100/3);
  assert.equal(m.text,'1500/3000');
  approx(m.ratio,.5);
  assert.equal(m.lowClass,'');
  assert.equal(m.lowHpOn,false);
});

test('shield below capacity sits immediately after health', () => {
  const m=healthBarModel({hp:2000,maxHp:3000,shield:500,alive:true});
  assert.equal(m.denom,3000);
  approx(m.hpPct,2000/3000*100);
  approx(m.shieldLeftPct,m.hpPct);
  approx(m.shieldPct,500/3000*100);
  assert.equal(m.text,'2000+500/3000');
});

test('overflowing shield expands the denominator and rescales ticks', () => {
  const m=healthBarModel({hp:2800,maxHp:3000,shield:500,alive:true});
  assert.equal(m.denom,3300);
  approx(m.hpPct,2800/3300*100);
  approx(m.shieldPct,500/3300*100);
  approx(m.shieldLeftPct,m.hpPct);
  approx(m.hpPct+m.shieldPct,100);
  approx(m.tickPct,1000/3300*100);
  assert.equal(m.text,'2800+500/3000');
});

test('health warning thresholds use unshielded health ratio', () => {
  for (const [hp,ratio,lowClass,lowHpOn] of [
    [600,.2,'is-low',true],
    [750,.25,'is-mid',false],
    [1200,.4,'is-mid',false],
    [1500,.5,'',false]
  ]) {
    const m=healthBarModel({hp,maxHp:3000,shield:0,alive:true});
    approx(m.ratio,ratio);
    assert.equal(m.lowClass,lowClass);
    assert.equal(m.lowHpOn,lowHpOn);
  }
});

test('shield does not remove low-health warning', () => {
  const m=healthBarModel({hp:600,maxHp:3000,shield:2000,alive:true});
  approx(m.ratio,.2);
  assert.equal(m.lowClass,'is-low');
  assert.equal(m.lowHpOn,true);
});

test('dead player remains low but has no fullscreen warning', () => {
  const m=healthBarModel({hp:0,maxHp:3000,shield:0,alive:false});
  assert.equal(m.lowClass,'is-low');
  assert.equal(m.lowHpOn,false);
  assert.equal(m.text,'0/3000');
});

// Original overhead bar parameters (orig-ref/index.html @916700): .32s hold + constant/proportional ease.
test('health trail timing constants match original parameters', () => {
  assert.equal(HEALTH_TRAIL_DELAY, .32);
  assert.equal(HEALTH_TRAIL_RATE, .9);
});

test('health trail initializes at current health', () => {
  assert.deepEqual(stepHealthTrail(null, 3000, 3000, 0), { value: 3000, hold: 0 });
});

test('health trail stays still throughout the hold', () => {
  const m = stepHealthTrail({ value: 3000, hold: 0 }, 1500, 3000, .32);
  approx(m.value, 3000);
  approx(m.hold, .32);
  assert.equal(m.hp, 1500);
});

test('health trail catches up smoothly after the hold', () => {
  const held = stepHealthTrail({ value: 3000, hold: 0 }, 1500, 3000, .32);
  const m = stepHealthTrail(held, 1500, 3000, .2);
  const base = 3000 * .9 / 4;
  const expected = 1500 + (3000 - 1500 + base) * Math.exp(-4 * .2) - base;
  approx(m.value, expected);
  approx(m.hold, .32);
});

test('health trail one-step and split-step updates agree', () => {
  const initial = { value: 3000, hold: 0 };
  const one = stepHealthTrail(initial, 1500, 3000, .52);
  const split = stepHealthTrail(stepHealthTrail(initial, 1500, 3000, .32), 1500, 3000, .2);
  approx(one.value, split.value);
  approx(one.hold, split.hold);
});

test('health trail resets hold on a subsequent hit', () => {
  const afterFirst = stepHealthTrail({ value: 3000, hold: 0 }, 2000, 3000, .25);
  approx(afterFirst.value, 3000);
  approx(afterFirst.hold, .25);
  const afterSecond = stepHealthTrail(afterFirst, 1400, 3000, .05);
  approx(afterSecond.value, 3000);
  approx(afterSecond.hold, 0);
  assert.equal(afterSecond.hp, 1400);
});

test('health trail stops at health and resets its hold', () => {
  const m = stepHealthTrail({ value: 1600, hold: .32, hp: 1500 }, 1500, 3000, 1);
  assert.deepEqual(m, { value: 1500, hold: 0 });
  const next = stepHealthTrail(m, 1000, 3000, .2);
  approx(next.value, 1500);
  approx(next.hold, .2);
});

test('health trail immediately follows healing above the trail', () => {
  assert.deepEqual(stepHealthTrail({ value: 1500, hold: .32, hp: 1200 }, 2800, 3000, .01), { value: 2800, hold: 0 });
});

test('health trail is pure and does not move at zero elapsed time', () => {
  const initial = { value: 3000, hold: .32, hp: 1500 };
  const moved = stepHealthTrail(initial, 1500, 3000, .2);
  assert.ok(moved.value < 3000 && moved.value > 1500);
  assert.deepEqual(initial, { value: 3000, hold: .32, hp: 1500 });
  const still = stepHealthTrail(initial, 1500, 3000, 0);
  assert.deepEqual(still, { value: 3000, hold: .32, hp: 1500 });
  assert.notEqual(still, initial);
});
