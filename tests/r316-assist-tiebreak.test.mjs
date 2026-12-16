import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../dist/sim.js';

function assistScene(firstX) {
  const w = new World({ heroId: 'fighter', noBots: true, noSpawns: true, autoBuy: false });
  const h = w.player;
  const [second, first] = w.entities.filter(e => e.type === 'hero' && e.team === h.team && e !== h);
  const foe = w.entities.find(e => e.type === 'hero' && e.team !== h.team);
  w.time = 20;
  Object.assign(h, { x: 0, y: 0, _task: 'lane', _assistAt: 0 });
  Object.assign(first, { x: firstX, y: 0, _lastSupportCombat: 19 });
  Object.assign(second, { x: -8, y: 0, _lastSupportCombat: 19 });
  Object.assign(foe, { x: 0, y: 1 });
  // Reverse creation order so sorting by id cannot stand in for roster order.
  w.entities = [h, first, second, foe];
  w._buildings = [];
  w._buildGrid();
  const grid = w._near(h.x, h.y, 16).filter(e => e === first || e === second);
  assert.deepEqual(grid.map(e => e.id), [second.id, first.id]);
  const sense = { visibleFoes: [foe], advantageAt: () => 2 };
  assert.equal(w._supportFight(h, sense, { phase: 'lane' }, {}), true);
  return { h, first, second };
}

test('GAP-571: equal-distance assist follows ally order, not grid cell order', () => {
  const { h, first, second } = assistScene(8);
  assert.equal(Math.abs(first.x - h.x), Math.abs(second.x - h.x));
  assert.equal(h._assistId, first.id);
});

test('GAP-571: a strictly nearer ally still wins even with a tiny distance difference', () => {
  const { h, first, second } = assistScene(8 + 1e-12);
  assert.ok(Math.abs(second.x - h.x) < Math.abs(first.x - h.x));
  assert.equal(h._assistId, second.id);
});
