import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Geo, VERTEX_STRIDE } from '../dist/glkit.js';
import '../dist/blender-assets.js';

const { pieces, validate, stats, load, toBuffer } = globalThis.BlenderAssets;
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
  for (const [name, vertices, triangles] of [['laneSteps',156,90], ['riverBank',172,76]]) {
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
  for (const [name, instances] of [['laneSteps', 3], ['riverBank', 6]]) {
    const dir = new URL('../assets/preview/' + name + '/', import.meta.url);
    const m = JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8'));
    manifests.push(m);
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
    added += m.instanceTriangles;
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
  assert.ok(statSync(new URL('../dist/blender-assets.js', import.meta.url)).size <= 25 * 1024);
});
