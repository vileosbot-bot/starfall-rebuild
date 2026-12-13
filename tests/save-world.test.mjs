import test from 'node:test';
import assert from 'node:assert/strict';
import { World, WORLD_SAVE_VERSION, saveChecksum } from '../dist/sim.js';

const advance = (w, ticks) => { for (let i = 0; i < ticks; i++) w.step(1 / 30); };
const roundTrip = w => World.deserialize(JSON.parse(JSON.stringify(w.serialize())));
const equalState = (a, b) => assert.deepEqual(a.serialize(), b.serialize());

test('save: seeded AI match round-trips and advances identically', () => {
  const world = new World({ heroId: 'mage', seed: 77 });
  world.player.gold = 2000;
  assert.equal(world.command({ type: 'purchase', itemId: 'boots' }).ok, true);
  advance(world, 900); // Live AI, wave spawning, income and first jungle camps.
  assert.ok(world.entities.some(e => e.type === 'monster' && e.alive));
  assert.ok(world.player.items.includes('boots'));
  const restored = roundTrip(world);
  assert.ok(world.entities.length > 30);
  assert.ok(restored instanceof World);
  assert.notEqual(restored.player, world.player);
  assert.equal(restored.getEntity(restored.player.id), restored.player);
  assert.ok(restored._buildings.every(e => restored.getEntity(e.id) === e));
  assert.ok([...restored._grid.values()].flat().includes(restored.player));
  assert.ok(restored.player._damagers instanceof Map);
  assert.ok(restored._superAnnounced instanceof Set);
  equalState(world, restored);
  advance(world, 90); advance(restored, 90);
  equalState(world, restored);
  assert.equal(restored.random(), world.random());
});

for (const [heroId, slot] of [['tank', 0], ['fighter', 1], ['assassin', 0]]) {
  test(`save: ${heroId} active dash survives with hit set and effect aliases`, () => {
    const world = new World({ heroId, seed: 7, noBots: true, noSpawns: true });
    const p = world.player;
    p.skillLevels[slot] = 1;
    assert.equal(world._cast(p, slot, p.x + 5, p.y - 5).ok, true);
    assert.ok(p._dash);
    const restored = roundTrip(world), d = restored.player._dash;
    assert.ok(d.hit instanceof Set);
    assert.equal(d.castFx, restored.effects.find(f => f.id === d.castFx.id));
    assert.equal(d.beam, restored.effects.find(f => f.id === d.beam.id));
    equalState(world, restored);
    advance(world, 30); advance(restored, 30);
    equalState(world, restored);
    assert.equal(restored.player._dash, null);
  });
}

test('save: airborne tank ultimate retains the shared pending job', () => {
  const world = new World({ heroId: 'tank', seed: 7, noBots: true, noSpawns: true });
  const p = world.player;
  p.skillLevels[2] = 1;
  assert.equal(world._cast(p, 2, p.x + 4, p.y - 4).ok, true);
  assert.ok(p._leap && world._pending.includes(p._leap));
  const restored = roundTrip(world);
  assert.ok(restored._pending.includes(restored.player._leap));
  equalState(world, restored);
  advance(world, 45); advance(restored, 45);
  equalState(world, restored);
});

test('save: paused state, special scalars and Map/Set references are preserved', () => {
  const world = new World({ heroId: 'mage', seed: 77 });
  world.paused = true;
  world.player._marks.set(999, { absent: undefined, inf: Infinity, negInf: -Infinity, nan: NaN, negZero: -0 });
  const restored = roundTrip(world);
  const mark = restored.player._marks.get(999);
  assert.equal(restored.paused, true);
  assert.ok(Object.hasOwn(mark, 'absent'));
  assert.equal(mark.inf, Infinity);
  assert.equal(mark.negInf, -Infinity);
  assert.ok(Number.isNaN(mark.nan));
  assert.ok(Object.is(mark.negZero, -0));
  equalState(world, restored);
});

test('save: incompatible, damaged and malformed graphs are rejected', () => {
  const world = new World();
  const snapshot = world.serialize();
  assert.throws(() => World.deserialize({ ...snapshot, version: WORLD_SAVE_VERSION + 1 }), /版本/);
  snapshot.nodes[0][1].pop();
  assert.throws(() => World.deserialize(snapshot), /损坏/);
  const malformed = world.serialize();
  malformed.nodes[0][1].push(['__proto__', ['r', 0]]);
  malformed.checksum = saveChecksum(JSON.stringify(malformed.nodes));
  assert.throws(() => World.deserialize(malformed), /损坏/);
});
