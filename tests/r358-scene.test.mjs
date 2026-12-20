import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { softenLaneSteps } from '../dist/render3d.js';
import { VERTEX_STRIDE as stride } from '../dist/glkit.js';

test('r358 step contact tint is local to both ends; original geometry and non-RGB fields survive', () => {
  const source = new Float32Array(5 * stride);
  source.fill(.82);
  const ends = [-1.74, -.87, 0, .87, 1.74];
  ends.forEach((z, n) => { source[n * stride + 2] = z; });
  const snapshot = source.slice();
  const steps = softenLaneSteps(source);
  assert.deepEqual(source, snapshot);
  assert.equal(steps.length, source.length);
  for (let n = 0; n < ends.length; n++) {
    const i = n * stride;
    for (let j = 0; j < stride; j++) {
      if (j >= 6 && j <= 8) continue;
      if (j === 1) assert.equal(steps[i+j], Math.fround(source[i+j] * .45));
      else if (j === 2) assert.ok(Math.abs(steps[i+j] - ends[n]) < 1e-6);
      else assert.equal(steps[i+j], source[i+j]);
    }
  }
  const red = n => steps[n * stride + 6];
  assert.equal(red(0), red(4));
  assert.equal(red(1), red(3));
  assert.ok(red(0) < red(1) && red(1) < red(2));
  assert.equal(red(2), source[6]);
});

test('r358 existing two wall contact strokes feather outward without extra passes or darker seams', () => {
  const text = readFileSync(new URL('../dist/render3d.js', import.meta.url), 'utf8');
  const start = text.search(/function\s*\*?\s+maskCanvases\s*\(/);
  const end = text.indexOf('function shadeDisk(', start);
  assert.ok(start >= 0 && end > start, 'wall mask section exists');
  const wall = text.slice(start, end);
  const strokes = [...wall.matchAll(/b\.strokeStyle\s*=\s*'rgba\(0,0,0,([.\d]+)\)';\s*b\.lineWidth\s*=\s*([.\d]+)\s*\*\s*k/g)];
  assert.equal(strokes.length, 2);
  assert.equal((wall.match(/for \(const w of MAP\.walls\).*b\.stroke\(\)/g) || []).length, 2);
  const [[a, w], [b, v]] = strokes.map(m => [+m[1], +m[2]]);
  assert.ok(w > 2.9 && a < .1 && v < 1.65 && b > .19);
  const center = a + (1 - a) * b;
  assert.ok(Math.abs(center - .271) < 1 / 255);
  const integrated = w * a + v * (center - a);
  assert.ok(Math.abs(integrated / (.1 * 2.9 + .9 * .19 * 1.65) - 1) < .01);
});
