import test from 'node:test';
import assert from 'node:assert/strict';
import * as render from '../dist/render3d.js';
import { M } from '../dist/glkit.js';

function renderer() {
  return Object.assign(Object.create(render.Renderer3D.prototype), {
    vp: M.ident(), right: [1, 0, 0], up: [0, 1, 0], eye: [0, 10, 4],
    vfx: { decals: [], particles: [], shapes: [], ribbons: [],
      orbitShields: new Map(), critAuras: new Map(), spinAuras: new Map() },
  });
}
function frame(r, tier = 'high', effects = []) {
  const batch = () => ({ n: 0, max: 1000, data: new Float32Array(9000) });
  const ground = batch(), glow = batch(), xray = batch();
  r._effects({ effects, entities: [] }, 0, ground, glow, null, 'blue', xray, 1, tier);
  return { ground, glow, xray };
}
const decal = (overrides = {}) => ({
  kind: 'telegraph', hostile: true, x: 3, y: 2, radius: 4, life: 1, age: .5,
  color: '#ff8040', vis: .5, ...overrides,
});
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-5, `${actual} != ${expected}`);

test('hostile warning submits eight 22.5° single-quad dashes and eight sectors; ally stays continuous', () => {
  const r = renderer();
  r.vfx.decals = [decal()];
  let { ground, xray } = frame(r);
  assert.equal(ground.n, 16 * 6, 'exact hostile quad budget');
  assert.equal(xray.n, 0, 'warning priority does not enable X-ray');
  for (let i = 0; i < 8; i++) {
    const off = i * 54;
    for (const [vertex, a] of [[0, i * Math.PI / 4], [1, i * Math.PI / 4 + Math.PI / 8]]) {
      const o = off + vertex * 9;
      near(ground.data[o], 3 + 4 * 1.11 * Math.cos(a));
      near(ground.data[o + 2], 2 + 4 * 1.11 * Math.sin(a));
      near(ground.data[o + 8], .92 * .5);
    }
  }
  near(ground.data[8 * 54 + 9], 5); // original .5 fill radius
  near(ground.data[8 * 54 + 8], (.16 + .2 * .5) * .5);
  r.vfx.decals = [decal({ hostile: false })];
  ({ ground } = frame(r));
  assert.equal(ground.n, 25 * 6);
  near(ground.data[8], .78 * .5);
  near(ground.data[54 + 8], (.12 + .14 * .5) * .5);
});

test('warning keeps delay, fade and X-ray gates and does not mutate controller data', () => {
  const r = renderer();
  r.vfx.decals = [
    decal({ delay: .01, xray: true }),
    decal({ vis: 0, xray: true }),
    decal({ age: 1 }),
    decal({ mode: 'releasing', age: .7, xray: true }),
  ].map(Object.freeze);
  const { ground, xray } = frame(r, 'low');
  assert.equal(ground.n, 16 * 6, 'only released-but-visible warning is submitted');
  assert.equal(xray.n, ground.n, 'existing explicit X-ray flag mirrors the same quads');
  near(ground.data[8], .92 * .5);
  assert.equal(r.vfx.decals.length, 4);
});

test('decorative budget follows effective profile with asymmetric dwell', () => {
  const state = {};
  const effective = render.resolveRenderProfile({ quality: 'high', fpsTier: 'low' }).effectiveTier;
  assert.equal(render.stepVfxDecorationTier(state, 'high', 0), 'high');
  assert.equal(render.stepVfxDecorationTier(state, effective, .125), 'high');
  assert.equal(render.stepVfxDecorationTier(state, effective, 0), 'high');
  assert.equal(render.stepVfxDecorationTier(state, 'high', .01), 'high', 'transient sample cancelled');
  assert.equal(render.stepVfxDecorationTier(state, effective, .125), 'high');
  assert.equal(render.stepVfxDecorationTier(state, effective, .125), 'low');
  assert.equal(render.stepVfxDecorationTier(state, 'high', .25), 'low');
  assert.equal(render.stepVfxDecorationTier(state, 'high', .25), 'high');
});

test('low drops only secondary sparks, never replays a suppressed spark or culls a crossing ribbon', () => {
  const r = renderer();
  const ember = (tag, x = 0) => ({ kind: 'ember', tag, x, y: 0, z: 0,
    age: .10, life: .3, color: '#ff8040', size0: .24, size1: .06 });
  r.vfx.particles = [ember('fighter_s2_slash_spark'), ember('fighter_s2_end_spark', 2),
    ember('fighter_s2_end_spark', 1.12), ember('fighter_s2_end_spark'),
    { ...ember(undefined), kind: 'flash' }];
  r.vfx.ribbons = [{ kind: 'energy', x0: -2, x1: 2, z0: 0, z1: 0,
    width: .22, color: '#ffe0a0', age: .1, life: .4 }];
  assert.equal(frame(r).glow.n, 7 * 6);
  assert.equal(frame(r, 'medium').glow.n, 6 * 6, 'only wholly offscreen spark omitted');
  assert.equal(frame(r, 'low').glow.n, 5 * 6, 'only offscreen and optional slash sparks omitted');
  assert.equal(frame(r).glow.n, 6 * 6, 'previously shed slash spark cannot replay');
  r.vfx.particles.push(ember('fighter_s2_slash_spark'));
  assert.equal(frame(r).glow.n, 7 * 6, 'a fresh effect is eligible at high quality');
});
