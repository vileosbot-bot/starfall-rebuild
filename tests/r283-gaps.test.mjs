import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES, World } from '../dist/sim.js';

const cell = .5, half = 58, n = 233;
const node = (x, y) => ((y + half) / cell) * n + (x + half) / cell;
function scene() {
  const w = new World({ heroId: 'fighter', noBots: true, noSpawns: true, autoBuy: false });
  w._buildings = [];
  Object.assign(w.player, { x: 0, y: 0 });
  return w;
}

test('GAP-083: inclusive half-unit lattice spans -58 to +58 with signed radius clearance', () => {
  const w = scene(), small = w._buildingGrid(.3), large = w._buildingGrid(.58);
  assert.equal(small.length, 233 * 233);
  assert.equal(large.length, 233 * 233);
  for (const side of [-1, 1]) {
    for (const axis of ['x', 'y']) {
      const at = d => axis === 'x' ? node(side*d, 0) : node(0, side*d);
      assert.equal(small[at(58)], 0);
      assert.equal(small[at(57.5)], 0);
      assert.equal(small[at(57)], 1, 'a half-unit node outside the old lattice is usable');
      assert.equal(large[at(57)], 0, 'clearance remains radius-dependent');
      assert.equal(large[at(56.5)], 1);
    }
  }
  assert.equal(large[node(0,0)], 1);
  assert.equal(large[node(-34,25)], 0, 'wall interior remains blocked');
  assert.equal(HEROES.find(h => h.id === 'fighter').stats.speed, 6.3);
});

test('GAP-083: finer building raster, cache reuse and destruction update', () => {
  const w = scene();
  const b = { alive: true, x: 1, y: 0, radius: .15 };
  w._buildings = [b];
  const grid = w._buildingGrid(.2);
  assert.equal(grid[node(.5,0)], 1);
  assert.equal(grid[node(1,0)], 0);
  assert.equal(grid[node(1.5,0)], 1);
  assert.equal(w._buildingGrid(.2), grid);
  assert.equal(w._buildingGrid(.4)[node(.5,0)], 0);
  b.alive = false;
  const opened = w._buildingGrid(.2);
  assert.notEqual(opened, grid);
  assert.equal(opened[node(1,0)], 1);
});

test('GAP-083: blocked order follows fine-grid waypoints and reaches its exact goal', () => {
  const w = scene(), h = w.player;
  h.radius = .2;
  const b = { alive: true, x: 1, y: 0, radius: .15 };
  w._buildings = [b];
  const goal = { x: 2, y: 0 };
  w._setGoal(h, goal.x, goal.y, true);
  assert.ok(h._path.length > 1);
  assert.deepEqual(h._path.at(-1), goal);
  assert.ok(h._path.slice(0,-1).some(p => p.y !== 0 &&
    (p.x / 1.25 % 1 !== 0 || p.y / 1.25 % 1 !== 0)));
  let a = { x: h.x, y: h.y };
  for (const p of h._path) {
    assert.ok(Number.isInteger(p.x / cell));
    assert.ok(Number.isInteger(p.y / cell));
    const dx = p.x-a.x, dy = p.y-a.y, len2 = dx*dx + dy*dy;
    const t = len2 ? Math.max(0, Math.min(1, ((b.x-a.x)*dx+(b.y-a.y)*dy)/len2)) : 0;
    assert.ok(Math.hypot(b.x-a.x-t*dx, b.y-a.y-t*dy) >= b.radius+h.radius-1e-8);
    a = p;
  }
  for (let i = 0; i < 60 && h.moveTarget; i++) {
    w._move(h, .05);
    assert.ok(Math.hypot(h.x-b.x,h.y-b.y) >= b.radius+h.radius-1e-8);
  }
  assert.ok(Math.hypot(h.x-goal.x,h.y-goal.y) < 1e-8);
  assert.equal(h.moveTarget, null);
  b.alive = false;
  Object.assign(h, { x: 0, y: 0 });
  w._setGoal(h, goal.x, goal.y, true);
  assert.deepEqual(h._path, [goal]);
});
