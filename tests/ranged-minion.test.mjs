import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { M, VERTEX_STRIDE } from '../dist/glkit.js';
import { buildFieldUnit, fieldUnitScale } from '../dist/models3d.js';
import { Renderer3D } from '../dist/render3d.js';
import '../dist/blender-assets-extra.js';

const registry = globalThis.BlenderAssetsExtra;
const keys = ['rangedMinionBlue', 'rangedMinionRed'];

test('both ranged teams load distinct baked colors within the mesh and byte budgets', () => {
  for (const key of keys) {
    const piece = registry.pieces[key];
    const meta = registry.manifests[key];
    const data = registry.load(key);
    assert.ok(data instanceof Float32Array);
    assert.equal(data.length, piece.indices.length * VERTEX_STRIDE);
    assert.equal(meta.triangles, piece.indices.length / 3);
    assert.ok(meta.triangles > 0 && meta.triangles <= 750);
    assert.ok(meta.exportBytes > 0 && meta.exportBytes <= 200000);
    assert.equal(meta.worldScale, 1.264);
  }
  const [blue, red] = keys.map(key => registry.pieces[key]);
  assert.deepEqual(blue.positions, red.positions);
  assert.notDeepEqual(blue.colors, red.colors);
  assert.ok(registry.checkBudget()['minion:rangedMinionTeam']);
});

function rendererFixture() {
  const renderer = Object.create(Renderer3D.prototype);
  const draws = [], uploads = [];
  const noop = () => {};
  Object.assign(renderer, {
    time: 1, models: new Map(), rootMatrix: M.ident(), bodyMatrix: M.ident(), partMatrix: M.ident(),
    gl: {
      createVertexArray: () => ({}), createBuffer: () => ({}),
      bindVertexArray: noop, bindBuffer: noop, enableVertexAttribArray: noop, vertexAttribPointer: noop,
      bufferData: (_, data) => uploads.push(data),
    },
    _draw(mesh, matrix, tint, add, flash, color, teamMix) {
      draws.push({ mesh, scale: Math.hypot(...matrix.slice(0, 3)), teamMix });
      return 1;
    },
  });
  function draw(team, variant = 'ranged') {
    const entity = { type: 'minion', variant, team, id: 7, alive: true, lastHitTime: -99 };
    const state = { x: 2, y: 3, gy: 0, yaw: 0, walk: .7, move: 1, atk: .5, fade: 1, lastFlashStart: -99 };
    renderer._unit(entity, state, null, 1, null);
    return draws.at(-1);
  }
  return { renderer, draw, uploads };
}

test('ranged branch selects and caches team meshes at procedural world height', () => {
  const { renderer, draw, uploads } = rendererFixture();
  const height = buildFieldUnit('minion', 'ranged', 'blue').height * fieldUnitScale('minion', 'ranged');
  for (const [index, team] of ['blue', 'red'].entries()) {
    const result = draw(team);
    assert.deepEqual(uploads[index], registry.load(keys[index]));
    assert.equal(result.mesh, renderer._rangedMinionAsset(team).mesh);
    assert.equal(result.teamMix, 0);
    assert.ok(Math.abs(result.scale * 1.6 - height) < 1e-6);
    assert.equal(draw(team).mesh, result.mesh);
  }
  assert.equal(uploads.length, 2);
});

test('missing ranged and melee keys independently fall back without retrying', t => {
  const { renderer, draw } = rendererFixture();
  const requested = [];
  t.after(() => { globalThis.BlenderAssetsExtra = registry; });
  globalThis.BlenderAssetsExtra = { load(key) { requested.push(key); throw new RangeError(key); } };
  const body = {};
  renderer._model = () => ({ meshes: { body }, pivots: { body: [0, 0, 0] }, drawCalls: 1 });
  for (const variant of ['ranged', 'melee']) {
    assert.equal(draw('red', variant).mesh, body);
    assert.ok(Math.abs(draw('red', variant).scale - fieldUnitScale('minion', variant)) < 1e-6);
  }
  assert.deepEqual(requested, ['rangedMinionRed', 'meleeMinionRed']);
});

test('repack restores zero normals and preserves existing melee entries across repeated builds', t => {
  const dir = mkdtempSync(join(tmpdir(), 'starfall-ranged-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, 'extra.js'), assets = join(dir, 'assets.json'), manifest = join(dir, 'manifest.json');
  const source = readFileSync(new URL('../dist/blender-assets-extra.js', import.meta.url), 'utf8');
  const seeded = source.replaceAll('rangedMinion', 'meleeMinion');
  writeFileSync(output, seeded);
  const mesh = { positions: [-.5, 0, 0, .5, 0, 0, 0, 1.6, 0], indices: [0, 1, 2], normals: Array(9).fill(0) };
  writeFileSync(assets, JSON.stringify({
    rangedMinion: { ...mesh, colors: Array(9).fill(.2) },
    rangedMinionRed: { ...mesh, colors: Array(9).fill(.8) },
  }));
  const counts = { triangles: 1, exportedVertices: 3 };
  writeFileSync(manifest, JSON.stringify({
    seed: 210, heightMeters: 1.6, coordinateSystem: { runtime: 'Y-up', facing: '+Z' },
    variants: { blue: counts, red: counts },
  }));
  const script = fileURLToPath(new URL('../tools/blender/repack_ranged_minion.py', import.meta.url));
  function pack() {
    const result = spawnSync(process.env.PYTHON || 'python3', [
      '-B', script, '--assets', assets, '--manifest', manifest, '--output', output,
    ], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(output, 'utf8');
  }
  const merged = pack();
  assert.equal(pack(), merged);
  const context = { atob: globalThis.atob };
  runInNewContext(merged, context);
  const result = context.BlenderAssetsExtra;
  for (const key of keys) {
    assert.deepEqual(Array.from(result.pieces[key].normals), [0, 0, 1, 0, 0, 1, 0, 0, 1]);
    assert.equal(result.load(key).length, 3 * VERTEX_STRIDE);
    const meleeKey = key.replace('ranged', 'melee');
    assert.equal(result.manifests[meleeKey].triangles, registry.manifests[key].triangles);
    assert.deepEqual(Array.from(result.load(meleeKey)), Array.from(registry.load(key)));
  }
});
