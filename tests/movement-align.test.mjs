import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, World } from '../dist/sim.js';

const scene = () => new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'mage' });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

test('GAP-258: partial stick travels at full speed above the dead zone', () => {
  const w = scene(), h = w.player, w2 = scene(), h2 = w2.player;
  Object.assign(h, { x: 0, y: 0 });
  Object.assign(h2, { x: 0, y: 0 });
  w._directMove(h, .2, 0, .1);
  w2._directMove(h2, 1, 0, .1);
  assert.ok(h2.x > 0);
  near(h.x, h2.x);
  near(h.y, h2.y);
  const { x, y } = h;
  w._directMove(h, .03, 0, .1);
  assert.equal(h.x, x);
  assert.equal(h.y, y);
});

test('GAP-259/354: a blocked path keeps facing while a blocked stick turns', () => {
  const w = scene(), h = w.player;
  const core = w.entities.find(e => e.type === 'core' && e.team === 'blue');
  // Starting inside a live core guarantees every segment intersects it.
  Object.assign(h, { x: core.x, y: core.y, facing: 1.23 });
  const goal = { x: h.x + 2, y: h.y };
  Object.assign(h, { moveTarget: goal, _path: [goal], _pathIndex: 0, _navAt: w.time + 1 });
  w._move(h, .1);
  assert.equal(h.x, core.x);
  assert.equal(h.y, core.y);
  assert.equal(h.facing, 1.23);
  assert.equal(h.moving, false);
  w._directMove(h, 1, 0, .1);
  assert.equal(h.x, core.x);
  assert.equal(h.y, core.y);
  assert.equal(h.facing, 0);
  assert.equal(h.moving, false);
});

test('GAP-259: path movement faces its actual displacement', () => {
  const w = scene(), h = w.player;
  Object.assign(h, { x: 0, y: 0, facing: 1.23 });
  w._setGoal(h, 2, 1, true);
  const { x, y } = h;
  w._move(h, .1);
  assert.ok(Math.hypot(h.x - x, h.y - y) > 1e-5);
  near(h.facing, Math.atan2(h.y - y, h.x - x));
});

test('GAP-260/264: both teams respawn facing inward with a two-second guard', () => {
  for (const team of ['blue', 'red']) {
    const w = scene();
    const h = w.entities.find(e => e.type === 'hero' && e.team === team);
    const foe = w.entities.find(e => e.type === 'hero' && e.team !== team);
    h.facing = 1.23;
    w._damage(foe, h, 1e7, 'true', 'skill');
    assert.equal(h.alive, false);
    h.respawnTimer = 0;
    w.step(.05);
    assert.equal(h.alive, true);
    near(h.facing, team === 'blue' ? -Math.PI/4 : Math.PI*3/4);
    assert.ok(h.invulnerableTimer > 1.9 && h.invulnerableTimer <= 2);
  }
});

test('GAP-261: stop clears movement, attack order and pending cast without a ring', () => {
  const w = scene(), h = w.player;
  Object.assign(h, { x: 0, y: 0 });
  assert.equal(w.command({ type: 'move', x: 2, y: 1 }).ok, true);
  assert.notEqual(h.moveTarget, null);
  const foe = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(h, { _attackOrder: true, targetId: foe.id, _pendingCast: { slot: 0, x: 2, y: 1, until: w.time + 1 }, moving: true });
  const effects = w.effects.length;
  assert.equal(w.command({ type: 'stop' }).ok, true);
  assert.equal(h.moveTarget, null);
  assert.deepEqual(h._path, []);
  assert.equal(h._pathIndex, 0);
  assert.equal(h.moving, false);
  assert.equal(h._attackOrder, false);
  assert.equal(h.targetId, null);
  assert.equal(h._pendingCast, null);
  assert.equal(w.effects.length, effects);
});

test('GAP-262: an empty A* result falls back to the clamped goal', () => {
  const w = scene(), h = w.player;
  Object.assign(h, { x: 0, y: 0 });
  const core = w.entities.find(e => e.type === 'core' && e.team === 'blue');
  // Cover every navigation cell so nearest() cannot snap to a reachable cell.
  core.radius = 200;
  w._setGoal(h, 100, -100, true);
  assert.deepEqual(h.moveTarget, { x: 56.6, y: -56.6 });
  assert.deepEqual(h._path, [h.moveTarget]);
  assert.equal(h._pathIndex, 0);
});

test('GAP-263: a casting lock blocks stick movement until it expires', () => {
  const w = scene(), h = w.player;
  Object.assign(h, { x: 0, y: 0, _castingUntil: w.time + 1 });
  w.input = { x: 1, y: 0 };
  w.step(.05);
  assert.equal(h.x, 0);
  assert.equal(h.y, 0);
  h._castingUntil = w.time;
  w.step(.05);
  assert.ok(h.x > 0);
});

test('GAP-355: flash keeps its aim when the landing shifts sideways', () => {
  const w = scene(), h = w.player;
  Object.assign(h, { x: -41.45, y: 35, facing: 0 });
  const { x, y } = h;
  assert.ok(w.command({ type: 'flash', x: x - 5, y }).ok);
  // GAP-100: nearestFree is centered on the intended endpoint, not the caster.
  // The nearest legal .25-grid point here is .5 west and .5 south of that endpoint.
  assert.ok(h.x < x && h.y > y);
  near(h.x, x - 5.5);
  near(h.y, y + .5);
  near(h.facing, Math.PI);
});

test('GAP-356: only the home fountain refreshes the marker for 0.3 seconds', () => {
  const w = scene(), h = w.player;
  assert.equal(h._fountainUntil, 0);
  Object.assign(h, MAP.fountains[h.team]);
  w.step(.05);
  near(h._fountainUntil, w.time + .3);
  const first = h._fountainUntil;
  w.step(.05);
  const refreshed = h._fountainUntil;
  assert.ok(refreshed > first);
  near(refreshed, w.time + .3);

  Object.assign(h, MAP.fountains[h.team === 'blue' ? 'red' : 'blue']);
  for (let i = 0; i < 5; i++) w.step(.05);
  assert.equal(h._fountainUntil, refreshed);
  assert.ok(h._fountainUntil > w.time);
  w.step(.05);
  w.step(.05);
  assert.ok(h._fountainUntil <= w.time);
});
