import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function scene(type) {
  const w = new World({ noBots: true, noSpawns: true });
  const building = w.entities.find(e => e.type === type && e.team === 'blue' &&
    (type === 'core' || e.lane === 'bot' && e.tier === 1));
  const start = { x: building.x - 4, y: building.y };
  Object.assign(w.player, start);
  return { w, building, start };
}
const gap = (unit, b) => Math.hypot(unit.x - b.x, unit.y - b.y) - unit.radius - b.radius;

for (const type of ['tower', 'core']) {
  test(type + ' blocks joystick movement until destroyed', () => {
    const { w, building } = scene(type);
    for (let i = 0; i < 60; i++) w._directMove(w.player, 1, 0, .05);
    assert.ok(gap(w.player, building) >= 0 && gap(w.player, building) < .4);
    w._kill(building, w.entities.find(e => e.type === 'hero' && e.team === 'red'));
    for (let i = 0; i < 20; i++) w._directMove(w.player, 1, 0, .05);
    assert.ok(w.player.x > building.x);
  });
  for (const unitType of ['hero', 'minion']) test(unitType + ' paths around a live ' + type, () => {
    const { w, start, building } = scene(type);
    let unit = w.player;
    if (unitType === 'minion') {
      w._spawnMinion({ ...start, lane: 'mid', team: 'blue', variant: 'melee' });
      unit = w.entities.at(-1);
    }
    const finish = { x: building.x + 4, y: building.y };
    w._setGoal(unit, finish.x, finish.y, true);
    let offset = 0;
    for (let i = 0; i < 150; i++) {
      w._move(unit, .05);
      assert.ok(gap(unit, building) >= -1e-8);
      offset = Math.max(offset, Math.abs(unit.y - building.y));
    }
    assert.ok(offset >= building.radius);
    assert.ok(Math.hypot(unit.x - finish.x, unit.y - finish.y) < .1);
    building.alive = false; Object.assign(unit, start);
    w._setGoal(unit, finish.x, finish.y, true);
    assert.deepEqual(unit._path, [finish]);
  });
}
test('flash may cross the tower with a clear endpoint and resolves an occupied endpoint', () => {
  const { w, building: b } = scene('tower');
  Object.assign(w.player, { x: b.x - 2.5, y: b.y });
  assert.ok(w.command({ type: 'flash', x: b.x + 4, y: b.y }).ok);
  assert.ok(w.player.x > b.x && gap(w.player, b) >= 0);
  Object.assign(w.player, { x: b.x - 5, y: b.y, flashCooldown: 0 });
  assert.ok(w.command({ type: 'flash', x: b.x, y: b.y }).ok);
  assert.ok(gap(w.player, b) >= 0);
});

test('建筑净空对大体型封顶 .8，保留小体型实际半径', () => {
  const { w, building: b } = scene('tower'), h = w.player;
  h.radius = 2.4;
  assert.equal(w._buildingGrid(h.radius), w._buildingGrid(.8));
  h.x = b.x - b.radius - .91;
  assert.ok(w._offset(h, .1, 0));
  assert.equal(w._offset(h, .02, 0), false);
  assert.equal(h.radius, 2.4);
  h.radius = .5;
  assert.ok(w._offset(h, .2, 0));
});
