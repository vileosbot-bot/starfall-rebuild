import test from 'node:test';
import assert from 'node:assert/strict';
import { World, MAP } from '../dist/sim.js';

const profile = { reaction: .12, dodge: .9, comboGap: .08 };
function scene() {
  const w = new World({ heroId: 'assassin', noBots: true, noSpawns: true, autoBuy: false });
  const h = w.player;
  const foe = w.entities.find(e => e.team !== h.team && e.heroId === 'mage');
  Object.assign(h, { x: 0, y: 0, skillLevels: [1,1,1] });
  Object.assign(foe, { x: -8, y: 0, skillLevels: [1,1,1] });
  h.visibleTo[foe.team] = true;
  w.time = 1;
  w.random = () => 0;
  w._buildGrid();
  return { w, h, foe };
}

test('line geometry gives a weighted perpendicular dodge only for unlocked shots', () => {
  const { w, h, foe } = scene();
  assert.ok(w._cast(foe, 0, 0, 0).ok);
  const hit = w._pending.find(j => j.kind === 'skill_hit' && j.targetId === h.id);
  assert.ok(hit?.line);
  assert.equal(w._projectileDodge(h, hit, 10, .1, profile), null);
  assert.equal(w._dodgeArea(h, profile), false);
  // Isolate the geometry. Current casts never enqueue the unlocked case.
  const { targetId, ...shot } = hit;
  h.y = .2;
  assert.equal(w._projectileDodge(h, shot, 10, .05, profile), null);
  assert.equal(w._projectileDodge(h, shot, 10, .81, profile), null);
  assert.equal(w._projectileDodge(h, shot, 10, .79, profile), null);
  const dir = w._projectileDodge(h, shot, 10, .1, profile);
  assert.ok(Math.abs(dir.x) < 1e-8 && Math.abs(dir.y - 2.4) < 1e-8);
  w.random = () => assert.fail('must reuse willingness');
  h.y = -.2;
  assert.equal(w._projectileDodge(h, shot, 10, .1, profile).y, -dir.y);
});

for (const dodge of [.899, .9]) {
  test(`urgent zone escape at dodge ${dodge}`, () => {
    const { w, h, foe } = scene();
    w._addZone(foe, { x: -.5, y: .5 }, 2.5, 2, .5, 10, 'magic', {}, 'mage', false, .4);
    w.time += .25;
    const z = w._zones[0];
    assert.equal(z.kind, 'circle');
    assert.equal(z.at, z.next);
    assert.ok(w._dodgeArea(h, { ...profile, dodge }));
    assert.equal(!!h._dodgeDir, dodge < .9);
    assert.equal(h.cooldowns[0] > 0, dodge >= .9);
    if (dodge >= .9) {
      assert.equal(h._nextCastAt, w.time+profile.comboGap);
      // GAP-097 moves the assassin over time. Check the last full frame before the first tick.
      const firstTick = z.next;
      while (w.time + .05 < firstTick - 1e-8) w.step(.05);
      assert.ok(Math.hypot(h.x-z.x, h.y-z.y) > z.radius+h.radius+.35);
    }
    w.time = z.next;
    w._advanceZones();
    assert.equal(z.at, w.time+.5);
  });
}

test('no emergency cast when too late or the landing stays inside danger', () => {
  const { w, h } = scene();
  const zone = { kind: 'circle', x: -.5, y: .5, radius: 2.5, team: 'red', started: 0, at: 1.09 };
  w._pending.push(zone);
  assert.equal(w._dodgeArea(h, profile), false);
  zone.at = 1.15;
  zone.radius = 20;
  assert.equal(w._dodgeArea(h, profile), false);
  assert.equal(h.cooldowns[0], 0);
});

test('walking dodge steers across frames with fountain bias and no path goal', () => {
  const { w, h } = scene();
  w._pending.push({ kind: 'circle', x: -1, y: 0, radius: 2, team: 'red', started: 0, at: 3 });
  w._setGoal = () => assert.fail('unexpected path goal');
  assert.ok(w._dodgeArea(h, profile));
  assert.equal(h.moveTarget, null);
  const base = MAP.fountains[h.team], home = Math.hypot(base.x, base.y);
  const expected = Math.atan2(.3*base.y/home, 1+.3*base.x/home);
  for (let i = 1; i <= 2; i++) {
    w._move(h, .04);
    assert.ok(Math.abs(Math.atan2(h.y,h.x)-expected) < 1e-8);
    assert.ok(Math.abs(Math.hypot(h.x,h.y)-i*.04*w._moveSpeed(h)) < 1e-8);
  }
  w._stop(h);
  const x = h.x;
  w._move(h, .04);
  assert.equal(h.x, x);
});
