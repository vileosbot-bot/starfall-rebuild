import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildFieldUnit, fieldUnitScale } from '../dist/models3d.js';
import { M } from '../dist/glkit.js';
import { Renderer3D } from '../dist/render3d.js';
import '../dist/blender-assets-extra.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const packerPath = fileURLToPath(new URL('../tools/blender/repack_melee_minion.py', import.meta.url));
const templatePath = fileURLToPath(new URL('../tools/blender/loader-extra.js.in', import.meta.url));
const python = process.env.PYTHON || 'python3';

function modelTriangles(model) {
  return Object.values(model.groups).reduce((sum, group) => sum + group.count / 3, 0);
}

function entity(team = 'blue', variant = 'melee') {
  return {
    type: 'minion', variant, team, id: 7, x: 2, y: 3, alive: true,
    lastHitTime: -99, invisibleTimer: 0, stunTimer: 0,
  };
}

function pose({ walk = .7, move = 1, atk = .5, yaw = Math.PI / 2 } = {}) {
  return {
    x: 2, y: 3, gy: 0, yaw, walk, move, atk, dead: 0, fade: 1,
    lastFlashStart: -99, blendState: null, stunTimer: 0,
  };
}

function fakeRenderer({ assetForTeam = () => null, fallbackModel }) {
  const renderer = Object.create(Renderer3D.prototype);
  const draws = [];
  const assetTeams = [];
  Object.assign(renderer, {
    time: 1,
    models: new Map(),
    rootMatrix: M.ident(),
    bodyMatrix: M.ident(),
    partMatrix: M.ident(),
    _blessing: null,
    _rimFlash: null,
  });
  renderer._meleeMinionAsset = team => {
    assetTeams.push(team);
    return assetForTeam(team);
  };
  renderer._model = () => fallbackModel;
  renderer._draw = (mesh, matrix, tint, add, flash, teamCol, teamMix) => {
    draws.push({ mesh, matrix: new Float32Array(matrix), tint, add, flash, teamCol, teamMix });
    return 1;
  };
  return { renderer, draws, assetTeams };
}

function scaleOf(matrix) {
  return Math.hypot(matrix[0], matrix[1], matrix[2]);
}

function fixtureAssets() {
  const base = {
    positions: [-0.5, 0, 0, 0.5, 0, 0, 0, 1.6, 0],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
    colors: [0.1, 0.2, 0.8, 0.1, 0.2, 0.8, 0.1, 0.2, 0.8],
    indices: [0, 1, 2],
  };
  return {
    meleeMinion: base,
    meleeMinionRed: { ...base, colors: [0.8, 0.1, 0.1, 0.8, 0.1, 0.1, 0.8, 0.1, 0.1] },
  };
}

function fixtureManifest() {
  return {
    seed: 176,
    heightMeters: 1.6,
    dimensionsRuntimeXYZ: [1, 1.6, 1],
    coordinateSystem: { authoring: 'Blender Z-up', runtime: 'Y-up', facing: '+Z' },
    variants: {
      blue: { key: 'meleeMinion', triangles: 1, exportedVertices: 3, primaryColor: [0.1, 0.2, 0.8] },
      red: { key: 'meleeMinionRed', triangles: 1, exportedVertices: 3, primaryColor: [0.8, 0.1, 0.1] },
    },
  };
}

function runPacker(args) {
  const result = spawnSync(python, [packerPath, ...args], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout;
}

function replaceBundleMaps(source, packed, metadata) {
  return source
    .replace(/^\s*const packed = .+;$/m, `  const packed = ${JSON.stringify(packed)};`)
    .replace(/^\s*const metadata = .+;$/m, `  const metadata = ${JSON.stringify(metadata)};`);
}

test('main procedural melee baseline is 732 triangles and 1.7329 m world height', () => {
  const model = buildFieldUnit('minion', 'melee', 'blue');
  assert.equal(model.height, 2.15);
  assert.equal(fieldUnitScale('minion', 'melee'), .806);
  assert.equal(modelTriangles(model), 732);
  assert.ok(Math.abs(model.height * fieldUnitScale('minion', 'melee') - 1.7329) < 1e-9);
});

test('extra registry is present and missing keys are safe for renderer fallback', () => {
  assert.equal(typeof globalThis.BlenderAssetsExtra?.load, 'function');
  const previous = globalThis.BlenderAssetsExtra;
  let loads = 0;
  globalThis.BlenderAssetsExtra = { load() { loads++; throw new RangeError('missing'); } };
  const renderer = Object.create(Renderer3D.prototype);
  renderer.models = new Map();
  assert.equal(renderer._meleeMinionAsset('red'), null);
  assert.equal(renderer._meleeMinionAsset('red'), null);
  assert.equal(loads, 1);
  assert.equal(renderer.models.get('minion:melee:blender:red'), null);
  globalThis.BlenderAssetsExtra = previous;
});

test('repack emits packed blue/red variants, preserves r184 extra keys and is idempotent', () => {
  const temp = mkdtempSync(join(tmpdir(), 'starfall-melee-minion-'));
  try {
    const assetsPath = join(temp, 'melee-minion-assets.json');
    const manifestPath = join(temp, 'melee-minion-manifest.json');
    const outputPath = join(temp, 'blender-assets-extra.js');
    writeFileSync(assetsPath, JSON.stringify(fixtureAssets()));
    writeFileSync(manifestPath, JSON.stringify(fixtureManifest()));
    const args = [
      '--assets', assetsPath,
      '--manifest', manifestPath,
      '--output', outputPath,
      '--template', templatePath,
      '--instances', '36',
      '--one-wave-instances', '18',
      '--replaced-triangles-per-instance', '732',
    ];
    runPacker(args);
    let output = readFileSync(outputPath, 'utf8');
    const packedMatch = output.match(/^\s*const packed = (.+);$/m);
    const metadataMatch = output.match(/^\s*const metadata = (.+);$/m);
    assert.ok(packedMatch && metadataMatch);
    const packed = JSON.parse(packedMatch[1]);
    const metadata = JSON.parse(metadataMatch[1]);
    assert.deepEqual(Object.keys(packed).sort(), ['meleeMinionBlue', 'meleeMinionRed']);
    assert.equal(metadata.meleeMinionBlue.replacedTrianglesPerInstance, 732);
    assert.equal(metadata.meleeMinionBlue.replacedTriangles, 26352);
    assert.equal(metadata.meleeMinionBlue.instanceTriangles, 36);
    assert.equal(metadata.meleeMinionBlue.netInstanceDelta, -26316);
    assert.equal(metadata.meleeMinionBlue.oneWaveTriangles, 18);

    packed.abyssDrake = packed.meleeMinionBlue;
    metadata.abyssDrake = {
      seed: 176, category: 'monster', budget: 1250,
      replacementMode: 'replace_wired', instances: 1, replacedTriangles: 1,
    };
    output = replaceBundleMaps(output, packed, metadata);
    writeFileSync(outputPath, output);

    runPacker(args);
    const merged = readFileSync(outputPath, 'utf8');
    const context = { atob: globalThis.atob };
    runInNewContext(merged, context);
    const registry = context.BlenderAssetsExtra;
    assert.ok(registry.pieces.meleeMinionBlue);
    assert.ok(registry.pieces.meleeMinionRed);
    assert.ok(registry.pieces.abyssDrake);
    assert.equal(registry.stats(registry.pieces.meleeMinionBlue).triangles, 1);
    assert.equal(registry.load('meleeMinionBlue').length, 42);
    assert.equal(registry.load('meleeMinionRed').length, 42);
    assert.equal(registry.load('abyssDrake').length, 42);
    assert.equal(registry.manifests.meleeMinionBlue.netInstanceDelta, -26316);
    assert.ok(registry.checkBudget()['minion:meleeMinionTeam']);

    runPacker(args);
    assert.equal(readFileSync(outputPath, 'utf8'), merged);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('rigid Blender minion keeps team color, 1.7329 m height, root bob and attack lean', () => {
  const blueMesh = { id: 'blue-asset' }, redMesh = { id: 'red-asset' };
  const blueModel = { rig: 'rigid-minion', mesh: blueMesh, team: 'blue', teamBaked: true, drawCalls: 1 };
  const redModel = { rig: 'rigid-minion', mesh: redMesh, team: 'red', teamBaked: true, drawCalls: 1 };
  const fallbackModel = { variant: 'melee', meshes: {}, pivots: {}, drawCalls: 1, teamBaked: false };
  const { renderer, draws, assetTeams } = fakeRenderer({
    assetForTeam: team => team === 'red' ? redModel : blueModel,
    fallbackModel,
  });

  renderer._unit(entity('blue'), pose({ atk: -1, walk: .2 }), null, 1, null);
  renderer._unit(entity('blue'), pose({ atk: .5, walk: .8 }), null, 2, null);
  assert.equal(assetTeams.length, 2);
  assert.deepEqual(assetTeams, ['blue', 'blue']);
  assert.equal(draws[0].mesh, blueMesh);
  assert.equal(draws[0].teamMix, 0);
  assert.ok(Math.abs(scaleOf(draws[0].matrix) - 1.0830625) < 1e-6);
  assert.notDeepEqual(Array.from(draws[0].matrix), Array.from(draws[1].matrix));
  assert.notEqual(draws[0].matrix[13], draws[1].matrix[13]);

  const red = fakeRenderer({ assetForTeam: () => redModel, fallbackModel });
  red.renderer._unit(entity('red'), pose(), null, 1, null);
  assert.deepEqual(red.assetTeams, ['red']);
  assert.equal(red.draws[0].mesh, redMesh);
  assert.equal(red.draws[0].teamMix, 0);
});

test('missing melee asset falls back to procedural mesh and non-melee variants never request it', () => {
  const fallbackMesh = { id: 'procedural-mesh' };
  const fallbackModel = {
    variant: 'melee', teamBaked: false, drawCalls: 1,
    meshes: { body: fallbackMesh }, pivots: { body: [0, 0, 0] },
  };
  const missing = fakeRenderer({ assetForTeam: () => null, fallbackModel });
  missing.renderer._unit(entity('blue'), pose(), null, 1, null);
  assert.equal(missing.draws[0].mesh, fallbackMesh);
  assert.ok(Math.abs(scaleOf(missing.draws[0].matrix) - .806) < 1e-6);

  const ranged = fakeRenderer({ assetForTeam: () => null, fallbackModel });
  ranged.renderer._unit(entity('blue', 'ranged'), pose(), null, 1, null);
  assert.equal(ranged.assetTeams.length, 0);
});

test('index and single-file build load the extra bundle before app.js', () => {
  const html = read('../dist/index.html');
  const builder = read('../scripts/build-single.mjs');
  assert.ok(html.includes('<script src="./blender-assets.js"></script>'));
  assert.ok(html.includes('<script src="./blender-assets-extra.js"></script>'));
  assert.ok(html.indexOf('./blender-assets-extra.js') < html.indexOf('./app.js'));
  assert.ok(builder.includes("const extraAssetTag = '  <script src=\"./blender-assets-extra.js\"></script>'"));
  assert.ok(builder.includes("dist/blender-assets-extra.js"));
});
