import test from 'node:test';
import assert from 'node:assert/strict';
import { VfxController, advanceDecal } from '../dist/vfx.js';

const fill = (c, n, fields = {}) => Array.from({ length: n }, (_, i) =>
  c._addDecal({ kind: 'ring', life: 1, x: i, y: 0, ...fields }));
const enemy = { kind: 'telegraph', hostile: true };
const ally = { kind: 'telegraph', hostile: false };

test('X1: real hostile ring survives 160 later decorations; oldest decoration leaves first', () => {
  const c = new VfxController();
  c._onEffect({ id: 1, kind: 'ring', team: 'red', telegraph: true, delay: .7,
    radius: 4.5, x: 3, y: 5 }, { entities: [] }, 'high', 'blue', n => n);
  const [warn] = c.decals;
  assert.equal(warn.hostile, true);
  const saved = { ...warn };
  const decor = fill(c, 160);
  assert.equal(c.decals.length, 160);
  assert.strictEqual(c.decals[0], warn);
  assert.deepEqual(warn, saved);
  assert.deepEqual(c.decals.slice(1), decor.slice(1));
});

test('X1: full warning pool keeps incumbents, hostile takes oldest ally, no priority inversion', () => {
  const c = new VfxController();
  const [first] = fill(c, 1, enemy);
  const [a, b] = fill(c, 2, ally);
  fill(c, 157, enemy);
  fill(c, 1, enemy);
  assert.equal(c.decals.includes(a), false);
  assert.equal(c.decals.includes(b), true);
  fill(c, 1, enemy);
  assert.equal(c.decals.includes(b), false);
  const full = c.decals.slice();
  fill(c, 1);
  fill(c, 1, ally);
  fill(c, 1, enemy);
  assert.equal(c.decals.length, 160);
  assert.strictEqual(c.decals[0], first);
  full.forEach((d, i) => assert.strictEqual(c.decals[i], d));
});

test('X1: scheduled and held warnings are retained but neither advanced nor made visible on admission', () => {
  const c = new VfxController();
  const delayed = c._addDecal({ ...enemy, delay: .2, life: .6, xray: false });
  const held = c.holdDecal({ ...enemy, xray: false }, .2);
  fill(c, 160);
  assert.strictEqual(c.decals[0], delayed);
  assert.strictEqual(c.decals[1], held);
  assert.deepEqual([delayed.delay, delayed.age, delayed.xray, held.vis, held.xray], [.2, 0, false, 0, false]);
  assert.equal(advanceDecal(delayed, .1).delay, .1);
  assert.equal(advanceDecal(held, .1).vis, .5);
});

test('X1: releasing and expired warnings do not shield their slots; ordinary FIFO is unchanged', () => {
  const c = new VfxController();
  const [live, fading, expired] = fill(c, 3, enemy);
  assert.ok(c.releaseDecal(fading, .2));
  expired.age = expired.life;
  fill(c, 157, enemy);
  fill(c, 2, enemy);
  assert.strictEqual(c.decals[0], live);
  assert.ok(!c.decals.includes(fading) && !c.decals.includes(expired));
  const other = new VfxController();
  const rings = fill(other, 165);
  assert.deepEqual(other.decals, rings.slice(5));
});

test('X1: a shield aura blocked by 160 warnings retries when a slot frees', () => {
  const c = new VfxController();
  const [first] = fill(c, 160, enemy);
  const world = { entities: [{ id: 8, type: 'hero', alive: true, shield: 42,
    team: 'blue', visibleTo: { blue: true }, x: 2, y: 3 }] };
  c._updateShieldAuras(world, 'blue');
  assert.equal(c.shieldAuras.size, 0);
  assert.ok(c.releaseDecal(first, 0));
  c._updateShieldAuras(world, 'blue');
  assert.equal(c.decals.length, 160);
  assert.strictEqual(c.shieldAuras.get(8), c.decals[159]);
  assert.equal(c.decals[159].vis, 0);
});

test('X1: ingestion can replace stale owners, hidden follows and elapsed world warnings before sweep', () => {
  const c = new VfxController();
  c.reset({ time: 2, entities: [
    { id: 1, alive: true, team: 'red', visibleTo: { blue: false } },
    { id: 2, alive: false },
  ] });
  const [fixed] = fill(c, 1, { ...enemy, warningOwner: 1 });
  fill(c, 1, { ...enemy, warningOwner: 2 });
  fill(c, 1, { ...enemy, followId: 1, visibleFollow: true });
  fill(c, 1, { ...enemy, warningStart: 1 });
  fill(c, 156, enemy);
  const added = fill(c, 3, enemy);
  assert.equal(c.decals.length, 160);
  assert.strictEqual(c.decals[0], fixed);
  added.forEach((d, i) => assert.strictEqual(c.decals[i + 157], d));
});
