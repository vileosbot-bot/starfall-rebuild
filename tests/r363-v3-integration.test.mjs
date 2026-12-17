import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { MAP } from '../dist/sim.js';
import '../dist/blender-assets.js';
import { Renderer3D } from '../dist/render3d.js';

const catalog = globalThis.BlenderAssets;
const assetSource = readFileSync(new URL('../dist/blender-assets.js', import.meta.url), 'utf8');

test('all eight original encoded payloads remain byte-identical', () => {
  const packed = JSON.parse(assetSource.match(/^  const packed = (.*);$/m)[1]);
  Object.assign(packed, JSON.parse(assetSource.match(/^  Object.assign\(packed, (.*)\);$/m)[1]));
  const expected = {
    laneSteps: 'de6d4d59eff6140f0986d0ba892886cb3292a2bd2a76b0af99c0190c73b88a55',
    riverBank: '022d093d3762ee969a474c1259107459f8f2223d6bf56c18d23858207c37a95d',
    grassWall: '41994ea885771fe2f2de926bc8db1589441df8fe8859af190d4566137304384f',
    jungleRock: 'ff2afca8a6f2ab94f00b2d05e8489104c28a56b84e4cb500023ccab527dd3261',
    jungleTree: '0b33dccda42c2fd1e30fbd5866dee09e1d4729d77055ca815a9f8db065009cf2',
    crystalPedestal: 'ef3eb70d72dbf09e1697b9a1556c26cf7717f5894d1c67c7f2c580b11788048d',
    towerBase: '45801ef3f8af1deb0db0c50b73a529986bdf62b061506d01fe341fc39f91578d',
    jungleWall: 'f7cb45eea243e7138f9e8e8799cb2abb782cb139611591967f37f01043c17963',
  };
  assert.deepEqual(Object.keys(packed), Object.keys(expected));
  for (const [name, encoded] of Object.entries(packed)) {
    assert.equal(createHash('sha256').update(Buffer.from(encoded, 'base64')).digest('hex'), expected[name], name);
  }
});

test('an invalid or truncated V3 stream never publishes a partial catalog', () => {
  const stream = /inflateVariant\((['"])([A-Za-z0-9+/=]+)\1\)/;
  const match = assetSource.match(stream);
  assert.ok(match, 'generated catalog must embed exactly one compact V3 stream');
  const raw = Buffer.from(match[2], 'base64');
  for (const bytes of [Buffer.alloc(0), raw.subarray(0, Math.floor(raw.length / 2))]) {
    const isolated = { atob };
    const damaged = assetSource.replace(stream, 'inflateVariant("' + bytes.toString('base64') + '")');
    assert.throws(() => runInNewContext(damaged, isolated), /Truncated variant|Invalid (?:compressed )?variant/);
    assert.equal(isolated.BlenderAssets, undefined);
  }
});

const variants = {
  jungleTreeForest: ['jungleTree', 148, 36201],
  jungleTreeRiver: ['jungleTree', 148, 36202],
  jungleRockCracked: ['jungleRock', 72, 36203],
  jungleRockFlat: ['jungleRock', 72, 36204],
};
const baseKey = name => variants[name]?.[0] ?? name;
const propKeys = new Set(['jungleTree', 'jungleRock', ...Object.keys(variants)]);

function newRenderer() {
  const gl = {
    createVertexArray() {}, createBuffer() {}, bindVertexArray() {}, bindBuffer() {},
    enableVertexAttribArray() {}, vertexAttribPointer() {}, bufferData() {},
  };
  return { gl, bound: MAP.bound, stats: {} };
}

test('V3 pack validates exact equal-face AABBs and accounts no extra placements', () => {
  for (const [name, [base, faces, seed]] of Object.entries(variants)) {
    assert.ok(Object.hasOwn(catalog.pieces, name), name);
    const m = catalog.manifests[name];
    assert.equal(catalog.stats(catalog.pieces[name]).triangles, faces);
    assert.deepEqual(m.boundsXYZ, catalog.manifests[base].boundsXYZ);
    assert.equal(m.seed, seed);
    assert.equal(m.replacementMode, 'variant_wired');
    for (const key of ['instances', 'instanceTriangles', 'replacedTriangles', 'netInstanceDelta'])
      assert.equal(m[key], 0, name + ': ' + key);
  }
  assert.equal(catalog.manifests.jungleTree.instances, 120);
  assert.equal(catalog.manifests.jungleRock.instances, 64);
  const { scenery } = catalog.checkBudget();
  assert.equal(scenery.total, 85294);
  assert.equal(scenery.totalWithBuildingNetDelta, 84226);
  const renderer = newRenderer();
  Renderer3D.prototype._buildScenery.call(renderer);
  Renderer3D.prototype._buildMapDetails.call(renderer);
  assert.equal(renderer.baseTriangles + renderer.detailCounts.total + renderer.decals.count / 3, 89856);
});

// Instrument only the test copy of the real renderer. The seeded PRNG and
// uploaded meshes stay real; call tracking adds no production hook.
async function probeRenderer() {
  const file = new URL('../dist/render3d.js', import.meta.url);
  const source = readFileSync(file, 'utf8')
    .replace(/from '(\.\/[^']+)'/g, (_, rel) => "from '" + new URL(rel, file).href + "'")
    .replace(/rng\((scenerySeed|20261122)\)(?=, CH = 24)/, (_, seed) =>
      'globalThis.__r363Probe.track(rng(' + seed + '))')
    .replace('function bakePiece(geo, data, transform, brightness = 1) {',
      'function bakePiece(geo, data, transform, brightness = 1) {\n' +
      '      globalThis.__r363Probe.bake(data, transform, brightness);');
  assert.match(source, /__r363Probe\.track\(/);
  assert.match(source, /__r363Probe\.bake\(/);
  const uri = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
  return (await import(uri)).Renderer3D;
}

function trace(Instrumented, omitted = []) {
  const pieces = Object.fromEntries(Object.entries(catalog.pieces).filter(([k]) => !omitted.includes(k)));
  const names = new WeakMap(), baked = [];
  const renderer = newRenderer();
  let draws = 0;
  globalThis.BlenderAssets = {
    pieces,
    load(name) {
      assert.ok(Object.hasOwn(pieces, name), 'missing mesh must not be loaded: ' + name);
      const data = catalog.load(name);
      names.set(data, name);
      return data;
    },
  };
  globalThis.__r363Probe = {
    track(r) { return () => { draws++; return r(); }; },
    bake(data, transform, brightness) {
      const name = names.get(data);
      if (propKeys.has(name)) baked.push({ name, transform: Array.from(transform), brightness });
    },
  };
  try {
    const trees = Instrumented.prototype._buildScenery.call(renderer);
    const chunks = [renderer.chunks, renderer.tuftChunks].map(group => group.map(c =>
      [c.x0, c.x1, c.z0, c.z1, c.counts, c.mesh.count]));
    return { baked, draws, trees, chunks, triangles: renderer.triangles };
  } finally {
    globalThis.BlenderAssets = catalog;
    delete globalThis.__r363Probe;
  }
}

test('actual scenery selects both tree zones and two rock shapes deterministically at identical placements', async () => {
  const Instrumented = await probeRenderer();
  const current = trace(Instrumented);
  assert.deepEqual(trace(Instrumented), current);
  assert.equal(current.draws, 51458, 'unchanged 9039606 scenery PRNG consumption');
  const counts = Object.fromEntries(Object.keys(variants).map(name => [name, 0]));
  for (const { name, transform } of current.baked) {
    assert.ok(Object.hasOwn(counts, name), 'legacy assets are fallback only: ' + name);
    counts[name]++;
    if (baseKey(name) === 'jungleTree') {
      const d = Math.abs(transform[12] - transform[14]) * Math.SQRT1_2;
      assert.equal(name, d <= MAP.riverWidth / 2 + 6 ? 'jungleTreeRiver' : 'jungleTreeForest');
      assert.ok(transform[13] > 0, 'ground-plane program trees stay program trees');
    }
  }
  assert.ok(counts.jungleTreeForest > 0 && counts.jungleTreeRiver > 0);
  assert.equal(counts.jungleTreeForest + counts.jungleTreeRiver, 120);
  assert.equal(counts.jungleRockCracked + counts.jungleRockFlat, 64);
  assert.ok(Math.abs(counts.jungleRockCracked - counts.jungleRockFlat) <= 12);
  const previous = trace(Instrumented, Object.keys(variants));
  assert.deepEqual({
    ...current, baked: current.baked.map(entry => ({ ...entry, name: baseKey(entry.name) })),
  }, previous);
  console.log('r363 baked instance counts', counts, 'scenery PRNG draws', current.draws);
});

test('each missing variant falls back independently, then to procedural geometry if old asset is missing', async () => {
  const Instrumented = await probeRenderer();
  const all = trace(Instrumented);
  const missing = ['jungleTreeRiver', 'jungleRockCracked'];
  const withLegacy = trace(Instrumented, missing);
  assert.deepEqual(withLegacy, {
    ...all,
    baked: all.baked.map(entry => missing.includes(entry.name) ? { ...entry, name: baseKey(entry.name) } : entry),
  });
  const procedural = trace(Instrumented, [...missing, 'jungleTree', 'jungleRock']);
  assert.deepEqual(procedural.baked, all.baked.filter(entry => !missing.includes(entry.name)));
  assert.equal(procedural.draws, all.draws);
  assert.deepEqual(procedural.trees, all.trees);
  assert.ok(procedural.triangles > all.triangles);
});
