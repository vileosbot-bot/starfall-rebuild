import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';

import '../dist/blender-assets.js';
import '../dist/blender-assets-towers.js';
import { MAP } from '../dist/sim.js';
import { tower } from '../dist/models3d.js';
import { Renderer3D } from '../dist/render3d.js';
import { selectHighDetailTowerSpecs } from '../dist/defense-tower-render.js';

const assets = globalThis.BlenderAssets;
const pack = globalThis.BlenderAssetPacks?.defenseTower;

test('defense tower pack contains both team variants', () => {
  assert.ok(pack);
  assert.equal(pack.maxConcurrentInstances, 4);
  assert.equal(pack.metadata.blue.triangles, 1536);
  assert.equal(pack.metadata.red.triangles, 1536);
  assert.equal(MAP.towers.filter(e => e.team === 'blue').length, 9);
  assert.equal(MAP.towers.filter(e => e.team === 'red').length, 9);
});

test('team variants share geometry but retain different vertex colors', () => {
  const blue = pack.blue;
  const red = pack.red;
  assert.equal(blue.length, red.length);
  let colorDifference = false;
  for (let i = 0; i < blue.length; i += 14) {
    for (let j = 0; j < 6; j++) assert.equal(blue[i + j], red[i + j]);
    for (let j = 9; j < 14; j++) assert.equal(blue[i + j], red[i + j]);
    for (let j = 6; j < 9; j++) if (blue[i + j] !== red[i + j]) colorDifference = true;
  }
  assert.ok(colorDifference);
});

test('procedural tower base and gem replacement accounting matches the four-sided towers', () => {
  const liveTriangles = MAP.towers.reduce((sum, e) => {
    const model = tower(e.team, e.tier);
    return sum + model.base.count / 3 + model.gem.count / 3;
  }, 0);
  assert.equal(liveTriangles, 10008);
  assert.equal(assets.manifests.towerBase.triangles, 394);
  assert.equal(assets.manifests.towerBase.replacementMode, 'replace_pending_wire');
});

test('four high-detail towers fit the combined scene budget', () => {
  const accounting = pack.accounting;
  assert.equal(accounting.maxConcurrentInstances, 4);
  assert.equal(accounting.instanceTriangles, 6144);
  assert.equal(accounting.replacedTrianglesWorstCase, 1896);
  assert.equal(accounting.netInstanceDelta, 4248);
  const base = assets.checkBudget().scenery.totalWithBuildingNetDelta;
  assert.equal(base, accounting.baseCombinedSceneTriangles);
  assert.equal(base + accounting.netInstanceDelta, 88474);
  assert.equal(90000 - (base + accounting.netInstanceDelta), 1526);
});

test('all 18 high-detail towers exceed the scene budget', () => {
  const triangles = pack.metadata.blue.triangles;
  const allHighDelta = 18 * triangles - (18 * 394 + 2520);
  assert.equal(allHighDelta, 18036);
  assert.ok(pack.accounting.baseCombinedSceneTriangles + allHighDelta > 90000);
});

test('LOD selects at most four nearest map towers deterministically', () => {
  const selected = selectHighDetailTowerSpecs({ x: 0, y: 0 }, 4);
  assert.equal(selected.length, 4);
  assert.equal(new Set(selected.map(e => `${e.team}:${e.lane}:${e.tier}`)).size, 4);
  assert.ok(selected.every(e => MAP.towers.includes(e)));
  const distances = selected.map(e => (e.x ** 2) + (e.y ** 2));
  assert.deepEqual(distances, [...distances].sort((a, b) => a - b));
});

test('sidecar installs the tower renderer wrapper before game construction', () => {
  assert.equal(typeof Renderer3D.prototype._unit, 'function');
  assert.ok(Renderer3D.prototype._unit.toString().includes('selectHighDetailTowerSpecs'));
});

test('base and extension asset files respect their separate size limits', () => {
  const baseBytes = statSync(new URL('../dist/blender-assets.js', import.meta.url)).size;
  const extensionBytes = statSync(new URL('../dist/blender-assets-towers.js', import.meta.url)).size;
  assert.ok(baseBytes <= 120 * 1024);
  assert.ok(extensionBytes <= 512 * 1024);
});
