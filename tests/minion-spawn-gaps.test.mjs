import test from 'node:test';
import assert from 'node:assert/strict';
import { World, MAP } from '../dist/sim.js';

const N6 = [-.9, .9, 0, -1.7, 1.7, .5];

function world() {
  return new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'tank' });
}

function spawn(w, job) {
  w._spawnMinion(job);
  return w.entities.at(-1);
}

function laneNormal(lane, team) {
  const points = MAP.lanes[lane];
  const from = team === 'blue' ? points[0] : points.at(-1);
  const to = team === 'blue' ? points[1] : points.at(-2);
  const dx = to.x - from.x, dy = to.y - from.y, length = Math.hypot(dx, dy);
  return { x: -dy / length, y: dx / length };
}

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function isBody(e) {
  return e.alive && e.type !== 'tower' && e.type !== 'core' && !e._roll && !e._dash && !e._leap;
}

test('GAP-029: six same-wave slots use distinct N6 lane-normal spawn offsets', () => {
  const wave = world();
  wave._spawnWave();
  const scheduled = wave._pending.filter(job => job.kind === 'spawn' && job.team === 'blue' && job.lane === 'mid');
  assert.deepEqual(scheduled.map(job => job.index), [0, 1, 2]);

  const w = world(), lane = 'mid', team = 'blue', base = { x: -41, y: 41 };
  const normal = laneNormal(lane, team), spawned = [], positions = [];
  for (let index = 0; index < N6.length; index++) {
    // The real wave staggers spawns by 0.6s; advance earlier minions so they leave the spawn disk.
    for (const previous of spawned) {
      w._buildGrid();
      w._tickMinion(previous, .6);
    }
    const minion = spawn(w, { team, lane, variant: 'melee', ...base, index });
    spawned.push(minion);
    positions.push({ x: minion.x, y: minion.y });
    close(minion._laneOffset, N6[index]);
    close(minion.x, base.x + normal.x * N6[index]);
    close(minion.y, base.y + normal.y * N6[index]);
  }
  for (let i = 0; i < positions.length; i++) for (let j = i + 1; j < positions.length; j++) {
    assert.ok(distance(positions[i], positions[j]) > 1e-6, `slots ${i} and ${j} share a spawn point`);
  }
});

test('GAP-030: occupied spawn point relocates to a free point within 0.8', () => {
  const w = world(), blocker = w.player;
  Object.assign(blocker, { x: .4, y: 0 });
  const origin = { x: 0, y: 0 };
  const minion = spawn(w, { team: 'blue', lane: 'mid', variant: 'melee', ...origin, index: 2 });
  assert.ok(distance(minion, origin) <= .8 + 1e-8, `relocation exceeded 0.8: ${distance(minion, origin)}`);
  for (const other of w.entities) {
    if (other === minion || !isBody(other)) continue;
    const contact = (minion.radius + other.radius) * .85;
    assert.ok(distance(minion, other) >= contact - 1e-8, `spawn overlaps entity ${other.id}`);
  }
});

test('GAP-031: newborn minion immediately acquires an in-range enemy and waits 0.25s', () => {
  const w = world();
  const foe = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(foe, { x: -35, y: 41 });
  foe.visibleTo.blue = true;
  const minion = spawn(w, { team: 'blue', lane: 'mid', variant: 'melee', x: -41, y: 41, index: 2 });
  assert.equal(minion.targetId, foe.id);
  close(minion._think, .25);
});
