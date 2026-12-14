import test from 'node:test';
import assert from 'node:assert/strict';
import { Geo, MAT, rng, VERTEX_STRIDE, addJungleWall } from '../dist/glkit.js';
import { addWall } from '../dist/models3d.js';
import { MAP } from '../dist/sim.js';

const H = 1.15;
const points = w => w.map(p => [p.x, p.y]);
const area = p => p.reduce((sum, a, i) => {
  const b = p[(i + 1) % p.length];
  return sum + a[0] * b[1] - b[0] * a[1];
}, 0);
const within = (x, z, p) => p.every((a, i) => {
  const b = p[(i + 1) % p.length], dx = b[0] - a[0], dz = b[1] - a[1];
  return Math.sign(area(p)) * (dx * (z - a[1]) - dz * (x - a[0])) / Math.hypot(dx, dz) >= -1e-4;
});

test('r177: jungle wall bases use 3.2m sampling while preserving legacy RNG draws and outgoing style', () => {
  const before = JSON.stringify(MAP.walls);
  const legacyRng = rng(20261122), newRng = rng(20261122);
  // Triangles per wall polygon at 3.2m sampling. The first wall's Geo.count
  // is 381 vertices (127 triangles), not 381 triangles; legacy was 741 vertices.
  const expectedWallTriangles = [
    127, 127, 127, 127,
    140, 140, 140, 140,
    145, 145, 145, 145,
    104, 104, 104, 104,
    104, 104, 104, 104,
    108, 108, 108, 108,
  ];
  assert.equal(expectedWallTriangles.length, MAP.walls.length);
  let total = 0, legacyTotal = 0;
  for (let i = 0; i < MAP.walls.length; i++) {
    const w = MAP.walls[i];
    const legacy = new Geo().mat(MAT.metal).ao(.7), layered = new Geo().mat(MAT.metal).ao(.7);
    addWall(legacy, points(w), H, legacyRng);
    assert.equal(addJungleWall(layered, points(w), H, newRng), true);
    assert.equal(layered.count / 3, expectedWallTriangles[i], `wall ${i} triangle count`);
    assert.ok(layered.count < legacy.count, `wall ${i} must use fewer vertices than the 1.5m legacy wall`);
    assert.deepEqual(layered.ms, legacy.ms);
    assert.deepEqual(layered.c, legacy.c);
    assert.equal(newRng(), legacyRng());
    total += layered.count / 3;
    legacyTotal += legacy.count / 3;
  }
  assert.equal(MAP.walls.length, 24);
  assert.equal(legacyTotal, 5336);
  assert.equal(total, 2912);
  assert.equal(JSON.stringify(MAP.walls), before);
});

test('r169: varied rock strata, sloped grass rim and decorations stay inside the original ground contour', () => {
  for (let n = 0; n < MAP.walls.length; n++) {
    const p = points(MAP.walls[n]), g = new Geo(), replay = new Geo();
    assert.ok(addJungleWall(g, p, H, rng(1000 + n)));
    assert.ok(addJungleWall(replay, p, H, rng(1000 + n)));
    const data = g.data();
    assert.deepEqual(data, replay.data());
    assert.ok(data.every(Number.isFinite));
    const ground = [], heights = new Set(), materials = new Set();
    let maxY = 0, slopes = 0;
    for (let i = 0; i < data.length; i += VERTEX_STRIDE) {
      const [x, y, z] = data.subarray(i, i + 3);
      assert.ok(within(x, z, p), `wall ${n} extends outside its polygon`);
      assert.ok(y >= 0 && y <= 1.55, `wall ${n} height ${y}`);
      maxY = Math.max(maxY, y);
      heights.add(y.toFixed(3)); materials.add(data[i + 10]);
      if (y === 0) ground.push([x, z]);
      if (Math.abs(data[i + 4]) > .1 && Math.abs(data[i + 4]) < .95) slopes++;
    }
    assert.ok(maxY > H + .05 && heights.size > 12 && slopes > 0);
    assert.ok(materials.has(MAT.rock) && materials.has(MAT.cloth));
    assert.ok(p.every(([x, z]) => ground.some(([gx, gz]) => Math.hypot(gx - x, gz - z) < 1e-4)));
    for (let i = 0; i < data.length; i += 3 * VERTEX_STRIDE) {
      const edge = k => [0, 1, 2].map(j => data[i + k * VERTEX_STRIDE + j] - data[i + j]);
      const [a, b, c] = edge(1), [d, e, f] = edge(2);
      const cross = [b * f - c * e, c * d - a * f, a * e - b * d];
      assert.ok(cross.reduce((sum, v, j) => sum + v * data[i + 3 + j], 0) > 1e-7, `wall ${n} degenerate or inverted normal`);
    }
  }
});

test('r169: concave or degenerate footprint declines replacement without consuming RNG or geometry', () => {
  const g = new Geo(), r = rng(12), expected = rng(12);
  for (const p of [[[0, 0], [4, 0], [2, 1], [4, 4], [0, 4]], [[0, 0], [1, 0], [2, 0]]]) {
    assert.equal(addJungleWall(g, p, H, r), false);
    assert.equal(g.count, 0);
    assert.equal(r(), expected());
  }
});
