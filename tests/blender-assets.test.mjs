import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Geo, mesh, VERTEX_STRIDE, addJungleWall, rng } from '../dist/glkit.js';
import '../dist/blender-assets.js';
import { Renderer3D } from '../dist/render3d.js';
import { MAP } from '../dist/sim.js';
import { core, tower } from '../dist/models3d.js';

const { pieces, manifests, validate, validateManifest, stats, load, toBuffer, instantiate, checkBudget } =
  globalThis.BlenderAssets;
const artifact = new URL('../dist/blender-assets.js', import.meta.url);
const loaderSource = readFileSync(artifact, 'utf8');

const ASSETS = [
  // name, vertices, triangles, category, budget, instances, replacedTriangles
  ['laneSteps', 498, 222, 'map_static', 2000, 3, 270],
  ['riverBank', 377, 165, 'map_static', 2000, 6, 456],
  ['grassWall', 44, 16, 'grass_instance', 500, 854, 411 * 15 + 443 * 18],
  ['jungleRock', 204, 72, 'map_static', 2000, 64, 64 * 76],
  ['jungleTree', 421, 148, 'map_static', 2000, 120, 120 * 190],
  ['crystalPedestal', 1446, 800, 'building', 5000, 2, 2 * 800],
  ['towerBase', 776, 394, 'building', 5000, 18, 6 * 432 + 12 * 464],
  ['jungleWall', 348, 116, 'map_static', 2000, 24, 2424],
];

// V3 alternatives have no separate placements or preview receipts.
const V3_ASSETS = [
  ['jungleTreeForest', 391, 148, 'map_static', 2000, 0, 0],
  ['jungleTreeRiver', 391, 148, 'map_static', 2000, 0, 0],
  ['jungleRockCracked', 208, 72, 'map_static', 2000, 0, 0],
  ['jungleRockFlat', 148, 72, 'map_static', 2000, 0, 0],
];
const PACKED_ASSETS = [...ASSETS, ...V3_ASSETS];

const SCENERY_REPLACEMENTS = ASSETS.filter(([name]) =>
  ['grassWall', 'jungleRock', 'jungleTree', 'jungleWall'].includes(name),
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
  assert.deepEqual(Object.keys(pieces), PACKED_ASSETS.map(([name]) => name));
  for (const [name, vertices, triangles, , budget] of PACKED_ASSETS) {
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
  const packed = JSON.parse(loaderSource.match(/^  const packed = (.*);$/m)[1]);
  const packedMerge = loaderSource.match(/^  Object.assign\(packed, (\{.*\})\);$/m);
  if (packedMerge) Object.assign(packed, JSON.parse(packedMerge[1]));

  const additive = 3 * stats(pieces.laneSteps).triangles + 6 * stats(pieces.riverBank).triangles;
  const repAdded = SCENERY_REPLACEMENTS.reduce((n, [name, , , , , inst]) => n + stats(pieces[name]).triangles * inst, 0);
  const repRemoved = SCENERY_REPLACEMENTS.reduce((n, [, , , , , , old]) => n + old, 0);
  const sceneryTotal = 89049 + additive + repAdded - repRemoved;
  const bldgAdded = 2 * stats(pieces.crystalPedestal).triangles + 18 * stats(pieces.towerBase).triangles;
  const coreRemoved = Object.keys(MAP.cores).reduce((n, team) => n + core(team).base.count / 3, 0);
  const towerRemoved = MAP.towers.reduce((n, { team, tier }) => n + tower(team, tier).base.count / 3, 0);
  assert.equal(coreRemoved, 2 * 800);
  assert.equal(towerRemoved, 18 * 416);

  // Packed manifests describe the historical fallback and replacement delta.
  // The live fallback loses 672 tris; replacements then remove 672 fewer.
  // Recalculate the live budget with both deltas without rewriting the manifests.
  const historicalTowerRemoved = 6 * 432 + 12 * 464;
  const bldgRemoved = coreRemoved + historicalTowerRemoved;
  const bldgNet = bldgAdded - bldgRemoved;
  const liveSceneryTotal = sceneryTotal - (historicalTowerRemoved - towerRemoved);
  const liveCombined = liveSceneryTotal + bldgAdded - coreRemoved - towerRemoved;
  assert.equal(liveCombined, sceneryTotal + bldgNet, 'packed building total is unchanged');
  assert.ok(liveSceneryTotal <= 84622, `no growth in the live procedural building scene: ${liveSceneryTotal}`);
  assert.ok(liveCombined <= 84226, `no growth in the loaded packed-building scene: ${liveCombined}`);
  assert.ok(liveCombined < 90000, `live scene including replacements stays below 90000: ${liveCombined}`);

  assert.ok(sceneryTotal < 90000, `scenery total ${sceneryTotal} leaves headroom below 90000`);
  assert.ok(sceneryTotal + bldgNet < 90000, `scenery + building net delta ${sceneryTotal + bldgNet} stays below 90000`);
  assert.ok(repAdded <= repRemoved, `scenery replacements are net non-increasing (${repAdded} <= ${repRemoved})`);

  for (const [name, , , category, budget, instances, old] of ASSETS) {
    const dir = name === 'jungleWall' ? new URL('../tools/blender/', import.meta.url)
      : new URL('../assets/preview/' + name + '/', import.meta.url);
    const manifestFile = name === 'jungleWall' ? 'jungleWall.manifest.json' : 'manifest.json';
    const m = JSON.parse(readFileSync(new URL(manifestFile, dir), 'utf8'));
    assert.strictEqual(validateManifest(name, m), manifests[name]);
    const piece = pieces[name], { triangles } = stats(piece);
    assert.equal(m.name, name);
    const prop = name === 'jungleTree' || name === 'jungleRock';
    assert.equal(m.round, prop ? 'r353' : name === 'jungleWall' ? 'r177' : 'r110');
    assert.equal(m.script, prop ? 'scripts/blender/props_r353.py'
      : name === 'jungleWall' ? 'tools/blender/gen_jungle_wall.py' : 'scripts/blender/gen_map_r110.py');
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
    if (name === 'jungleWall') assert.deepEqual(m.accounting, {
      proceduralWallBefore: 5336, proceduralWallAfter: 2912, proceduralWallReduction: 2424,
      assetTrianglesPerInstance: 116, instances: 24, assetTrianglesGross: 2784,
      netSceneTriangleDelta: 360, resultingSceneTriangles: 85294, sceneBudget: 90000, sceneHeadroom: 4706,
    });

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
  assert.ok(statSync(artifact).size <= 120 * 1024);
});

test('manifest validation rejects stale or malformed geometry and instance accounting', () => {
  const name = 'crystalPedestal', expected = manifests[name];
  assert.throws(() => validateManifest(name, null), /crystalPedestal/);
  assert.throws(() => validateManifest('constructor', expected), /Unknown map piece/);
  for (const [path, manifest] of [
    ['name', { ...expected, name: 'towerBase' }],
    ['triangles', { ...expected, triangles: 799 }],
    ['budgetTriangles', { ...expected, budgetTriangles: 6000 }],
    ['exportBytes', { ...expected, exportBytes: 0 }],
    ['boundsXYZ.min.0', { ...expected, boundsXYZ: { ...expected.boundsXYZ, min: [0, -0.04, -3.58] } }],
    ['instances', { ...expected, instances: 3 }],
    ['instanceTriangles', { ...expected, instanceTriangles: 0 }],
    ['scenery.headroomWithBuildingNetDelta', {
      ...expected, scenery: { ...expected.scenery, headroomWithBuildingNetDelta: 90000 },
    }],
    ['buildings.pendingRender3dWire', {
      ...expected, buildings: { ...expected.buildings, pendingRender3dWire: false },
    }],
  ]) {
    assert.throws(() => validateManifest(name, manifest), { message: 'Invalid manifest field: ' + name + '.' + path });
  }
  assert.ok(Object.isFrozen(expected.boundsXYZ.min));
  assert.ok(Object.isFrozen(expected.scenery));
});

test('instance data for buildings and scenery can be uploaded through glkit', () => {
  let uploaded;
  const gl = {
    createVertexArray() {}, createBuffer() {}, bindVertexArray() {}, bindBuffer() {},
    enableVertexAttribArray() {}, vertexAttribPointer() {},
    bufferData(_, data) { uploaded = data; },
  };
  for (const [name, , triangles, , , instances, replaced] of ASSETS) {
    const instance = instantiate(name);
    assert.equal(instance.vertexStride, VERTEX_STRIDE);
    assert.equal(instance.count, 3 * triangles);
    assert.equal(instance.manifest, manifests[name]);
    assert.equal(instance.manifest.instanceTriangles, triangles * instances);
    assert.equal(instance.manifest.netInstanceDelta, triangles * instances - replaced);
    assert.equal(mesh(gl, instance.data).count, instance.count);
    assert.strictEqual(uploaded, instance.data);
    assert.deepEqual(instance.data, load(name));
    instance.data[0] = NaN;
    assert.ok(Number.isFinite(instantiate(name).data[0]));
  }
  assert.throws(() => instantiate('constructor'), /Unknown map piece/);
});

test('triangle guard keeps positive headroom with buildings and refuses over-budget catalogs', () => {
  const { scenery, buildings } = checkBudget();
  assert.equal(scenery.total, 85294);
  assert.equal(scenery.headroom, 4706);
  assert.equal(buildings.net, -1068);
  assert.equal(scenery.totalWithBuildingNetDelta, 84226);
  assert.equal(scenery.headroomWithBuildingNetDelta, 5774);

  const limit = scenery.fallbackBaseline + Math.min(scenery.headroom, scenery.headroomWithBuildingNetDelta);
  assert.equal(checkBudget(limit - 1).scenery.headroom, 1);
  assert.throws(() => checkBudget(limit), /headroom below 90000/);
  assert.throws(() => checkBudget(limit + 1), /headroom below 90000/);
  for (const value of [-1, 0, 1.25, NaN, Infinity, '89049']) assert.throws(() => checkBudget(value), RangeError);

  const shared = { atob };
  assert.throws(() => runInNewContext(
    loaderSource.replace('const SCENERY_FALLBACK = 89049;', 'const SCENERY_FALLBACK = ' + limit + ';'),
    shared,
  ), /headroom below 90000/);
  assert.equal(shared.BlenderAssets, undefined);
  assert.throws(() => runInNewContext(loaderSource.replace('"instances":854', '"instances":-854'), shared),
    /Invalid manifest metadata for grassWall/);
  assert.equal(shared.BlenderAssets, undefined);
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
    jungleRock: '8a924c04c2aa36be2d0289a21f0793047ad05c78eb2adb90316d5caec7222db5',
    jungleTree: 'ca6d1988b19509c4e349082a4936a8627500085436c30dd6053c7f30a478224e',
    crystalPedestal: '64bae38abec88c467024e5338fd5b8f06793434148f2abe80702decfdd0fbcc0',
    towerBase: '33ebd159c2fa0812971582cbc1b590c484875eeea85600eeec9e7ba84dde653a',
    jungleTreeForest: '40c369a71405eb752da91b6e6ab56bac1037fb834e62e1bfd4bd861d81cfaa68',
    jungleTreeRiver: '6ae68f4ff45197eff7bd2993057ffe085948c439d0847dd9aae6871a46c99107',
    jungleRockCracked: '7a342c1beb836120d55a62acaf73e2efa34de49d7a17d933631d6ffeaa148397',
    jungleRockFlat: '4738542e53ab430a62d7a5b8e12de5edcab759d5a18c18e0e69810ce382d0a1a',
    jungleWall: '5db62ee6ac4fcd64cfda68ea9f30406b0990531cfa7eac28ee9b555afb173736',
  });
});

test('scenery bakes the live wired replacements without moving trees or loose grass', () => {
  const source = Renderer3D.prototype._buildScenery.toString();
  for (const [name] of SCENERY_REPLACEMENTS) assert.ok(source.includes(`load('${name}')`));
  assert.equal(MAP.walls.length, 24);
  const proceduralWallTriangles = MAP.walls.reduce((total, wall) => {
    const geo = new Geo();
    assert.ok(addJungleWall(geo, wall.map(p => [p.x, p.y]), 1.15, rng(20261122)));
    return total + geo.count / 3;
  }, 0);
  assert.equal(proceduralWallTriangles, 2912);
  function build() {
    const uploads = [];
    const gl = {
      createVertexArray() {}, createBuffer() {}, bindVertexArray() {}, bindBuffer() {},
      enableVertexAttribArray() {}, vertexAttribPointer() {},
      bufferData(_, data) { uploads.push(data); },
    };
    const renderer = { gl, bound: Number(MAP.bound) };
    const trees = Renderer3D.prototype._buildScenery.call(renderer);
    // r169: the first scenery cell must begin with the replacement wall,
    // both with the Blender catalog and on the procedural fallback path.
    const firstWall = new Geo();
    assert.ok(addJungleWall(firstWall, MAP.walls[0].map(p => [p.x, p.y]), 1.15, rng(20261122)));
    // r357 wall-base contact darkening changes only RGB on low vertices.
    const expectedWall = firstWall.data().slice();
    const lerp = (a, b, t) => a + (b - a) * t;
    for (let i = 0; i < expectedWall.length; i += VERTEX_STRIDE) {
      const h = Math.max(0, Math.min(1, expectedWall[i + 1] / 1.15));
      if (h >= 0.28) continue;
      const t = h / 0.28;
      const k = lerp(0.86, 1, t * t * (3 - 2 * t));
      expectedWall[i + 6] *= k;
      expectedWall[i + 7] *= lerp(k * 1.02, 1, t);
      expectedWall[i + 8] *= k;
    }
    assert.deepEqual(uploads[0].subarray(0, expectedWall.length), expectedWall);
    const grass = uploads.slice(renderer.chunks.length, -1);
    return { trees, grass, triangles: renderer.triangles };
  }
  const baked = build(), assets = globalThis.BlenderAssets;
  let fallback;
  try {
    delete globalThis.BlenderAssets;
    fallback = build();
  } finally { globalThis.BlenderAssets = assets; }
  assert.equal(fallback.triangles, 86625);
  assert.equal(baked.triangles, 85294);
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

test('r353 replacement meshes preserve their exact shipped local AABB and instance seeds', () => {
  const expected = {
    jungleTree: { min: [-1.1426, -0.04, -0.8606], max: [1.0399, 3.14, 1.009], seed: 11005, instances: 120, faces: 148 },
    jungleRock: { min: [-0.8396, -0.08, -0.5934], max: [0.6795, 0.8585, 0.6312], seed: 11004, instances: 64, faces: 72 },
  };
  for (const [name, { min, max, seed, instances, faces }] of Object.entries(expected)) {
    const axes = [0, 1, 2].map(axis => pieces[name].positions.filter((_, i) => i % 3 === axis));
    assert.deepEqual(axes.map(a => Math.min(...a)), min);
    assert.deepEqual(axes.map(a => Math.max(...a)), max);
    assert.equal(manifests[name].seed, seed);
    assert.equal(manifests[name].instances, instances);
    assert.equal(stats(pieces[name]).triangles, faces);
  }
});

test('r353 high-tier static budget includes map details and base decals', () => {
  const gl = {
    createVertexArray() {}, createBuffer() {}, bindVertexArray() {}, bindBuffer() {},
    enableVertexAttribArray() {}, vertexAttribPointer() {}, bufferData() {},
  };
  const renderer = { gl, bound: MAP.bound, stats: {} };
  Renderer3D.prototype._buildScenery.call(renderer);
  Renderer3D.prototype._buildMapDetails.call(renderer);
  assert.equal(renderer.baseTriangles, 85294);
  assert.equal(renderer.detailCounts.total, 802);
  const decals = renderer.decals.count / 3;
  assert.equal(decals, 3760);
  const whole = renderer.baseTriangles + renderer.detailCounts.total + decals;
  assert.equal(whole, 89856);
  assert.ok(whole <= 90000);
});

test('portable build entrypoint forwards arguments and Blender failure status', t => {
  const fixture = mkdtempSync(join(tmpdir(), 'starfall blender '));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const repo = join(fixture, 'project');
  mkdirSync(join(repo, 'scripts', 'blender'), { recursive: true });
  const script = join(repo, 'scripts', 'build-blender.sh');
  cpSync(new URL('../scripts/build-blender.sh', import.meta.url), script);
  const fakeBlender = join(fixture, 'blender');
  writeFileSync(fakeBlender, '#!/bin/sh\nprintf "%s\\n" "$@"\nexit 7\n', { mode: 0o755 });
  const args = ['-b', '--factory-startup', '--python-exit-code', '1',
    '--python', join(repo, 'scripts', 'blender', 'gen_map_r110.py'), '--', '--no-preview'];
  for (const BLENDER_BIN of ['', fakeBlender]) {
    const { status, stdout, stderr, error } = spawnSync('sh', [script], {
      cwd: fixture, env: { ...process.env, BLENDER_BIN, PATH: fixture + ':' + process.env.PATH }, encoding: 'utf8',
    });
    assert.ifError(error);
    assert.equal(status, 7, stderr);
    assert.deepEqual(stdout.trimEnd().split('\n'), args);
  }
});

test('Blender rebuild is deterministic and preserves output if the budget fails', {
  skip: !process.env.BLENDER_BIN && 'set BLENDER_BIN to exercise the real rebuild',
}, t => {
  const fixture = mkdtempSync(join(tmpdir(), 'starfall-blender-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const prepare = root => {
    mkdirSync(join(root, 'scripts'), { recursive: true });
    mkdirSync(join(root, 'dist'));
    cpSync(new URL('../scripts/blender/', import.meta.url), join(root, 'scripts', 'blender'), { recursive: true });
    cpSync(new URL('../scripts/build-blender.sh', import.meta.url), join(root, 'scripts', 'build-blender.sh'));
  };
  prepare(fixture);
  const rebuild = (root = fixture) => spawnSync('sh', [join(root, 'scripts', 'build-blender.sh')], {
    cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8',
    timeout: 45000, killSignal: 'SIGKILL',
  });
  const towerOutput = join(fixture, 'dist', 'blender-assets-towers.js');
  const towerSource = readFileSync(new URL('../dist/blender-assets-towers.js', import.meta.url), 'utf8');
  const staleTower = towerSource.replace('"baseCombinedSceneTriangles":84226', '"baseCombinedSceneTriangles":84834')
    .replace('"combinedSceneTriangles":88474', '"combinedSceneTriangles":89082')
    .replace('"sceneHeadroom":1526', '"sceneHeadroom":918');
  assert.notEqual(staleTower, towerSource);
  writeFileSync(towerOutput, staleTower);
  const result = rebuild();
  const output = join(fixture, 'dist', 'blender-assets.js');
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(readFileSync(output, 'utf8'), loaderSource);
  assert.equal(readFileSync(towerOutput, 'utf8'), towerSource);
  assert.throws(() => statSync(join(fixture, 'assets')), { code: 'ENOENT' });

  const cold = mkdtempSync(join(tmpdir(), 'starfall-blender-cold-'));
  t.after(() => rmSync(cold, { recursive: true, force: true }));
  prepare(cold);
  assert.throws(() => statSync(join(cold, 'dist', 'blender-assets.js')), { code: 'ENOENT' });
  const repeat = rebuild(cold);
  assert.ifError(repeat.error);
  assert.equal(repeat.status, 0, repeat.stdout + repeat.stderr);
  assert.equal(readFileSync(join(cold, 'dist', 'blender-assets.js'), 'utf8'), loaderSource);
  assert.match(repeat.stdout, /Exported 12 pieces/);

  const wall = join(fixture, 'scripts', 'blender', 'jungleWall-r177.json');
  const wallSource = readFileSync(wall, 'utf8');
  rmSync(wall);
  const missingWall = rebuild();
  assert.ifError(missingWall.error);
  assert.equal(missingWall.status, 1, missingWall.stdout + missingWall.stderr);
  assert.match(missingWall.stderr, /Missing required jungleWall-r177.json build input/);
  assert.equal(readFileSync(output, 'utf8'), loaderSource);
  assert.equal(readFileSync(towerOutput, 'utf8'), towerSource);

  const corrupt = JSON.parse(wallSource);
  corrupt.sha256 = (corrupt.sha256.startsWith('0') ? '1' : '0') + corrupt.sha256.slice(1);
  writeFileSync(wall, JSON.stringify(corrupt));
  const badWall = rebuild();
  assert.ifError(badWall.error);
  assert.equal(badWall.status, 1, badWall.stdout + badWall.stderr);
  assert.match(badWall.stderr, /jungleWall input digest mismatch/);
  assert.equal(readFileSync(output, 'utf8'), loaderSource);
  assert.equal(readFileSync(towerOutput, 'utf8'), towerSource);
  writeFileSync(wall, wallSource);

  const generator = join(fixture, 'scripts', 'blender', 'gen_map_r110.py');
  const scenery = checkBudget().scenery;
  const limit = scenery.fallbackBaseline + Math.min(scenery.headroom, scenery.headroomWithBuildingNetDelta);
  const original = readFileSync(generator, 'utf8');
  const overBudget = original.replace('SCENERY_FALLBACK = ' + scenery.fallbackBaseline, 'SCENERY_FALLBACK = ' + limit);
  assert.notEqual(overBudget, original);
  writeFileSync(generator, overBudget);
  const rejected = rebuild();
  assert.ifError(rejected.error);
  assert.equal(rejected.status, 1, rejected.stdout + rejected.stderr);
  assert.match(rejected.stderr, /Triangle budget requires headroom below 90000/);
  assert.equal(readFileSync(output, 'utf8'), loaderSource);
  assert.equal(readFileSync(towerOutput, 'utf8'), towerSource);
});
