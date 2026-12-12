import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groundRingPlan, RING_GAP_HALF, RING_TICK_COUNT, RING_TICK_SPEED, rewardFloatSpec, prepareFloatingTexts, GOLD_FLOAT_LIFE, LEVEL_FLOAT_LIFE, GOLD_FLOAT_PASSIVE_SCALE } from '../dist/vfx.js';

const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-9, `${x} != ${y}`);

test('ground ring: constants match the prescribed geometry', () => {
  assert.equal(RING_GAP_HALF, 0.42);
  assert.equal(RING_TICK_COUNT, 12);
  assert.equal(RING_TICK_SPEED, 0.9);
});

test('ground ring: player style 3 has a pulsing ring and rotating twelve-tick inner ring', () => {
  const p = groundRingPlan({ role: 'player', yaw: 1, time: 0 });
  assert.equal(p.style, 3);
  assert.equal(p.ringR, 1.25);
  assert.equal(p.pulse, 1);
  assert.deepEqual(p.color, [.35, 1, .45, .95]);
  assert.deepEqual(p.halo, { rScale: 1.45, alpha: .16 });
  assert.equal(p.gap, null);
  assert.equal(p.arrow, null);
  assert.equal(p.ticks.length, 12);
  for (let i = 0; i < 12; i++) near(p.ticks[i], i * Math.PI / 6);
  assert.deepEqual(p.fill, { r: 1.05, color: [.3, 1, .4, .22], scale: 1.35 });
  const moved = groundRingPlan({ role: 'player', yaw: 1, time: 1 });
  near(moved.ticks[0], 0.9);
  near(moved.pulse, 1 + Math.sin(4) * .04);
  const repeated = groundRingPlan({ role: 'player', yaw: 1, time: 0 });
  assert.deepEqual(repeated, p);
  assert.notStrictEqual(repeated.ticks, p.ticks);
});

test('ground ring: ally and enemy style 2 share geometry but retain team-relative colors', () => {
  const enemy = groundRingPlan({ role: 'enemy', yaw: 0.5, time: 3 });
  assert.equal(enemy.style, 2);
  assert.equal(enemy.ringR, 1.05);
  assert.equal(enemy.pulse, 1);
  assert.deepEqual(enemy.color, [1, .32, .28, .75]);
  assert.deepEqual(enemy.halo, { rScale: 1.4, alpha: .13 });
  near(enemy.gap.a0, 0.92);
  near(enemy.gap.a1, 0.5 + 2 * Math.PI - 0.42);
  assert.deepEqual(enemy.arrow, { angle: 0.5, rIn: 0.98, rOut: 1.34, half: 0.20 });
  assert.equal(enemy.ticks, null);
  assert.equal(enemy.fill, null);
  const ally = groundRingPlan({ role: 'ally', yaw: 0.5, time: 3 });
  assert.deepEqual(ally, { ...enemy, color: [.35, .65, 1, .75] });
});

test('ground ring: minion style 1 uses a radius multiplier and halo only', () => {
  const p = groundRingPlan({ role: 'minion', yaw: 1, time: 3 });
  assert.equal(p.style, 1);
  assert.equal(p.ringR, 1.32);
  assert.equal(p.pulse, 1);
  assert.equal(p.color, null);
  assert.deepEqual(p.halo, { rScale: 1.35, alpha: .10 });
  assert.equal(p.gap, null);
  assert.equal(p.arrow, null);
  assert.equal(p.ticks, null);
  assert.equal(p.fill, null);
});

test('ground ring: invalid role and non-finite yaw/time use the specified defaults', () => {
  const ally = groundRingPlan({ role: 'ally', yaw: 0, time: 0 });
  assert.deepEqual(groundRingPlan(), ally);
  assert.deepEqual(groundRingPlan({ role: 'monster', yaw: NaN, time: Infinity }), ally);
  near(ally.gap.a0, 0.42);
  near(ally.gap.a1, 2 * Math.PI - 0.42);
  assert.deepEqual(groundRingPlan({ role: 'player', time: Infinity }), groundRingPlan({ role: 'player', time: 0 }));
});

test('ground ring: render3d consumes the pure plan and uses the constant-alpha arc', () => {
  const src = readFileSync(new URL('../dist/render3d.js', import.meta.url), 'utf8');
  assert.ok(src.includes('groundRingPlan({ role, yaw: st.yaw, time: T })'));
  assert.ok(src.includes('_ringArc(b, x, z, y, r0, r1, a0, a1, c)'));
  assert.ok(src.includes('plan.gap.a0, plan.gap.a1'));
  assert.ok(!src.includes('1.25 * pulse'));
});

test('reward float: constants match the prescribed lifetimes and passive scale', () => {
  assert.equal(GOLD_FLOAT_LIFE, 1.2);
  assert.equal(LEVEL_FLOAT_LIFE, 1.5);
  assert.equal(GOLD_FLOAT_PASSIVE_SCALE, 0.8);
});

test('reward float: player gold has a coin icon, rounded label and reason-dependent scale', () => {
  const ev = { type: 'gold', isPlayer: true, amount: 123, reason: 'lastHit' };
  assert.deepEqual(rewardFloatSpec(ev), { kind: 'gold', label: '+123', scale: 1, life: 1.2, color: '#ffd866', icon: 'coin' });
  for (const reason of ['share', 'assist']) assert.equal(rewardFloatSpec({ ...ev, reason }).scale, 0.8);
  for (const reason of ['kill', 'tower', 'epic', 'monster']) assert.equal(rewardFloatSpec({ ...ev, reason }).scale, 1);
  assert.equal(rewardFloatSpec({ ...ev, amount: 123.6 }).label, '+124');
});

test('reward float: non-player gold and invalid events are rejected', () => {
  const ev = { type: 'gold', isPlayer: true, amount: 123, reason: 'lastHit' };
  assert.equal(rewardFloatSpec({ ...ev, isPlayer: false }), null);
  assert.equal(rewardFloatSpec({ type: 'gold', amount: 123, reason: 'lastHit' }), null);
  for (const amount of [0, -5, NaN, Infinity, undefined]) assert.equal(rewardFloatSpec({ ...ev, amount }), null);
  assert.equal(rewardFloatSpec({ isPlayer: true, amount: 123 }), null);
  assert.equal(rewardFloatSpec({ type: 'unknown' }), null);
  assert.equal(rewardFloatSpec(), null);
  assert.equal(rewardFloatSpec(null), null);
});

test('reward float: level text applies to player and non-player units', () => {
  const ev = { type: 'level', level: 4, isPlayer: false };
  const expected = { kind: 'level', label: 'Lv.4', scale: 1, life: 1.5, color: '#ffe9a6', icon: null };
  assert.deepEqual(rewardFloatSpec(ev), expected);
  assert.deepEqual(rewardFloatSpec({ ...ev, isPlayer: true }), expected);
  for (const level of [1, NaN, Infinity, undefined]) assert.equal(rewardFloatSpec({ ...ev, level }), null);
});

test('reward float: default text preparation retains gold, while the 3D opt-out removes it', () => {
  const effects = [
    { kind: 'text', text: '+123', amount: 123, x: 0, y: 0, life: .9, maxLife: .9, createdAt: 0, sourceId: null, targetId: 1, dtype: 'gold', color: '#ffd866', critical: false },
    { kind: 'text', text: '25', amount: 25, x: 1, y: 1, life: .9, maxLife: .9, createdAt: 0, sourceId: 1, targetId: 2, dtype: 'physical', critical: false },
  ];
  const all = prepareFloatingTexts(effects);
  assert.equal(all.length, 2);
  assert.ok(all.some(ft => ft.dtype === 'gold'));
  const filtered = prepareFloatingTexts(effects, { excludeGold: true });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].dtype, 'physical');
});

test('reward float: render3d consumes event specs and suppresses legacy gold text', () => {
  const render = readFileSync(new URL('../dist/render3d.js', import.meta.url), 'utf8');
  const vfx = readFileSync(new URL('../dist/vfx.js', import.meta.url), 'utf8');
  assert.ok(render.includes('rewardFloatSpec(ev)'));
  assert.ok(render.includes('prepareFloatingTexts(world.effects || [], { excludeGold: true })'));
  assert.ok(render.includes('this._rewardFloats = [];'));
  assert.ok(vfx.includes('excludeGold = false'));
});
