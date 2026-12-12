import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const glkit = fs.readFileSync(new URL('../dist/glkit.js', import.meta.url), 'utf8');
const render = fs.readFileSync(new URL('../dist/render.js', import.meta.url), 'utf8');
const start = glkit.indexOf('export const GROUND_FS');
assert.ok(start >= 0, 'GROUND_FS declaration exists');
const end = glkit.indexOf('`;', start);
assert.ok(end > start, 'GROUND_FS template has a closing delimiter');
const ground = glkit.slice(start, end);

test('map terrain: river shader has flow-aligned highlights and three-layer foam', () => {
  assert.match(ground, /float foamEdge = 1\.-smoothstep\(edgeW\*\.45,edgeW,shore-\.18\)/);
  assert.match(ground, /uTime\*1\.795/);
  assert.match(ground, /float drift =/);
  assert.match(ground, /vec3\(\.949,1\.,\.984\)/);
  assert.match(ground, /vec2\(across\*\.16,along\*\.045-uTime\*\.035\)/);
});

test('map terrain: bush shader has an edge transition and leaf detail', () => {
  assert.match(ground, /float bushEdge = smoothstep\(0\.18, 0\.42, a\.b \+ wob\)/);
  assert.match(ground, /float leaf = texture\(uNoise, vW \/ 1\.7\)\.b/);
});

test('map terrain: land shader has gravel, seam contrast and speckles', () => {
  assert.match(ground, /float gravel =/);
  assert.match(ground, /float seam = 1\.0 - smoothstep\(0\.32, 0\.48/);
  assert.match(ground, /float speck =/);
});

test('map terrain: ground shader keeps the existing uniform contract', () => {
  assert.match(ground, /uniform sampler2D uMaskA, uMaskB, uNoise, uStone; uniform float uTime, uExtent; uniform int uDetail;/);
  assert.doesNotMatch(ground, /uniform[^;]*\buFoam\b/);
  assert.doesNotMatch(ground, /uniform[^;]*\buFlow\b/);
  assert.deepEqual(ground.match(/\buniform\s+[^;]+;/g), [
    'uniform sampler2D uMaskA, uMaskB, uNoise, uStone;',
    'uniform float uTime, uExtent;',
    'uniform int uDetail;',
    'uniform vec3 uEye;',
    'uniform float uCloudShadow;',
  ]);
});

test('map terrain: 2D renderer has matching foam, bush, seam and seeded details', () => {
  assert.match(render, /#eefbf2/);
  assert.match(render, /random\(4451\)/);
  assert.match(render, /random\(77123\)/);
  assert.match(render, /'#3d5c33',\.3/);
  assert.match(render, /edge>\.72\?'#3f6b34'/);
  assert.match(render, /'#8f9276', \.07/);
  assert.match(render, /this\.time\*1\.795/);
});

test('map terrain: ground shader has ordered literal smoothstep edges', () => {
  assert.ok((ground.match(/smoothstep\(/g) || []).length >= 20);
  const literalEdges = [...ground.matchAll(/smoothstep\(\s*(\d*\.\d+),\s*(\d*\.\d+),/g)];
  assert.ok(literalEdges.length > 0, 'literal edge scan is not empty');
  for (const [, low, high] of literalEdges) {
    assert.ok(Number(low) < Number(high), `smoothstep edges must increase: ${low}, ${high}`);
  }
});
