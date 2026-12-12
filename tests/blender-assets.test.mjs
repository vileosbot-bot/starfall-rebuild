import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Geo, VERTEX_STRIDE } from '../dist/glkit.js';
import '../dist/blender-assets.js';
import { Renderer3D } from '../dist/render3d.js';
import { MAP } from '../dist/sim.js';
import { core, tower } from '../dist/models3d.js';

const { pieces, validate, stats, load, toBuffer } = globalThis.BlenderAssets;

const ASSETS = [
  // name, vertices, triangles, category, budget, instances, replacedTriangles
  ['laneSteps', 498, 222, 'map_static', 2000, 3, 270],
  ['riverBank', 377, 165, 'map_static', 2000, 6, 456],
  ['grassWall', 44, 16, 'grass_instance', 500, 854, 411 * 15 + 443 * 18],
  ['jungleRock', 172, 74, 'map_static', 2000, 64, 64 * 76],
  ['jungleTree', 366, 152, 'map_static', 2000, 120, 120 * 190],
  ['crystalPedestal', 1446, 800, 'building', 5000, 2, 2 * 552],
  ['towerBase', 776, 394, 'building', 5000, 18, 18 * 408],
];

const SCENERY_REPLACEMENTS = ASSETS.filter(([name]) =>
  ['grassWall', 'jungleRock', 'jungleTree'].includes(name),
);

const sample = {
  positions: [0, 0, 0, 1, 0, 0, 0, 0, 1],
  normals: [0, 1, 0, 0, 1, 0, 0, 1, 0],
  colors: [1, 0, 0, 0, 1, 0, 0, 0, 0.7],
  indices: [2, 1, 0],
};

test('rejects malformed attributes and invalid references before conversion', () => {
  for (const change of [
    { positions: null }, { positions: [1, 2] }, { normals: [] }, { colors: [] },
    { positions: Array(9).fill(1e80) }, { normals: Array(9).fill(0) },
    { normals: Array(9).fill(NaN) }, { colors: Array(9).fill(-0.1) },
    { colors: Array(9).fill(1.01) }, { colors: Array(9) },
    ...[[], [1, 2], [0, 1, 3], [0, 1, -1], [0, 0.5, 2], [0, '1', 2]].map(indices => ({ indices })),
  ]) {
    for (const fn of [validate, stats, toBuffer]) assert.throws(() => fn({ ...sample, ...change }));
  }
  assert.throws(() => validate(null));
  assert.throws(() => load('constructor'));
});

test('expands indices exactly like Geo.tri including emission and material defaults', () => {
  const geo = new Geo();
  const corners = field => sample.indices.map(i => field.slice(i * 3, i * 3 + 3));
  geo.tri(...corners(sample.positions), ...corners(sample.normals), ...corners(sample.colors));
  assert.deepEqual(toBuffer(sample), geo.data());
});

test('generated meshes have consistent winding, per-category budgets and independent buffers', () => {
  assert.deepEqual(Object.keys(pieces), ASSETS.map(([name]) => name));
  for (const [name, vertices, triangles, , budget] of ASSETS) {
    const piece = pieces[name];
    assert.deepEqual(stats(piece), { vertices, triangles, drawVertices: 3 * triangles });
    assert.ok(triangles <= budget, `${name} ${triangles} <= ${budget}`);
    const data = load(name);
    assert.ok(data instanceof Float32Array);
    assert.equal(data.length, triangles * 3 * VERTEX_STRIDE);
    for (let i = 0; i < data.length; i += 3 * VERTEX_STRIDE) {
      const edge = k => [0, 1, 2].map(j => data[i + k * VERTEX_STRIDE + j] - data[i + j]);
      const [a, b, c] = edge(1), [d, e, f] = edge(2);
      const cross = [b * f - c * e, c * d - a * f, a * e - b * d];
      assert.ok(cross.reduce((sum, x, j) => sum + x * data[i + 3 + j], 0) > 0, `${name} winding at ${i}`);
    }
    data[0] = NaN;
    assert.ok(Number.isFinite(load(name)[0]));
  }
});

test('preview manifests agree with shipped meshes, budgets, previews and replacement accounting', () => {
  const encoded = readFileSync(new URL('../dist/blender-assets.js', import.meta.url), 'utf8');
  const packed = JSON.parse(encoded.match(/const pieces = (.*);/)[1]);

  const additive = 3 * stats(pieces.laneSteps).triangles + 6 * stats(pieces.riverBank).triangles;
  const repAdded = SCENERY_REPLACEMENTS.reduce((n, [name, , , , , inst]) => n + stats(pieces[name]).triangles * inst, 0);
  const repRemoved = SCENERY_REPLACEMENTS.reduce((n, [, , , , , , old]) => n + old, 0);
  const sceneryTotal = 89049 + additive + repAdded - repRemoved;
  const bldgAdded = 2 * stats(pieces.crystalPedestal).triangles + 18 * stats(pieces.towerBase).triangles;
  const bldgRemoved = 2 * (core('blue').base.count / 3) + 18 * (tower('blue', 1).base.count / 3);
  const bldgNet = bldgAdded - bldgRemoved;

  assert.ok(sceneryTotal < 90000, `scenery total ${sceneryTotal} leaves headroom below 90000`);
  assert.ok(sceneryTotal + bldgNet < 90000, `scenery + building net delta ${sceneryTotal + bldgNet} stays below 90000`);
  assert.ok(repAdded <= repRemoved, `scenery replacements are net non-increasing (${repAdded} <= ${repRemoved})`);

  for (const [name, , , category, budget, instances, old] of ASSETS) {
    const dir = new URL('../assets/preview/' + name + '/', import.meta.url);
    const m = JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8'));
    const piece = pieces[name], { triangles } = stats(piece);
    assert.equal(m.name, name);
    assert.equal(m.round, 'r110');
    assert.equal(m.script, 'scripts/blender/gen_map_r110.py');
    assert.equal(m.category, category);
    assert.equal(m.budgetTriangles, budget);
    assert.equal(m.objects, 1);
    assert.equal(m.materials, 1);
    assert.equal(m.vertexColors, true);
    assert.equal(m.nanCount, 0);
    assert.equal(m.missingExternalFiles, 0);
    assert.equal(m.triangles, triangles);
    assert.equal(m.instances, instances);
    assert.equal(m.instanceTriangles, triangles * instances);
    assert.equal(m.replacedTriangles, old);
    assert.equal(m.netInstanceDelta, triangles * instances - old);
    assert.equal(m.exportBytes, Buffer.byteLength(packed[name]));
    assert.ok(m.exportBytes <= 200000);
    assert.ok(Buffer.byteLength(JSON.stringify(piece)) <= 200000);

    const axes = [0, 1, 2].map(axis => piece.positions.filter((_, i) => i % 3 === axis));
    assert.deepEqual(m.boundsXYZ, {
      min: axes.map(a => Number(Math.min(...a).toFixed(4))),
      max: axes.map(a => Number(Math.max(...a).toFixed(4))),
    });
    assert.deepEqual(m.dimensionsXYZ, axes.map(a => Number((Math.max(...a) - Math.min(...a)).toFixed(4))));

    assert.deepEqual(m.scenery, {
      fallbackBaseline: 89049,
      additiveStepsAndBank: additive,
      replacedAdded: repAdded,
      replacedRemoved: repRemoved,
      netVsFallback: sceneryTotal - 89049,
      total: sceneryTotal,
      budget: 90000,
      headroom: 90000 - sceneryTotal,
      totalWithBuildingNetDelta: sceneryTotal + bldgNet,
      headroomWithBuildingNetDelta: 90000 - (sceneryTotal + bldgNet),
    });
    assert.deepEqual(m.buildings, {
      added: bldgAdded,
      removed: bldgRemoved,
      net: bldgNet,
      pendingRender3dWire: true,
    });

    for (const view of ['hero', 'front', 'side', 'top']) {
      const png = readFileSync(new URL(view + '.png', dir));
      assert.equal(png.readUInt32BE(0), 0x89504e47);
      assert.equal(png.readUInt32BE(16), 960);
      assert.equal(png.readUInt32BE(20), 540);
    }
  }
  assert.ok(statSync(new URL('../dist/blender-assets.js', import.meta.url)).size <= 120 * 1024);
});

test('base building replacements align with core() and tower() sockets and footprints', () => {
  const cSpec = core('blue'), tSpec = tower('blue', 1);
  const cY = pieces.crystalPedestal.positions.filter((_, i) => i % 3 === 1);
  const cX = pieces.crystalPedestal.positions.filter((_, i) => i % 3 === 0);
  assert.ok(Math.max(...cX) >= 3.4 && Math.max(...cX) <= 3.7, 'crystalPedestal matches R~3.55 core footprint');
  assert.ok(Math.max(...cY) >= cSpec.gemY && Math.max(...cY) <= 2.1, 'crystalPedestal pylons clear central gemY');

  const tY = pieces.towerBase.positions.filter((_, i) => i % 3 === 1);
  const tX = pieces.towerBase.positions.filter((_, i) => i % 3 === 0);
  assert.ok(Math.max(...tX) >= 1.55 && Math.max(...tX) <= 1.85, 'towerBase matches R~1.75 tower footprint');
  assert.ok(Math.max(...tY) < tSpec.gemY && Math.max(...tY) >= 4.6, 'towerBase parapet sits cleanly below gemY=5.05');
  assert.equal(MAP.towers.length, 18);
  assert.equal(Object.keys(MAP.cores).length, 2);
});

// Hash the public arrays so a packing change cannot silently alter a mesh.
test('fixed seeds reproduce the reference geometry, normals, colors and indices', () => {
  const hashes = Object.fromEntries(Object.entries(pieces).map(([name, piece]) =>
    [name, createHash('sha256').update(JSON.stringify(piece)).digest('hex')]));
  assert.deepEqual(hashes, {
    laneSteps: 'c9065d78ed0af7cfa205bbf70d9adad86c641ff479315437c5d41462c202b2b4',
    riverBank: 'ff792ef3a7278146c517db752f2af1253546a175238b98e264ce6a9422e14c99',
    grassWall: '03cb37235ed4dc0f04fe49e6ea174fd37580a12e3472887dd0cda9059f859bbd',
    jungleRock: '446d57ddddc384ce6ba3ef7efbe6c5f63d627bb4473b964e77c20e9cc989567c',
    jungleTree: '2b705ce4d0e2b3d1713786087dd3600e88e09de955bf1f89917ad778fafd6dba',
    crystalPedestal: '64bae38abec88c467024e5338fd5b8f06793434148f2abe80702decfdd0fbcc0',
    towerBase: '33ebd159c2fa0812971582cbc1b590c484875eeea85600eeec9e7ba84dde653a',
  });
});

test('scenery bakes the live wired replacements without moving trees or loose grass', () => {
  const source = Renderer3D.prototype._buildScenery.toString();
  for (const [name] of SCENERY_REPLACEMENTS) assert.ok(source.includes(`load('${name}')`));
  function build() {
    const uploads = [];
    const gl = {
      createVertexArray() {}, createBuffer() {}, bindVertexArray() {}, bindBuffer() {},
      enableVertexAttribArray() {}, vertexAttribPointer() {},
      bufferData(_, data) { uploads.push(data); },
    };
    const renderer = { gl, bound: Number(MAP.bound) };
    const trees = Renderer3D.prototype._buildScenery.call(renderer);
    const grass = uploads.slice(renderer.chunks.length, -1);
    return { trees, grass, triangles: renderer.triangles };
  }
  const baked = build(), assets = globalThis.BlenderAssets;
  let fallback;
  try {
    delete globalThis.BlenderAssets;
    fallback = build();
  } finally { globalThis.BlenderAssets = assets; }
  assert.equal(fallback.triangles, 89049);
  assert.equal(baked.triangles, 85542);
  assert.ok(baked.triangles <= 90000 - 4000, `keeps >=4000 triangle headroom (${baked.triangles})`);
  assert.deepEqual(baked.trees, fallback.trees);
  const count = buffers => buffers.reduce((n, data) => n + data.length / VERTEX_STRIDE / 3, 0);
  assert.equal(count(fallback.grass) - count(baked.grass), 475);
  let moving = 0;
  for (const data of baked.grass) {
    for (let i = 0; i < data.length; i += VERTEX_STRIDE) {
      assert.ok(Math.abs(data[i + 9] - (2 + Math.max(0, Math.min(1.2, data[i + 1])))) < 1e-5);
      if (data[i + 9] > 2) moving++;
    }
  }
  assert.ok(moving > 0);
  console.log('Renderer3D.this.triangles', baked.triangles);
});
