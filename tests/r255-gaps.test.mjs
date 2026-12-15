import test from 'node:test';
import assert from 'node:assert/strict';
import { World, MAP } from '../dist/sim.js';

function scene(heroId = 'tank', x = 0, y = 0) {
  const w = new World({ heroId, noBots: true, noSpawns: true, autoBuy: false });
  const h = w.player;
  Object.assign(h, { x, y, skillLevels: [1, 1, 1] });
  return { w, h };
}
const near = (a, b) => assert.ok(Math.abs(a-b) < 1e-8, a + ' vs ' + b);
function advance(w, frames) { for (let i = 0; i < frames; i++) w.step(.05); }
function castDash(w, h, slot = 0) {
  w._buildGrid();
  assert.ok(w._cast(h, slot, h.x+10, h.y).ok);
  return h._dash.castFx;
}

test('GAP-093: repeated clicks cannot postpone forced replan after .35s of poor progress', () => {
  const { w, h } = scene();
  w._walk = () => false;
  const setGoal = w._setGoal;
  let replans = 0;
  w._setGoal = function (...args) { replans++; return setGoal.apply(this, args); };
  for (let i = 1; i <= 8; i++) {
    w.time += .05;
    assert.ok(w.command({ type: 'move', x: 4, y: 0 }).ok);
    const before = replans;
    w._move(h, .05);
    assert.equal(replans-before, i === 8 ? 1 : 0);
    near(h._stuckTime, i === 8 ? 0 : i*.05);
    assert.ok(h.moveTarget);
  }
});

test('GAP-093: actual displacement threshold resets streak; lane slides never replan', () => {
  const { w, h } = scene();
  w._setGoal(h, 4, 0, true);
  let fraction = .34;
  w._walk = (e, dx, dy) => { e.x += dx*fraction; e.y += dy*fraction; return false; };
  w._move(h, .05); near(h._stuckTime, .05);
  fraction = .36;
  w._move(h, .05); near(h._stuckTime, 0);
  fraction = 0;
  h._laneSliding = true;
  w._setGoal = () => assert.fail('lane slide must not enter A*');
  for (let i = 0; i < 10; i++) w._move(h, .05);
  near(h._stuckTime, 0);
  w._stop(h); near(h._stuckTime, 0);
});

test('GAP-097/098: live dash advances at speed and finds a hero entering mid-charge', () => {
  const { w, h } = scene();
  const foe = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(foe, { x: 4.2, y: 5, _revealedUntil: 10 });
  foe.visibleTo.blue = true;
  const fx = castDash(w, h);
  near(h.x, 0);
  advance(w, 2); near(h.x, 2.2);
  assert.equal(foe.hp, foe.maxHp);
  foe.y = 0;
  advance(w, 1);
  assert.equal(h._dash, null);
  assert.equal(fx.endReason, 'hit');
  near(h.x, 4.2-1.1-foe.radius);
  assert.ok(foe.hp < foe.maxHp && foe.stunTimer > 0);
  assert.equal(w.effects.filter(e => e.vfx === 'tank_s1_impact').length, 1);
});

test('GAP-099: arrived and wall resolve once, and non-wall sweep uses .2 slices', () => {
  const free = scene(), fx = castDash(free.w, free.h);
  advance(free.w, 8); near(free.h.x, 7.5);
  assert.equal(fx.endReason, 'arrived');
  assert.equal(free.w.effects.filter(e => e.vfx === 'tank_s1_impact').length, 1);
  const { w, h } = scene('tank', -51, 21);
  const preview = w._dashEnd(h, -43.5, 21, 7.5, false);
  near(preview.x, -47.25);
  const wallFx = castDash(w, h);
  advance(w, 4);
  assert.equal(h._dash, null);
  assert.equal(wallFx.endReason, 'wall');
  near(wallFx.toX, h.x);
  assert.equal(w.effects.filter(e => e.vfx === 'tank_s1_impact').length, 1);
});

test('GAP-099: even short control interrupts without impact or queued flash', () => {
  const { w, h } = scene(), fx = castDash(w, h);
  advance(w, 1); near(h.x, 1.1);
  assert.ok(w._flash(h, h.x, h.y-5).ok);
  h.stunTimer = .02;
  advance(w, 1);
  assert.equal(h._dash, null);
  assert.equal(fx.endReason, 'interrupted');
  near(h.x, 1.1); near(fx.toX, h.x);
  assert.equal(h.flashCooldown, 0);
  assert.equal(w.effects.filter(e => e.vfx === 'tank_s1_impact').length, 0);
  const other = scene(), deathFx = castDash(other.w, other.h);
  other.w._kill(other.h, null);
  assert.equal(deathFx.endReason, 'interrupted');
  assert.equal(other.h._dash, null);
  assert.equal(other.w.effects.filter(e => e.vfx === 'tank_s1_impact').length, 0);
});

test('GAP-100: correction searches beyond 5 units and blink uses the resolved point', () => {
  const { w, h } = scene();
  w._buildings = [{ alive: true, x: 5, y: 0, radius: 6 }];
  const point = w._flashEnd(h, 5, 0);
  assert.ok(point && Math.hypot(point.x-5, point.y) >= 6+h.radius-1e-8);
  assert.ok(Math.hypot(point.x-5, point.y) < 7.1);
  assert.ok(w._flash(h, 5, 0).ok);
  near(h.x, point.x); near(h.y, point.y);
  assert.equal(h.flashCooldown, 110);
  const edge = scene();
  Object.assign(edge.h, { x: -MAP.bound+edge.h.radius, y: 0 });
  assert.ok(edge.w._flash(edge.h, edge.h.x-5, 0).ok);
  near(edge.h.x, -MAP.bound+edge.h.radius);
  assert.equal(edge.h.flashCooldown, 110);
});

test('GAP-232: separation corrects pure normal pushes outward and can exceed .12', () => {
  const { w, h } = scene();
  Object.assign(h, { x: MAP.bound-.3, y: 0, radius: .6 });
  w._buildings = [];
  const neighbor = { id: h.id+1000, alive: true, type: 'hero', x: h.x-.25, y: 0, radius: .6 };
  w.entities = [h, neighbor];
  w._separateBodies();
  near(h.x, MAP.bound-.604);
  near(h.y, 0);
  assert.ok(MAP.bound-.3-h.x > .12);
  h.x = 0; h.y = 0;
  const blocker = { alive: true, x: 1, y: 0, radius: .3 };
  w._buildings = [blocker];
  assert.ok(w._separationStep(h, .12, .08));
  near(h.x, 0); near(h.y, .08);
});

test('GAP-234: passing walls finds a landing near the requested point, not an earlier ray sample', () => {
  const { w, h } = scene();
  w._buildings = [{ alive: true, x: 5, y: 0, radius: 2 }];
  const expected = w._nearestFreeLanding(h, { x: 5, y: 0 });
  const end = w._dashEnd(h, 5, 0, 5, true);
  assert.deepEqual(end, expected);
  assert.ok(Math.hypot(end.x-5, end.y) >= 2+h.radius-1e-8);
  assert.ok(Math.hypot(end.x-5, end.y) < 3);
  const clear = w._dashEnd(h, 0, 4, 4, true);
  assert.deepEqual(clear, { x: 0, y: 4 });
});

test('GAP-234: leap final correction updates the shared pending job', () => {
  const { w, h } = scene();
  assert.ok(w._cast(h, 2, 4, 0).ok);
  const leap = h._leap;
  assert.ok(w._pending.includes(leap));
  w._buildings = [{ alive: true, x: leap.x, y: leap.y, radius: 1 }];
  const desired = { x: leap.x, y: leap.y };
  advance(w, 13);
  assert.equal(h._leap, null);
  near(h.x, leap.x); near(h.y, leap.y);
  assert.ok(Math.hypot(h.x-desired.x, h.y-desired.y) >= 1+h.radius-1e-8);
});

test('GAP-397: controlled orders are accepted but movement and attacks wait', () => {
  const { w, h } = scene();
  const foe = w.entities.find(e => e.type === 'hero' && e.team === 'red');
  Object.assign(foe, { x: 2, y: 0, _revealedUntil: 10 });
  foe.visibleTo.blue = true;
  w._buildGrid();
  h.stunTimer = 1;
  assert.ok(w.command({ type: 'move', x: 0, y: 4 }).ok);
  assert.deepEqual(h.moveTarget, { x: 0, y: 4 });
  w.input.x = 1;
  w._tickHero(h, .05);
  near(h.x, 0); near(h.y, 0);
  assert.deepEqual(h.moveTarget, { x: 0, y: 4 });
  w.input.x = 0;
  assert.ok(w.command({ type: 'attack', targetId: foe.id }).ok);
  const hp = foe.hp;
  w._tickHero(h, .05); near(foe.hp, hp);
  assert.equal(h.targetId, foe.id);
  for (const type of ['cast', 'recall', 'heal', 'flash']) {
    assert.equal(w.command({ type, slot: 0, x: 4, y: 0 }).ok, false);
  }
  assert.ok(w.command({ type: 'stop' }).ok);
  assert.equal(h.moveTarget, null); assert.equal(h.targetId, null);
  assert.equal(h._attackOrder, false);
  assert.ok(w.command({ type: 'move', x: 0, y: 4 }).ok);
  h.stunTimer = 0;
  w._tickHero(h, .05);
  assert.ok(h.y > 0);
});
