import test from 'node:test';
import assert from 'node:assert/strict';
import { HERO_SCREEN_FRACTION, SHAKE_DECAY, Renderer3D, updateLocomotion } from '../dist/render3d.js';

test('camera hero occupancy matches the 1/10 reference scale and shake decay aligns with original', () => {
  assert.equal(HERO_SCREEN_FRACTION, 1 / 10);
  assert.equal(SHAKE_DECAY, 2.4);
});

test('render position interpolation smooths 30 Hz steps at 60 Hz and snaps on teleports', () => {
  const r = Object.create(Renderer3D.prototype);
  r.prevPos = new Map();
  r.fxWorld = null;
  const hero = { id: 1, x: 10, y: 20, alive: true };
  const world = { entities: [hero] };
  r.fxWorld = world;
  r.snapshot(world);
  hero.x = 10.4; hero.y = 20.2;
  assert.deepEqual(r._renderPos(hero, 0), { x: 10, y: 20 });
  const mid = r._renderPos(hero, 0.5);
  assert.ok(Math.abs(mid.x - 10.2) < 1e-9 && Math.abs(mid.y - 20.1) < 1e-9, `midpoint interpolated: ${JSON.stringify(mid)}`);
  assert.deepEqual(r._renderPos(hero, 1), { x: 10.4, y: 20.2 });

  // Teleport (>3u) snaps immediately rather than smearing across the map
  r.snapshot(world);
  hero.x = 20; hero.y = 20;
  assert.deepEqual(r._renderPos(hero, 0.5), { x: 20, y: 20 });

  // Alive transition snaps immediately
  r.snapshot(world);
  hero.x = 20.3; hero.alive = false;
  assert.deepEqual(r._renderPos(hero, 0.5), { x: 20.3, y: 20 });
});

test('render locomotion holds its gait across 30 Hz simulation gaps at 60 Hz render cadence', () => {
  const state = { move: 0 };
  const dt = 1 / 60;
  const samples = [];
  for (let frame = 0; frame < 12; frame++) {
    const speed = frame % 2 === 0 ? 12 : 0;
    updateLocomotion(state, speed, dt, true, false);
    samples.push(state.move);
  }
  assert.ok(samples[9] > .8, `movement blend should settle while sim updates every other frame: ${samples[9]}`);
  assert.ok(samples.slice(2, 12).every((value, i, values) => i === 0 || value >= values[i - 1] - .04), `movement blend should not flicker: ${samples.join(',')}`);
  updateLocomotion(state, 12, dt, true, true);
  assert.equal(state.moveHold, 0, 'teleport clears the movement hold');
});
