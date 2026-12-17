import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';

import '../dist/blender-assets.js';
import '../dist/blender-assets-towers.js';
import { MAP } from '../dist/sim.js';
import { tower } from '../dist/models3d.js';
import { Renderer3D } from '../dist/render3d.js';
import { M, VERTEX_STRIDE } from '../dist/glkit.js';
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

test('r367 actual tower submissions align far crown and crystal foot without changing tip, shoulders or triangles', () => {
  const r = Object.create(Renderer3D.prototype), draws = [];
  let buffer;
  Object.assign(r, {
    time: 0, rootMatrix: M.ident(), towerModels: new Map(),
    gl: {
      createVertexArray: () => ({}), createBuffer: () => ({}), bindVertexArray() {},
      bindBuffer(_, b) { buffer = b; }, bufferData(_, data) { buffer.data = data; },
      enableVertexAttribArray() {}, vertexAttribPointer() {},
    },
    _draw(mesh, mat) { draws.push({ data: mesh.buf.data, mat: [...mat], triangles: mesh.count / 3 }); },
  });
  function draw(e, camera, clock) {
    r.camera = camera; draws.length = 0;
    const count = r._unit(e, null, null, clock, null);
    assert.equal(count, 2);
    return draws.slice();
  }
  const heights = ({ data, mat }) => {
    const y = [];
    for (let i = 0; i < data.length; i += VERTEX_STRIDE) {
      y.push(mat[1] * data[i] + mat[5] * data[i+1] + mat[9] * data[i+2] + mat[13]);
    }
    return [Math.min(...y), Math.max(...y)];
  };
  const approx = (actual, expected, what) => assert.ok(Math.abs(actual - expected) < 1e-5, `${what}: ${actual} vs ${expected}`);
  const oldBase = assets.load('towerBase');
  for (const [i, spec] of MAP.towers.entries()) {
    const e = { ...spec, type: 'tower', id: i + 1, alive: true };
    const camera = MAP.towers.find(p => !selectHighDetailTowerSpecs(p).includes(spec));
    assert.ok(camera);
    const clock = 12, near = draw(e, spec, clock), far = draw(e, camera, clock);
    assert.deepEqual(near.map(p => p.triangles), [1488, 48]);
    const source = tower(e.team, e.tier);
    assert.deepEqual(far.map(p => p.triangles), [394, source.gem.count / 3]);
    approx(heights(far[0])[1], heights(near[0])[1], 'crown socket');
    approx(heights(far[1])[0], heights(near[1])[0], 'animated crystal foot');
    const oldTop = heights({ data: source.gem.data(), mat:
      M.translate(e.x, source.gemY + Math.sin(clock * 1.6 + e.id) * .12, e.y) })[1];
    approx(heights(far[1])[1], oldTop, 'original far crystal tip');
    for (let at = 0; at < oldBase.length; at += VERTEX_STRIDE) {
      assert.equal(far[0].data[at], oldBase[at], 'width X');
      assert.equal(far[0].data[at+2], oldBase[at+2], 'width Z');
      if (oldBase[at+1] < 3.24) assert.equal(far[0].data[at+1], oldBase[at+1], 'unchanged shaft and base');
    }
  }
});
