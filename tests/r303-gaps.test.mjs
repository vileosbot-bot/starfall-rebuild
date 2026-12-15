import test from 'node:test';
import assert from 'node:assert/strict';
import '../dist/blender-assets.js';
import '../dist/blender-assets-towers.js';
import { MAP } from '../dist/sim.js';
import { Geo, VERTEX_STRIDE as stride } from '../dist/glkit.js';
import { EnvFxTracker } from '../dist/vfx.js';
import { BATTLE_GROUND_FS as shader, buildOuterTerraces, evaluateBaseAuraPlan,
  isRiverSurface, Renderer3D, softenLaneSteps } from '../dist/render3d.js';
import { selectHighDetailTowerSpecs, splitTowerCrystal } from '../dist/defense-tower-render.js';

const axis = (data, j) => data.filter((_, i) => i % stride === j);

test('2: terraces close around all four sides outside play and stay low in front', () => {
  const cells = [];
  buildOuterTerraces(MAP.bound, () => {
    const g = new Geo();
    cells.push(g);
    return g;
  });
  assert.equal(cells.length, 96);
  assert.equal(cells.reduce((n, g) => n + g.count / 3, 0), 768);
  for (const [i, g] of cells.entries()) {
    const data = g.data(), next = cells[(i + 1) % cells.length].data();
    for (let j = 0; j < data.length; j += stride) {
      const [x, h, z] = data.subarray(j, j + 3);
      assert.ok(Math.max(Math.abs(x), Math.abs(z)) > MAP.bound);
      assert.ok(h < (z > MAP.bound ? .9 : 1.8));
    }
    for (const v of [0, 6, 12]) {
      const vertex = (a, k) => a.subarray(k * stride, k * stride + 3);
      assert.deepEqual(vertex(data, v + 1), vertex(next, v));
      assert.deepEqual(vertex(data, v + 2), vertex(next, v + 5));
    }
  }
});

test('3: bridge crossings suppress wading and landing splashes while adjacent water keeps both', () => {
  for (const [x, z, water] of [[0, 0, false], [2.99, 2.99, false], [-3, 3, false],
    [-50, -50, false], [51, 49, false], [3.1, 3.1, true], [-45, -45, true],
    [45, 45, true], [13.2, 6.8, true], [13.3, 6.7, false]]) {
    const tracker = new EnvFxTracker();
    const inRiver = isRiverSurface(x, z);
    assert.equal(inRiver, water, [x, z].join(','));
    const events = motion => tracker.update([{ id: 1, alive: true, radius: .8, moving: true,
      x, y: z, bushId: -1, motion, inRiver }], .3).map(e => e.type);
    assert.deepEqual(events('dash'), water ? ['wade-ripple', 'wade-droplet'] : []);
    assert.deepEqual(events(null), [water ? 'land-splash' : 'land-dust']);
  }
  assert.match(shader, /abs\(vW.x\+vW.y\).*<= 4\.24 \|\| a.r >= .5/);
  assert.match(shader, /if \(crossing\) \{ stone = 1\.; a.g = 0\.; \}[\s\S]+float water = .*\(1\.-stone\)/);
});

test('4: preserve stone wear without periodic risers and reduce real stair gaps', () => {
  assert.doesNotMatch(shader, /float (joint|lip|riser) =|\/3\.25/);
  assert.match(shader, /float wear = .*slab.a/);
  assert.match(shader, /seam \* 0.10/);
  assert.match(shader, /rib \* 0.055/);
  const src = globalThis.BlenderAssets.load('laneSteps'), before = src.slice();
  const steps = softenLaneSteps(src);
  assert.deepEqual(src, before);
  assert.deepEqual(axis(steps, 0), axis(src, 0));
  assert.ok(Math.abs(Math.max(...axis(steps, 1)) / Math.max(...axis(src, 1)) - .45) < 1e-6);
  for (const sign of [-1, 1]) {
    const gap = data => {
      const z = axis(data, 2).map(v => v * sign);
      return Math.min(...z.filter(v => v > .435)) - Math.max(...z.filter(v => v < .435));
    };
    assert.ok(gap(steps) > 0 && gap(steps) < gap(src) / 2);
  }
});

test('6: both fountains retain compact visible rings with capped glow and sparks', () => {
  assert.match(shader, /float pulseF = 0.42 \+ 0.06/);
  assert.equal(shader.match(/Fnt \/ 20.0/g).length, 2);
  for (const team of ['blue', 'red']) for (let t = 0; t < 4; t += .125) {
    const { ground, glow } = evaluateBaseAuraPlan(t, team, null, MAP.fountains[team]);
    assert.equal(ground[0].sprite, 'RING');
    assert.ok(ground[0].color[3] <= .1 && ground[0].r < 6.2);
    assert.equal(glow[1].sprite, 'RING');
    assert.ok(glow[1].color[3] > .08 && glow[1].color[3] <= .11);
    assert.ok(glow[0].r < 5.1 && glow[0].color[3] <= .065);
    assert.equal(glow.length, 8);
    assert.ok(glow.slice(2).every(p => p.color[3] <= .26 && p.y < 2.3));
  }
});

test('10: both tower LODs animate only the gem, reuse meshes and limit sprite work', () => {
  const pack = globalThis.BlenderAssetPacks.defenseTower;
  for (const team of ['blue', 'red']) {
    const before = pack[team].slice();
    const { base, gem } = splitTowerCrystal(pack[team]);
    assert.deepEqual(pack[team], before);
    assert.equal(base.length + gem.length, before.length);
    assert.equal(gem.length / stride, 48 * 3);
    assert.ok(Math.abs(Math.min(...axis(gem, 1))) < 1e-6);
  }
  const camera = { x: 0, y: 0 }, near = selectHighDetailTowerSpecs(camera);
  const gl = new Proxy({}, { get: () => () => {} });
  const renderer = { gl, camera, towerModels: new Map() };
  for (const spec of [near[0], MAP.towers.find(t => !near.includes(t))]) {
    const e = { ...spec, id: 1, type: 'tower', alive: true };
    const frame = (t, quality = 'high', shadow = false) => {
      const draws = [], lights = [];
      renderer._draw = (mesh, matrix) => draws.push({ mesh, matrix: [...matrix] });
      renderer._bill = (_, x, y, z, r, sprite, color) => lights.push({ r, color });
      Renderer3D.prototype._unit.call(renderer, e, {}, null, t, {}, 0, quality, null, shadow);
      return { draws, lights };
    };
    const a = frame(0), b = frame(1);
    assert.equal(a.draws.length, 2);
    assert.equal(a.draws[0].mesh.count / 3, near.includes(spec) ? 1488 : 394);
    assert.deepEqual(a.draws[0].matrix, b.draws[0].matrix);
    assert.equal(a.draws[1].mesh, b.draws[1].mesh);
    for (const index of [0, 13]) assert.notEqual(a.draws[1].matrix[index], b.draws[1].matrix[index]);
    assert.equal(a.lights.length, 2);
    assert.notEqual(a.lights[0].color[3], b.lights[0].color[3]);
    assert.notEqual(a.lights[1].r, b.lights[1].r);
    assert.equal(frame(1, 'low').lights.length, 1);
    const shadow = frame(1, 'high', true);
    assert.deepEqual(shadow.draws, b.draws);
    assert.equal(shadow.lights.length, 0);
    e.alive = false;
    assert.equal(frame(2).draws.length, 1);
  }
});
