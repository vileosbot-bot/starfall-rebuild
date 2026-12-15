import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

// Use the real movement implementation and map, without bots, spawning or ticks
// unrelated to the movement operation under test.
function scene(x = 0, y = 0, radius = .6) {
  const w = Object.create(World.prototype);
  Object.assign(w, { time: 0, _buildings: [], _navGrids: new Map() });
  const e = { id: 1, type: 'hero', x, y, radius, alive: true, speed: 6,
    slowTimer: 0, slowAmount: 0, _path: [], _pathIndex: 0, _navAt: 0, moveTarget: null };
  return { w, e };
}
const near = (a, b) => assert.ok(Math.abs(a-b) < 1e-8, `${a} != ${b}`);
const node = (x, y) => Math.round((y+58)/.5)*233 + Math.round((x+58)/.5);
function plans(w) {
  let calls = 0;
  const grid = w._buildingGrid;
  w._buildingGrid = function (...args) { calls++; return grid.apply(this, args); };
  return () => calls;
}

test('GAP-082: short strong skill slow expires into the longer item slow', () => {
  const { w, e } = scene();
  const source = { id: 2, items: ['winter_scepter'] };
  w._skillHit(source, e, 0, 'magic', { slow: .5, slowDur: .25 });
  near(e.slowAmount, .5); near(e.slowTimer, 1); near(w._moveSpeed(e), 3);
  w._timers(e, .25);
  near(e.slowAmount, .2); near(e.slowTimer, .75); near(w._moveSpeed(e), 4.8);
  w._timers(e, .75);
  near(e.slowAmount, 0); near(e.slowTimer, 0); near(w._moveSpeed(e), 6);
});

test('GAP-082: independent sources and legacy assignments retain their own expiry', () => {
  const { w, e } = scene();
  e.slowAmount = .15; e.slowTimer = 2;
  w._skillHit({ id: 2 }, e, 0, 'magic', { slow: .4, slowDur: .5 });
  w._timers(e, .25);
  w._skillHit({ id: 3 }, e, 0, 'magic', { slow: .2, slowDur: 1 });
  w._timers(e, .25);
  near(e.slowAmount, .2); near(e.slowTimer, 1.5);
  w._timers(e, .75);
  near(e.slowAmount, .15); near(e.slowTimer, .75);
  w._timers(e, .75);
  near(e.slowAmount, 0); near(e.slowTimer, 0);
});

test('GAP-084: grid clearance is radius-specific and movement uses capped nav radius', () => {
  const { w, e } = scene(-40.2, 0, .9);
  // Real wall boundary: half-unit grid node clearance is between .56 and .86.
  const at = node(-45.5, 13.5);
  assert.equal(w._buildingGrid(.5)[at], 1);
  assert.equal(w._buildingGrid(.8)[at], 0);
  assert.equal(w._buildingGrid(.9)[at], 0);
  assert.equal(w._offset(e, -.29, 0), false, 'large unit needs .8 terrain clearance');
  e.radius = .5;
  assert.equal(w._offset(e, -.29, 0), true, 'small unit fits');
});

test('GAP-085: goal snaps beyond 12 cells while a start beyond eight is rejected', () => {
  const { w, e } = scene(20, 0);
  // The real wall blocks the straight path toward (36, 0). Isolate nearest-node
  // search on the .5-unit lattice with exactly one reachable cell.
  const grid = new Uint8Array(233*233);
  w._buildingGrid = () => grid;
  grid[node(21, 0)] = 1; // two cells from the start, 30 from the goal
  w._setGoal(e, 36, 0, true);
  assert.deepEqual(e._path, [{ x: 21, y: 0 }], 'goal may search 30 grid cells');
  grid.fill(0);
  grid[node(24.5, 0)] = 1; // nine cells away from the start
  w._setGoal(e, 36, 0, true);
  assert.deepEqual(e._path, [{ x: 36, y: 0 }], 'no legal start: keep existing empty-A* fallback');
});

test('GAP-087: adaptive trace catches a wall corner missed by 1.1-unit samples', () => {
  const { w, e } = scene(-15.4, 9.1, .5);
  const goal = { x: -10.8, y: 3.13 };
  w._setGoal(e, goal.x, goal.y, true);
  assert.ok(e._path.length > 1 || e._path[0].x !== goal.x || e._path[0].y !== goal.y,
    'the corner must not be accepted as a one-segment direct route');
});

test('GAP-088: both .6 target shift and .25 seconds are required for replanning', () => {
  const { w, e } = scene();
  const count = plans(w);
  w._setGoal(e, 4, 0);
  near(e._navAt, .25);
  w.time = .249;
  w._setGoal(e, 4.7, 0);
  assert.equal(count(), 1, 'target moved but throttle has not elapsed');
  w.time = .25;
  w._setGoal(e, 4.7, 0);
  assert.equal(count(), 2, 'shift is measured from the last actual plan');
  near(e._navAt, .5);
  w.time = .5;
  w._setGoal(e, 5.2, 0);
  assert.equal(count(), 2, 'elapsed throttle alone is insufficient');
});

test('GAP-089: path expires strictly after two seconds, including a stationary click goal', () => {
  const { w, e } = scene();
  const count = plans(w);
  w._setGoal(e, 4, 0);
  w.time = 2;
  w._setGoal(e, 4, 0);
  assert.equal(count(), 1);
  w.time = 2.001;
  w._move(e, .05);
  assert.equal(count(), 2, 'movement tick replans an aged path without a new command');
  near(e._navPlannedAt, 2.001);
  w.time = 4.002;
  w._setGoal(e, 4, 0);
  assert.equal(count(), 3);
});

test('GAP-090: one direct waypoint follows a moving goal, but not through an obstacle', () => {
  const { w, e } = scene();
  w._buildings = [{ x: 2, y: 1, radius: .1, alive: true }];
  const count = plans(w);
  w._setGoal(e, 4, 0);
  const path = e._path;
  w.time = .1;
  w._setGoal(e, 4.2, 0);
  assert.equal(e._path, path);
  assert.deepEqual(path, [{ x: 4.2, y: 0 }]);
  w.time = .15;
  w._setGoal(e, 4, 2);
  assert.deepEqual(e.moveTarget, { x: 4, y: 2 });
  assert.deepEqual(path, [{ x: 4.2, y: 0 }], 'blocked direct endpoint is not accepted');
  assert.equal(count(), 1);
});

test('GAP-092: one frame traverses multiple waypoints without overspending the budget', () => {
  const { w, e } = scene();
  e._path = [{ x: .15, y: 0 }, { x: .15, y: .2 }, { x: 1, y: .2 }];
  e.moveTarget = e._path.at(-1);
  w._move(e, .1);
  near(e.x, .4); near(e.y, .2);
  assert.equal(e._pathIndex, 2);
  assert.equal(e.moving, true);
});

test('GAP-095: terrain slide uses at most .3-unit slices and follows the clearance gradient', () => {
  const { w, e } = scene(-19.5, 13, .6);
  const offset = w._offset;
  let attempts = 0;
  w._offset = function (unit, dx, dy) {
    attempts++;
    assert.ok(Math.hypot(dx,dy) <= .3+1e-8);
    return offset.call(this, unit, dx, dy);
  };
  const { x, y } = e;
  assert.equal(w._walk(e, .6, -1.2), false, 'a slide is not a full waypoint step');
  assert.ok(attempts >= 5);
  assert.ok(e.x > x && e.y < y, 'slide follows the diagonal wall instead of stopping');
  assert.ok(e.x+e.y >= -7.5+.6*Math.SQRT2-1e-8, 'stays outside the sloped wall');
  assert.ok(Math.hypot(e.x-x, e.y-y) <= Math.hypot(.6,1.2)+1e-8);
});

test('GAP-096: low progress picks the side with more clearance near a wall corner', () => {
  const { w, e } = scene(-15.6, 8.95, .6);
  const start = { x: e.x, y: e.y }, dx = -Math.sqrt(3)/2, dy = -.5;
  const straight = { ...e };
  w._walk(straight, dx*.3, dy*.3, true);
  assert.ok(Math.hypot(straight.x-start.x, straight.y-start.y) < .3*.35);
  w._directMove(e, dx, dy, .05);
  // Right of the stick direction has the greater .6-unit sample clearance.
  assert.ok(e.x < straight.x-.05 && e.y > straight.y+.05);
  assert.ok(Math.hypot(e.x-start.x, e.y-start.y) <= .3+1e-8);
  near(e.facing, Math.atan2(dy, dx));
});

test('GAP-096: equal-clearance side movement stops instead of creeping along the map edge', () => {
  const { w, e } = scene(56.85, 0, .6);
  w._directMove(e, 1, 0, .05);
  near(e.x, 56.85); near(e.y, 0);
  assert.equal(e.moving, false);
  near(e.facing, 0);
});

test('GAP-096: AI dodge direction does not enter the joystick-only side fallback', () => {
  const { w, e } = scene(-15.6, 8.95, .6);
  const dx = -Math.sqrt(3)/2, dy = -.5;
  const straight = { ...e };
  w._walk(straight, dx*.3, dy*.3, true);
  e._dodgeDir = { x: dx, y: dy };
  w._move(e, .05);
  near(e.x, straight.x); near(e.y, straight.y);
});
