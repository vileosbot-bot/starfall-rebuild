import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, World } from '../dist/sim.js';
import { bushOpacity } from '../dist/render3d.js';

function scene() {
  const w = new World({ seed: 307, noBots: true, noSpawns: true, autoBuy: false });
  const h = w.entities.find(e => e.heroId === 'assassin' && !e.isPlayer);
  const camp = w._camps.find(c => c.variant === 'abyss_drake');
  w._spawnCamp(camp);
  const m = w.getEntity(camp.members[0]);
  Object.assign(h, { x: m.x-3, y: m.y });
  return { w, h, m };
}

test('r307: bush zero fades the live hero, preserving reveal rules and restoring opacity on exit', () => {
  const { w, h, m } = scene();
  const observer = w.entities.find(e => e.type === 'hero' && e.team !== h.team);
  const bush = MAP.bushes[0];
  for (const k of ['x', 'y']) h[k] = bush.reduce((n, p) => n+p[k], 0)/bush.length;
  Object.assign(observer, { x: h.x+7, y: h.y });
  w._updateVisibility();
  assert.equal(h.inBush, 0);
  assert.equal(h.visibleTo[observer.team], false);
  assert.equal(bushOpacity(h), .45);
  assert.equal(bushOpacity({ ...m, inBush: 0 }), 1);
  assert.equal(bushOpacity({ ...h, alive: false }), 1);
  h._revealedUntil = w.time+1;
  w._updateVisibility();
  assert.equal(h.visibleTo[observer.team], true);
  assert.equal(bushOpacity(h), .45);
  h._revealedUntil = 0;
  observer.x = h.x + 1;
  w._updateVisibility();
  assert.equal(h.visibleTo[observer.team], true);
  assert.equal(bushOpacity(h), .45);
  h.x += 7;
  w._updateVisibility();
  assert.equal(h.inBush, -1);
  assert.equal(bushOpacity(h), 1);
});

for (const hz of [60, 90]) test('r307: post-separation stall against the idle river drake recovers at '+hz+' Hz', () => {
  const { w, h, m } = scene();
  const goal = { x: m.x+6, y: m.y };
  w._travel(h, goal.x, goal.y);
  assert.deepEqual(h._path, [goal]);
  for (let i = 0; i < hz*4; i++) {
    if (i % (hz/5) === 0) w._travel(h, goal.x, goal.y);
    w.step(1/hz);
    if (i === hz-1) {
      assert.equal(h.y, m.y);
      assert.ok(h.x < m.x-2);
      assert.equal(h._stuckTime, 0);
      assert.equal(m.targetId, null);
    }
    if (i === hz*2-1) assert.ok(Math.abs(h.y-m.y) > 1);
  }
  assert.ok(Math.hypot(h.x-goal.x, h.y-goal.y) < 1e-6);
  assert.equal(h.moveTarget, null);
});

test('r307: attacking in range does not start recovery', () => {
  const { w, h, m } = scene();
  const x = h.x, y = h.y, hp = m.hp;
  Object.assign(h, { targetId: m.id, _attackOrder: true });
  for (let i = 0; i < 150; i++) {
    w.step(1/60);
    assert.ok(!h._walkWatch);
    assert.equal(h.moveTarget, null);
  }
  assert.ok(m.hp < hp);
  assert.deepEqual([h.x,h.y], [x,y]);
});

test('r307: stun interrupts the watch and human orders never arm it', () => {
  const { w, h, m } = scene();
  w._setGoal(h, m.x+6, m.y);
  w._setGoal(w.player, 0, 0);
  for (let i = 0; i < 48; i++) w.step(1/60);
  assert.ok(h._walkWatch.elapsed > .4);
  assert.ok(!w.player._walkWatch);
  h.stunTimer = 2;
  for (let i = 0; i < 90; i++) w.step(1/60);
  assert.ok(!h._walkWatch);
  h.stunTimer = 0;
  for (let i = 0; i < 42; i++) w.step(1/60);
  assert.ok(h._walkWatch.elapsed > .6);
  assert.equal(h.y, m.y);
});

test('r307: an unobstructed bot keeps its original route and speed', () => {
  const { w, h, m } = scene();
  m.alive = false;
  const x = h.x;
  w._travel(h, m.x+6, m.y);
  const path = h._path;
  const speed = w._moveSpeed(h);
  for (let i = 0; i < 72; i++) {
    w.step(1/60);
    assert.equal(h._path, path);
    assert.equal(h.y, m.y);
  }
  assert.ok(Math.abs(h.x-x-speed*1.2) < 1e-6);
});
