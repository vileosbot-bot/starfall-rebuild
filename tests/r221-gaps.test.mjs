import test from 'node:test';
import assert from 'node:assert/strict';
import { HEROES, World } from '../dist/sim.js';

const close = (actual, expected, epsilon = 1e-8) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function scene() {
  const w = new World({ noBots: true, noSpawns: true, autoBuy: false, heroId: 'tank' });
  // Isolate the minion behavior from hero AI and the real towers.
  w.entities = [];
  w._buildings = [];
  w._buildGrid();
  return w;
}

function spawn(w, team, x, y = 0, variant = 'melee') {
  w._spawnMinion({ team, lane: 'mid', variant, x, y });
  const e = w.entities.at(-1);
  // Exact test coordinates, independent of spawn-clearance relocation (GAP-030).
  Object.assign(e, { x, y, _laneOffset: 0 });
  return e;
}

function countNav(w) {
  const original = w._buildingGrid;
  let calls = 0;
  w._buildingGrid = function (...args) { calls++; return original.apply(this, args); };
  return () => calls;
}

function combat(variant, dist) {
  const w = scene();
  const m = spawn(w, 'blue', 0, 0, variant), target = spawn(w, 'red', dist);
  w._stop(m);
  Object.assign(m, { targetId: target.id, attackTimer: 0, _think: .24, _navAt: 0 });
  w._buildGrid();
  return { w, m, target };
}

const shots = (w, m) => w._pending.filter(p => p.kind === 'basic' && p.sourceId === m.id);

test('GAP-041: lateral <= 4 slides; > 4 navigates, and crossing back discards the path', () => {
  const w = scene(), m = spawn(w, 'blue', 0);
  const nav = countNav(w);
  // Mid lane is x + y = 0, so these are exactly controlled lateral distances.
  const place = lateral => { m.x = m.y = lateral / Math.SQRT2; };
  const walk = w._walk;
  let walkCalls = 0;
  // Force a blocked step to prove it does not fall back to A* on the lane.
  w._walk = () => { walkCalls++; return false; };
  try {
    place(3.99);
    w._advanceLane(m, 'mid');
    assert.equal(m.offLane, false);
    assert.equal(m._laneSliding, true);
    assert.equal(m._path.length, 1);
    assert.deepEqual(m._path[0], m.moveTarget);
    w._move(m, .05);
    assert.equal(walkCalls, 1);
    assert.equal(nav(), 0, 'blocked on-lane step must not request a navigation grid');

    place(4);
    w._advanceLane(m, 'mid');
    assert.equal(m.offLane, false, 'exactly four units remains on lane');
    assert.equal(nav(), 0);

    place(4.01);
    w._advanceLane(m, 'mid');
    assert.equal(m.offLane, true);
    assert.equal(m._laneSliding, false);
    assert.equal(nav(), 1, 'off-lane advance uses navigation immediately');
    close(m._navAt, w.time + .25);

    place(3.99);
    w._advanceLane(m, 'mid');
    assert.equal(m.offLane, false);
    assert.equal(m._laneSliding, true);
    assert.equal(nav(), 1);
    assert.deepEqual(m._path, [m.moveTarget]);
  } finally { w._walk = walk; }
});

test('GAP-041: an actual friendly structure collision slides tangentially without A*', () => {
  const w = scene(), m = spawn(w, 'blue', 0);
  const tx = 1 / Math.SQRT2, ty = -tx, nx = tx, ny = tx;
  const obstacle = { alive: true, x: .95 * tx + .45 * nx, y: .95 * ty + .45 * ny, radius: .5 };
  w._buildings = [obstacle];
  const nav = countNav(w);
  assert.ok(distance(m, obstacle) > m.radius + obstacle.radius);
  w._advanceLane(m, 'mid');
  w._move(m, .05);
  assert.equal(nav(), 0);
  assert.equal(m._laneSliding, true);
  assert.ok(m.moving, 'tangent should allow progress rather than stop');
  assert.ok(Math.abs(m.x * nx + m.y * ny) > 1e-5, 'collision changes the direction of travel');
  assert.ok(distance(m, obstacle) >= m.radius + obstacle.radius - 1e-8, 'no structure penetration');
});

test('GAP-043: every action tick refreshes the chase endpoint, while A* uses a .25s throttle and .6 displacement threshold', () => {
  const { w, m, target } = combat('melee', 6);
  const nav = countNav(w), move = w._move;
  w._move = () => {}; // Separate endpoint refresh from physical movement.
  try {
    w.time = 1;
    w._tickMinion(m, .01);
    assert.ok(m._think > 0, 'the target-selection branch has not run');
    assert.deepEqual(m.moveTarget, { x: 6, y: 0 });
    assert.equal(nav(), 1);
    const path = m._path;
    close(m._navAt, 1.25);

    Object.assign(target, { x: 6.2, y: .2 });
    w.time = 1.1;
    w._tickMinion(m, .01);
    assert.ok(m._think > 0);
    assert.deepEqual(m.moveTarget, { x: 6.2, y: .2 });
    assert.equal(m._path, path, 'the direct path array is reused before the deadline');
    assert.deepEqual(m._path[0], m.moveTarget, 'GAP-090 refreshes the single direct waypoint');
    assert.equal(nav(), 1);

    Object.assign(target, { x: 6.4, y: .3 });
    w.time = 1.249;
    w._tickMinion(m, .01);
    assert.deepEqual(m.moveTarget, { x: 6.4, y: .3 });
    assert.equal(nav(), 1);

    w.time = 1.25;
    w._tickMinion(m, .01);
    assert.ok(m._think > 0);
    assert.equal(nav(), 1, 'GAP-088: .5 displacement does not trigger a replan');
    assert.equal(m._path, path);
    assert.deepEqual(m._path[0], m.moveTarget);
    close(m._navAt, 1.25);

    Object.assign(target, { x: 6.7, y: .3 });
    w.time = 1.26;
    w._tickMinion(m, .01);
    assert.equal(nav(), 2, 'displacement from the last plan exceeds .6');
    assert.notEqual(m._path, path);
    close(m._navAt, 1.51);

    m.stunTimer = .5;
    target.x = 7;
    w.time = 1.3;
    w._tickMinion(m, .01);
    assert.deepEqual(m.moveTarget, { x: 6.7, y: .3 });
    assert.equal(nav(), 2);
    assert.equal(m.targetId, target.id);
  } finally { w._move = move; }
});

test('GAP-043: chase on the lane changes from direct sliding to navigation immediately', () => {
  const { w, m, target } = combat('melee', 6);
  m.targetId = null;
  w._advanceLane(m, 'mid');
  assert.equal(m._laneSliding, true);
  m._navAt = w.time + .2; // Old navigation deadline must not retain the direct waypoint.
  const nav = countNav(w), move = w._move;
  m.targetId = target.id;
  w._move = () => {};
  try { w._tickMinion(m, .01); } finally { w._move = move; }
  assert.equal(m._laneSliding, false);
  assert.equal(nav(), 1);
  assert.deepEqual(m.moveTarget, { x: target.x, y: target.y });
});

test('GAP-043: leaving attack range between thoughts resumes a stopped chase', () => {
  const { w, m, target } = combat('melee', 2);
  m.attackTimer = 1;
  const move = w._move;
  w._move = () => {};
  try {
    w._tickMinion(m, .01);
    assert.equal(m.moveTarget, null);
    target.x = 5;
    w.time += .01;
    w._tickMinion(m, .01);
    assert.ok(m._think > 0);
    assert.equal(m.targetId, target.id);
    assert.deepEqual(m.moveTarget, { x: 5, y: 0 });
  } finally { w._move = move; }
});

test('GAP-044: every base minion variant winds up for .245s before damage or launch', () => {
  for (const [variant, dist, projectileSpeed] of [
    ['melee', 1.5, 0], ['super', 2, 0], ['ranged', 6, 18], ['siege', 8, 14]
  ]) {
    const { w, m, target } = combat(variant, dist);
    const hp = target.hp, start = w.time, effects = w.effects.length;
    assert.ok(w._basicAttack(m, target), variant);
    close(m._minionWindup.at - start, .245);
    close(m.attackTimer, 1 / m.attackSpeed);
    assert.equal(m._minionWindup.targetId, target.id);
    assert.equal(target.hp, hp);
    assert.equal(shots(w, m).length, 0);
    assert.equal(w.effects.length, effects);
    assert.equal(w._basicAttack(m, target), false, 'cannot start a second windup');

    const position = [m.x, m.y];
    w.time = start + .244;
    w._tickMinion(m, .01);
    assert.deepEqual([m.x, m.y], position);
    assert.equal(target.hp, hp);
    assert.equal(shots(w, m).length, 0);
    assert.equal(w.effects.length, effects);

    w.time = start + .245;
    w._tickMinion(m, .001);
    assert.equal(m._minionWindup, null);
    if (!projectileSpeed) {
      assert.ok(w.effects.slice(effects).some(fx => fx.kind === 'slash'), 'melee slash starts at release');
      assert.ok(target.hp < hp, `${variant} damage releases after windup`);
      assert.equal(shots(w, m).length, 0);
    } else {
      assert.equal(w.effects.length, effects + 1);
      assert.equal(w.effects.at(-1).kind, 'projectile');
      assert.equal(target.hp, hp);
      const [shot] = shots(w, m);
      assert.equal(shots(w, m).length, 1);
      close(shot.at - start, .245 + dist / projectileSpeed);
      assert.equal(shot.targetId, target.id);
      assert.equal(shot.flight.speed, projectileSpeed);
      // GAP-251: FW/OW @1890486, contact at half the target radius.
      // Freeze the geometric deadline; shot.at is a mutable audio ETA.
      const hitAt = start + .245 + (dist - target.radius * .5) / projectileSpeed;
      w.time = hitAt - .001;
      w._processPending();
      assert.equal(target.hp, hp, 'flight has not completed');
      assert.deepEqual(shots(w, m), [shot]);
      w.time = hitAt;
      w._processPending();
      assert.ok(target.hp < hp, `${variant} damage releases at projectile impact`);
      assert.equal(shots(w, m).length, 0);
    }
    const after = target.hp;
    w._processPending();
    assert.equal(target.hp, after, 'no duplicate damage');
  }
});

test('GAP-044/251: siege at distance 8 hits on the first frame reaching half the target radius', () => {
  const { w, m, target } = combat('siege', 8);
  target.stunTimer = 100;
  // Keep the target visible in this isolated time/flight fixture.
  w._updateVisibility = () => {};
  const hp = target.hp, start = w.time;
  assert.ok(w._basicAttack(m, target));
  for (let i = 0; i < 4; i++) w.step(.05);
  assert.equal(shots(w, m).length, 0);
  assert.equal(target.hp, hp);
  w.step(.05);
  const [shot] = shots(w, m);
  assert.ok(shot);
  close(shot.at - start, .245 + 8 / 14);
  // GAP-251: the stationary melee target has radius .5, so contact is
  // .245 + (8 - .25) / 14 = .798571...; the first .05s frame is .80.
  close(target.radius, .5);
  assert.equal(shot.flight.speed, 14);
  for (let i = 0; i < 10; i++) w.step(.05);
  close(w.time - start, .75);
  assert.equal(target.hp, hp);
  assert.deepEqual(shots(w, m), [shot]);
  w.step(.05);
  close(w.time - start, .8);
  assert.ok(target.hp < hp);
  assert.equal(shots(w, m).length, 0);
  const after = target.hp;
  w.step(.05);
  close(w.time - start, .85);
  assert.equal(target.hp, after, 'impact is not repeated on the old arrival frame');
});

test('GAP-044/046: stun or an invalid locked target cancels an unreleased windup', () => {
  for (const mode of ['stun', 'death', 'retreat', 'disarm']) {
    const { w, m, target } = combat('siege', 8);
    const hp = target.hp;
    assert.ok(w._basicAttack(m, target));
    if (mode === 'stun') m.stunTimer = 1;
    if (mode === 'death') { target.alive = false; target.hp = 0; }
    // GAP-250: KW=2 is an inclusive windup tolerance, not acquisition range.
    if (mode === 'retreat') target.x = m.x + m.range + target.radius + 2 + .01;
    if (mode === 'disarm') m._disarmUntil = w.time + 1;
    w.time += .245;
    w._buildGrid();
    w._tickMinion(m, .01);
    assert.equal(m._minionWindup, null, mode);
    assert.equal(m.attackTimer, 0, mode);
    assert.equal(m.attackFlash, 0, mode);
    assert.equal(shots(w, m).length, 0, mode);
    if (mode !== 'death') assert.equal(target.hp, hp);
    if (mode === 'stun') assert.equal(m.targetId, target.id, 'GAP-046 target retention');
  }
});

test('r221 isolation: hero basic uses _basicWindup (GAP-521) without _minionWindup and uses .25s navigation; fighter speed is 6.3', () => {
  const { w, target } = combat('melee', 6);
  const h = w.player;
  Object.assign(h, { x: 5, y: 0, attackTimer: 0 });
  const hp = target.hp;
  assert.ok(w._basicAttack(h, target));
  assert.equal(target.hp, hp, 'GAP-521: hero basic attack waits for windup before impact');
  assert.ok(h._basicWindup);
  assert.equal(h._minionWindup, undefined);
  w.time = h._basicWindup.at;
  w._advanceBasicWindup(h);
  assert.ok(target.hp < hp, 'tank basic attack settles once windup finishes');
  w._setGoal(h, 0, 0, true);
  close(h._navAt, w.time + .25);
  assert.equal(HEROES.find(def => def.id === 'fighter').stats.speed, 6.3);
});
