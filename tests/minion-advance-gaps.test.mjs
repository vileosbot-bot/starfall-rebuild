import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, World } from '../dist/sim.js';

function world() {
  return new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'tank' });
}

function spawn(w, team, x, y = 0, variant = 'melee') {
  w._spawnMinion({ team, lane: 'mid', variant, x, y });
  return w.entities.at(-1);
}

function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

function laneProjection(p, lane) {
  const pts = MAP.lanes[lane];
  let total = 0, nearest = Infinity, progress = 0, projected = pts[0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (len * len)));
    const q = { x: a.x + dx * t, y: a.y + dy * t };
    const d = distance(p, q);
    if (d < nearest) { nearest = d; progress = total + len * t; projected = q; }
    total += len;
  }
  return { progress, total, distance: nearest, point: projected };
}

function lanePoint(lane, progress) {
  const pts = MAP.lanes[lane];
  let left = Math.max(0, progress);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], len = distance(a, b);
    if (left <= len) return { x: a.x + (b.x - a.x) * left / len, y: a.y + (b.y - a.y) * left / len };
    left -= len;
  }
  return { ...pts.at(-1) };
}

function captureGoal(w, e, advance) {
  let goal = null;
  const original = w._setGoal;
  w._setGoal = (unit, x, y) => { if (unit === e) goal = { x, y }; else original.call(w, unit, x, y); };
  try { advance(); } finally { w._setGoal = original; }
  assert.ok(goal, 'advance should set a movement goal');
  return goal;
}

const close = (actual, expected, epsilon = 1e-7) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);

// On the first mid-lane segment, blue travels along (+1,-1); its left normal is (+1,+1).
const tangent = { x: 1 / Math.SQRT2, y: -1 / Math.SQRT2 };
const normal = { x: 1 / Math.SQRT2, y: 1 / Math.SQRT2 };
const midStart = MAP.lanes.mid[0];
function midPosition(progress, lateral) {
  const base = { x: midStart.x + tangent.x * progress, y: midStart.y + tangent.y * progress };
  return { x: base.x + normal.x * lateral, y: base.y + normal.y * lateral };
}

test('GAP-037: invalid held target forces a fresh selection on this tick', () => {
  const w = world();
  const m = spawn(w, 'blue', 0), stale = spawn(w, 'red', 5), replacement = spawn(w, 'red', 6.5);
  m.targetId = stale.id;
  m._think = .2;
  stale.alive = false; stale.hp = 0;
  w._buildGrid();
  const move = w._move;
  w._move = () => {};
  try { w._tickMinion(m, .05); } finally { w._move = move; }
  assert.equal(m.targetId, replacement.id);
  assert.equal(m._think, .25);
});

test('GAP-038/039: lane advance uses three units and preserves the signed lane normal offset', () => {
  const w = world();
  const position = midPosition(2, .4);
  const m = spawn(w, 'blue', position.x, position.y);
  m._laneOffset = .4;
  const before = laneProjection(m, 'mid');
  const goal = captureGoal(w, m, () => w._advanceLane(m, 'mid'));
  const after = laneProjection(goal, 'mid');
  close(after.progress - before.progress, 3);
  close(after.distance, .4);
  const expected = midPosition(5, .4);
  close(goal.x, expected.x);
  close(goal.y, expected.y);
});

test('GAP-039: red advances backwards along the lane without reversing the lateral offset', () => {
  const w = world();
  const position = midPosition(8, .4);
  const m = spawn(w, 'red', position.x, position.y);
  m._laneOffset = .4;
  const goal = captureGoal(w, m, () => w._advanceLane(m, 'mid'));
  const expected = midPosition(5, .4);
  close(goal.x, expected.x);
  close(goal.y, expected.y);
});

test('GAP-040: a minion more than seven units off lane still advances instead of returning to projection', () => {
  const w = world();
  const position = midPosition(2, 8.5);
  const m = spawn(w, 'blue', position.x, position.y);
  m._laneOffset = .6;
  const before = laneProjection(m, 'mid');
  assert.ok(before.distance > 7);
  const goal = captureGoal(w, m, () => w._advanceLane(m, 'mid'));
  const after = laneProjection(goal, 'mid');
  close(after.progress - before.progress, 3);
  close(after.distance, .6);
});

test('GAP-042: only one unit remaining completes the lane, without a structure-vulnerability gate', () => {
  const w = world();
  const core = w.entities.find(e => e.type === 'core' && e.team === 'red');
  let vulnerabilityChecks = 0;
  w.isStructureVulnerable = () => { vulnerabilityChecks++; return false; };

  const remaining15 = spawn(w, 'blue', 0);
  const projection = laneProjection(MAP.lanes.mid.at(-1), 'mid');
  const shortOfEnd = lanePoint('mid', projection.total - 1.5);
  Object.assign(remaining15, shortOfEnd, { _laneOffset: 0 });
  const notCompleteGoal = captureGoal(w, remaining15, () => w._advanceLane(remaining15, 'mid'));
  assert.ok(distance(notCompleteGoal, core) > 1);
  close(notCompleteGoal.x, MAP.lanes.mid.at(-1).x);
  close(notCompleteGoal.y, MAP.lanes.mid.at(-1).y);

  const remaining1 = spawn(w, 'blue', 0);
  const atThreshold = lanePoint('mid', projection.total - 1);
  Object.assign(remaining1, atThreshold, { _laneOffset: 0 });
  const coreGoal = captureGoal(w, remaining1, () => w._advanceLane(remaining1, 'mid'));
  assert.deepEqual(coreGoal, { x: core.x, y: core.y });
  assert.equal(vulnerabilityChecks, 0);
});

test('GAP-046: a stunned minion retains its invalid target until it can think again', () => {
  const w = world();
  const m = spawn(w, 'blue', 0), target = spawn(w, 'red', 4);
  m.targetId = target.id;
  m._think = .2;
  m.stunTimer = 1;
  target.alive = false; target.hp = 0;
  const replacement = spawn(w, 'red', 5.5);
  w._buildGrid();
  const move = w._move, attack = w._basicAttack;
  w._move = () => assert.equal(m.stunTimer, 0, 'stunned minion attempted to move');
  w._basicAttack = () => assert.fail('minion unexpectedly attacked');
  try {
    w._tickMinion(m, .05);
    assert.equal(m.targetId, target.id);
    close(m._think, .15);
    m.stunTimer = 0;
    w._tickMinion(m, .05);
  } finally { w._move = move; w._basicAttack = attack; }
  assert.equal(m.targetId, replacement.id);
});
