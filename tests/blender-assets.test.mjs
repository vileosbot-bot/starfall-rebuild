import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Geo, VERTEX_STRIDE } from '../dist/glkit.js';
import '../dist/blender-assets.js';

const { pieces, validate, stats, load, toBuffer } = globalThis.BlenderAssets;
const replacements = [
  // name, split vertices, triangles, instances, original triangles
  ['grassWall', 40, 16, 854, 411*15 + 443*18],
  ['jungleRock', 133, 59, 64, 64*76],
  ['jungleTree', 328, 136, 120, 120*190],
];
const sample = {
  positions: [0,0,0, 1,0,0, 0,0,1],
  normals: [0,1,0, 0,1,0, 0,1,0],
  colors: [1,0,0, 0,1,0, 0,0,.7],
  indices: [2,1,0],
};

test('rejects malformed attributes and invalid references before conversion', () => {
  for (const change of [
    { positions: null }, { positions: [1,2] }, { normals: [] }, { colors: [] },
    { positions: Array(9).fill(1e80) }, { normals: Array(9).fill(0) },
    { normals: Array(9).fill(NaN) }, { colors: Array(9).fill(-.1) },
    { colors: Array(9).fill(1.01) }, { colors: Array(9) },
    ...[[], [1,2], [0,1,3], [0,1,-1], [0,.5,2], [0,'1',2]].map(indices => ({ indices })),
  ]) {
    for (const fn of [validate, stats, toBuffer]) assert.throws(() => fn({ ...sample, ...change }));
  }
  assert.throws(() => validate(null));
  assert.throws(() => load('constructor'));
});

test('expands indices exactly like Geo.tri including emission and material defaults', () => {
  const geo = new Geo();
  const corners = field => sample.indices.map(i => field.slice(i*3, i*3+3));
  geo.tri(...corners(sample.positions), ...corners(sample.normals), ...corners(sample.colors));
  assert.deepEqual(toBuffer(sample), geo.data());
});

test('generated meshes have consistent winding, counts and independent buffers', () => {
  for (const [name, vertices, triangles] of [['laneSteps',156,90], ['riverBank',172,76], ...replacements]) {
    const piece = pieces[name];
    assert.deepEqual(stats(piece), { vertices, triangles, drawVertices: 3*triangles });
    const data = load(name);
    assert.ok(data instanceof Float32Array);
    assert.equal(data.length, triangles*3*VERTEX_STRIDE);
    for (let i = 0; i < data.length; i += 3*VERTEX_STRIDE) {
      const edge = k => [0,1,2].map(j => data[i+k*VERTEX_STRIDE+j]-data[i+j]);
      const [a,b,c] = edge(1), [d,e,f] = edge(2);
      const cross = [b*f-c*e, c*d-a*f, a*e-b*d];
      assert.ok(cross.reduce((sum,x,j) => sum+x*data[i+3+j],0) > 0);
    }
    data[0] = NaN;
    assert.ok(Number.isFinite(load(name)[0]));
  }
});

test('three stair modules and six bank sections fit the brief baseline', () => {
  assert.ok(89049 + 3*stats(pieces.laneSteps).triangles + 6*stats(pieces.riverBank).triangles <= 90000);
});

test('preview manifests agree with shipped meshes and measured scenery budget', () => {
  let added = 0;
  const manifests = [];
  const planned = [];
  let placed = 0, removed = 0;
  const encoded = readFileSync(new URL('../dist/blender-assets.js', import.meta.url), 'utf8');
  const packed = JSON.parse(encoded.match(/const pieces = (.*);/)[1]);
  for (const [name, instances, old] of [
    ['laneSteps', 3], ['riverBank', 6],
    ...replacements.map(([name,,,count, original]) => [name, count, original]),
  ]) {
    const dir = new URL('../assets/preview/' + name + '/', import.meta.url);
    const m = JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8'));
    const piece = pieces[name], { triangles } = stats(piece);
    assert.equal(m.name, name);
    assert.equal(m.objects, 1);
    assert.equal(m.materials, 1);
    assert.equal(m.vertexColors, true);
    assert.equal(m.nanCount, 0);
    assert.equal(m.missingExternalFiles, 0);
    assert.equal(m.triangles, triangles);
    assert.equal(m.instances, instances);
    assert.equal(m.instanceTriangles, triangles * instances);
    if (old === undefined) {
      manifests.push(m);
      added += m.instanceTriangles;
    } else {
      planned.push(m);
      placed += m.instanceTriangles;
      removed += old;
      assert.equal(m.replacedTriangles, old);
      assert.ok(triangles <= (name === 'grassWall' ? 500 : 2000));
      assert.equal(m.exportBytes, Buffer.byteLength(packed[name]));
      assert.ok(m.exportBytes <= 200000);
      assert.ok(Buffer.byteLength(JSON.stringify(piece)) <= 200000);
      const axes = [0,1,2].map(axis => piece.positions.filter((_, i) => i % 3 === axis));
      assert.deepEqual(m.boundsXYZ, {
        min: axes.map(a => Math.min(...a)), max: axes.map(a => Math.max(...a)),
      });
    }
    assert.deepEqual(m.dimensionsXYZ, [0, 1, 2].map(axis => {
      const values = piece.positions.filter((_, i) => i % 3 === axis);
      return Number((Math.max(...values) - Math.min(...values)).toFixed(4));
    }));
    for (const view of ['hero', 'front', 'side', 'top']) {
      const png = readFileSync(new URL(view + '.png', dir));
      assert.equal(png.readUInt32BE(0), 0x89504e47);
      assert.equal(png.readUInt32BE(16), 960);
      assert.equal(png.readUInt32BE(20), 540);
    }
  }
  for (const m of manifests) {
    assert.deepEqual(m.scenery, { baseline: 89049, added, total: 89049 + added, budget: 90000 });
    assert.ok(m.scenery.total <= m.scenery.budget);
  }
  const baseline = 89049 + added, net = placed - removed;
  assert.ok(net <= 0);
  for (const m of planned) {
    assert.deepEqual(m.scenery, { baseline, added: placed, removed, net, total: baseline + net, budget: 90000 });
    assert.ok(m.scenery.total <= m.scenery.budget);
  }
  assert.ok(statSync(new URL('../dist/blender-assets.js', import.meta.url)).size <= 25 * 1024);
});

// Hash the public arrays so a packing change cannot silently alter a mesh.
test('fixed seeds reproduce the reference geometry, normals, colors and indices', () => {
  const hashes = Object.fromEntries(Object.entries(pieces).map(([name, piece]) =>
    [name, createHash('sha256').update(JSON.stringify(piece)).digest('hex')]));
  assert.deepEqual(hashes, {
    laneSteps: '59483aeb512a5caf29eae32f9ef8e42a0f0286dfda9a184d030d838c0c539766',
    riverBank: 'ca0967c781d6cb866cf977f0f554b7b99c8987d0d6b2c391e4cd6f608c6b7cc3',
    grassWall: '2bce272f2878d8f5dd1ed2efc2cde5718ef7ecb3649429ee5fad1251aa348792',
    jungleRock: '12a679a30c399c9731561a02b278802c115b76f19ccbbf9e2e56996e10407553',
    jungleTree: '9c02e1a95c26c572272b6192df587c7172357a3ca00b887b9df993ec4c0f235d',
  });
});

import { Renderer3D } from '../dist/render3d.js';
import { MAP } from '../dist/sim.js';

test('scenery bakes the three replacements without moving trees or loose grass', () => {
  const source = Renderer3D.prototype._buildScenery.toString();
  for (const [name] of replacements) assert.ok(source.includes(`load('${name}')`));
  function build() {
    const uploads = [];
    const gl = {
      createVertexArray(){}, createBuffer(){}, bindVertexArray(){}, bindBuffer(){},
      enableVertexAttribArray(){}, vertexAttribPointer(){},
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
  assert.equal(baked.triangles, 81732);
  assert.deepEqual(baked.trees, fallback.trees);
  const count = buffers => buffers.reduce((n, data) => n + data.length / VERTEX_STRIDE / 3, 0);
  assert.equal(count(fallback.grass) - count(baked.grass), 475);
  let moving = 0;
  for (const data of baked.grass) {
    for (let i = 0; i < data.length; i += VERTEX_STRIDE) {
      assert.ok(Math.abs(data[i+9] - (2 + Math.max(0, Math.min(1.2, data[i+1])))) < 1e-5);
      if (data[i+9] > 2) moving++;
    }
  }
  assert.ok(moving > 0);
  console.log('Renderer3D.this.triangles', baked.triangles);
});
