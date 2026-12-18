import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { campTerrain, stoneTexture, stoneTextureJob, GROUND_FS } from '../dist/glkit.js';
import { MAP } from '../dist/sim.js';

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

test('map terrain: 2D renderer retains baked flagstone seams and seeded ground scatter', () => {
  assert.match(render, /random\(77123\)/);
  assert.match(render, /'#8f9276', \.07/);
});

test('map terrain: ground shader has ordered literal smoothstep edges', () => {
  assert.ok((ground.match(/smoothstep\(/g) || []).length >= 20);
  const literalEdges = [...ground.matchAll(/smoothstep\(\s*(\d*\.\d+),\s*(\d*\.\d+),/g)];
  assert.ok(literalEdges.length > 0, 'literal edge scan is not empty');
  for (const [, low, high] of literalEdges) {
    assert.ok(Number(low) < Number(high), `smoothstep edges must increase: ${low}, ${high}`);
  }
});

test('camp decals keep seeded stones outside the combat mark and neutral pools free of tracks', () => {
  for (const camp of MAP.camps) {
    const plan = campTerrain(camp);
    assert.deepEqual(plan, campTerrain(camp));
    assert.equal(plan.stones.length, Math.round(camp.radius * 5));
    for (const p of plan.stones) {
      const d = Math.hypot(p.x-camp.x, p.y-camp.y);
      assert.ok(d > camp.radius && d < camp.radius + .7);
      assert.ok(p.size >= .23 && p.size < .42);
    }
    if (camp.side === 'neutral') assert.deepEqual(plan.trail, []);
    else assert.deepEqual(plan.trail[0], {x:camp.x, y:camp.y});
  }
});

test('jungle trail centerlines stay out of wall polygons', () => {
  for (const camp of MAP.camps) {
    const {trail} = campTerrain(camp);
    for (let i=1; i<trail.length; i++) {
      const a=trail[i-1], b=trail[i];
      for (let step=0; step<=40; step++) {
        const x=a.x+(b.x-a.x)*step/40, y=a.y+(b.y-a.y)*step/40;
        for (const wall of MAP.walls) {
          let inside=false;
          wall.forEach((p,j) => {
            const q=wall[(j+1)%wall.length];
            if ((p.y>y)!==(q.y>y) && x<p.x+(q.x-p.x)*(y-p.y)/(q.y-p.y)) inside=!inside;
          });
          assert.ok(!inside, `camp ${camp.id} enters wall at ${x}, ${y}`);
        }
      }
    }
  }
});

test('flagstone coverage preserves chips, bevels and intact faces at both texture sizes', () => {
  for (const size of [256,512]) {
    const {data} = stoneTexture(size);
    const coverage = data.filter((_,i) => i%4===3);
    assert.equal(coverage.length,size*size);
    assert.ok(coverage.includes(0));
    assert.ok(coverage.some(a => a>0 && a<255));
    assert.ok(coverage.filter(a => a===255).length > size*size*.4);
  }
});

test('river foam uses the rendered half-width and stone steps exclude plazas', () => {
  const mask = fs.readFileSync(new URL('../dist/render3d.js',import.meta.url),'utf8');
  assert.match(mask,/MAP\.riverWidth \|\| 10\.6\) \* \.86 \* k/);
  assert.ok(GROUND_FS.includes(`float shore = ${(MAP.riverWidth*.86/2).toFixed(3)} - bankDist`));
  assert.match(ground,/float road = a\.r\*\(1\.-b\.g\)/);
  assert.match(ground,/lip\*\.16-riser\*\.32/);
});

test('an interrupted idle bake preserves the original flagstone pixels', async () => {
  const { createHash } = await import('node:crypto');
  for (const [size, hash] of [
    [256, '6d28be685b458556a4e46b6a025363895ad2bc78c15023f75e105d1439c18552'],
    [512, '1c6c99a7c66c9bcfe94b0ff1da2789b1c69dae7031bef751675585b2d262a1d6'],
  ]) {
    const job = stoneTextureJob(size);
    for (let i = 0; i < 7; i++) assert.equal(job.step(), false);
    const { data } = job.finish();
    assert.equal(createHash('sha256').update(data).digest('hex'), hash);
    assert.equal(job.step(), true);
  }
});
