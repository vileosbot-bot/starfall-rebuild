import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { HEROES } from '../dist/sim.js';
import { M, SUN_DIR, computeShadowVP, MESH_FS, GROUND_FS, BLOOM_EXTRACT_FS, BLOOM_COMPOSITE_FS } from '../dist/glkit.js';
import { Renderer3D, resolveRenderProfile, MAP_TRIANGLE_BUDGET, webgl2Available } from '../dist/render3d.js';

// Exercise the real pass code and resource lifetimes with a recording WebGL2 context.
function renderer({ failLink = 0, failFbo = 0 } = {}) {
  let links = 0, checks = 0;
  const calls = [];
  const gl = new Proxy({
    drawingBufferWidth: 1280, drawingBufferHeight: 720, TEXTURE0: 100,
    getShaderParameter: () => true, getProgramParameter: () => ++links !== failLink,
    getUniformLocation: (_, name) => name,
    checkFramebufferStatus: () => ++checks === failFbo ? 0 : gl.FRAMEBUFFER_COMPLETE,
  }, {
    get(obj, key) {
      if (key in obj) return obj[key];
      if (key === key.toUpperCase()) return key;
      return (...args) => { calls.push([key, ...args]); return {}; };
    },
  });
  const r = Object.assign(Object.create(Renderer3D.prototype), {
    gl, chunks: [], lightVP: M.ident(), _antialias: false,
    log: name => calls.filter(c => c[0] === name).map(c => c.slice(1)),
  });
  r._initEffects();
  return r;
}

test('GAP-186/189 presets follow quality and FPS, including forced on/off', () => {
  assert.equal(HEROES.find(h => h.id === 'fighter').stats.speed, 6.3);
  assert.equal(MAP_TRIANGLE_BUDGET, 90000);
  for (const [fps, tier, size, intensity, levels] of [
    [60, 'high', 2048, .55, 5], [40, 'medium', 1024, .4, 4], [20, 'low', 0, 0, 0],
  ]) {
    for (const p of [resolveRenderProfile({ quality: tier }), resolveRenderProfile({ quality: 'high', fps })]) {
      assert.deepEqual([p.effectiveTier, p.shadowSize, p.shadow, p.blobFallback], [tier, size, !!size, !size]);
      assert.deepEqual([p.bloom, p.bloomThreshold, p.bloomIntensity, p.bloomLevels], [!!levels, 1.35, intensity, levels]);
    }
  }
  const on = resolveRenderProfile({ quality: 'low', shadows: true, bloom: true });
  assert.deepEqual([on.shadowSize, on.shadowType, on.bloomLevels], [1024, 'pcfsoft', 4]);
  const off = resolveRenderProfile({ quality: 'high', shadows: false, bloom: false });
  assert.deepEqual([off.blobFallback, off.shadowSize, off.bloomLevels], [true, 0, 0]);
});

test('GAP-186 fits the ground footprint and uploads bias and PCF mode to both receivers', () => {
  const vp = computeShadowVP(0, 0, 30, 1024);
  for (const [depth, expected] of [[1, -1], [130, 1]]) {
    const point = SUN_DIR.map(n => n * (80 - depth));
    assert.ok(Math.abs(M.project(vp, ...point)[2] - expected) < 1e-5);
  }
  assert.match(MESH_FS, /sampleShadowOcc\(vW \+ n \* uNormalBias\)/);
  assert.match(GROUND_FS, /sampleShadowOcc\(vec3\(vW.x, uNormalBias, vW.y\)\)/);
  for (const shader of [MESH_FS, GROUND_FS]) {
    assert.match(shader, /sc.z \+ uShadowBias/);
    assert.match(shader, /uShadowPcf == 2/);
  }
  const r = renderer();
  let prev = Infinity;
  for (const [quality, width, bias, normal, mode] of [['medium', 12, -.0005, .06, 2], ['high', 42, -.0006, .07, 1]]) {
    r.viewCorners = () => [-width, width].flatMap(x => [-9, 9].map(y => ({ x: x + 7, y })));
    const p = resolveRenderProfile({ quality });
    assert.ok(r._renderShadowPass({}, [], null, 0, quality, { wind: 1 }, p).ok);
    assert.equal(r._shadowTarget.size, p.shadowSize);
    assert.ok(r.lightVP[0] < prev);
    prev = r.lightVP[0];
    for (const { x, y } of r.viewCorners()) {
      const [u, v, z] = M.project(r.lightVP, x, 0, y);
      assert.ok(Math.abs(u) < .85 && Math.abs(v) < .85 && Math.abs(z) < 1);
    }
    r._bindShadowUniforms(new Proxy({}, { get: (_, name) => name }));
    assert.deepEqual(r.log('uniform1i').at(-1), ['uShadowPcf', mode]);
    assert.deepEqual(r.log('uniform1f').slice(-3), [
      ['uShadowBias', bias], ['uNormalBias', normal], ['uShadowRadius', p.shadowRadius],
    ]);
  }
  assert.equal(r._ensureShadowTarget(0), null);
  assert.equal(r.log('deleteTexture').length, 2);
});

test('GAP-189 resolves MSAA once, downsamples, blurs and composites all levels', () => {
  assert.match(BLOOM_EXTRACT_FS, /sceneLight\(vUV - h\)/);
  assert.match(BLOOM_EXTRACT_FS, /br - uThreshold/);
  assert.match(BLOOM_COMPOSITE_FS, /texture\(uBloom\[4\]/);
  for (const quality of ['medium', 'high']) {
    const r = renderer(), p = resolveRenderProfile({ quality });
    const make = n => r._ensurePostTarget(1280, 720, p.bloomScale, n);
    const post = make(p.bloomLevels);
    assert.equal(make(p.bloomLevels), post);
    assert.deepEqual(post.levels.map(({ a }) => [a.w, a.h]),
      [[320,180], [160,90], [80,45], [40,22], [20,11]].slice(0, p.bloomLevels));
    r._battlePassForFrame = quality === 'high';
    r._msaaTarget = { framebuffer: {}, width: 1280, height: 720 };
    const count = r._applyBloomPass(post, p);
    assert.equal(count, 2 + 2 * p.bloomLevels);
    assert.equal(r.log('drawArrays').length, count);
    assert.equal(r.log('blitFramebuffer').length, quality === 'high' ? 1 : 0);
    assert.deepEqual(r.log('uniform1f'), [['uThreshold', 1.35], ['uIntensity', p.bloomIntensity]]);
    assert.deepEqual(r.log('uniform1i').at(-1), ['uLevels', p.bloomLevels]);
    assert.deepEqual(r.log('bindFramebuffer').at(-1), ['FRAMEBUFFER', null]);
    assert.deepEqual(r.log('viewport').at(-1), [0, 0, 1280, 720]);
    assert.notEqual(make(9 - p.bloomLevels), post);
    assert.equal(make(0), null);
    assert.equal(r.log('deleteTexture').length, 20);
  }
});

test('GAP-186/189 app selects the existing Canvas2D unit shadows without WebGL2', () => {
  const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
  const factory = app.slice(app.indexOf('function makeRenderer()'), app.indexOf('async function startMatch'));
  const ctx = {
    query: new URLSearchParams(), webgl2Available, canvas: {}, overlayCanvas: {}, settings: {},
    battle: { dataset: {} }, Renderer: class CanvasFallback {},
  };
  assert.ok(runInNewContext(factory + 'makeRenderer()', ctx) instanceof ctx.Renderer);
  assert.equal(ctx.battle.dataset.renderer, 'canvas2d');
  assert.equal(ctx.overlayCanvas.hidden, true);
});

test('GAP-186/189 optional link failure or partial FBO never require post draws', t => {
  t.mock.method(console, 'warn', () => {});
  for (const failLink of [1, 2, 3, 4]) {
    const r = renderer({ failLink });
    assert.equal(r.log('deleteProgram').length, failLink);
    assert.equal(r._ensureShadowTarget(2048), null);
    assert.equal(r._ensurePostTarget(1280, 720, .25, 5), null);
    assert.equal(r.log('createFramebuffer').length, 0);
  }
  const missing = renderer();
  missing.gl.createFramebuffer = () => null;
  assert.equal(missing._ensureShadowTarget(2048), null);
  assert.equal(missing.log('drawBuffers').length, 0, 'never disable drawing on the default buffer');
  const r = renderer({ failFbo: 4 });
  for (let i = 0; i < 3; i++) assert.equal(r._ensurePostTarget(1280, 720, .25, 5), null);
  assert.equal(r.log('createFramebuffer').length, 5);
  assert.equal(r.log('deleteFramebuffer').length, 5);
  assert.equal(r.log('deleteTexture').length, 5);
  assert.equal(r.log('deleteRenderbuffer').length, 1);
  assert.ok(r._ensurePostTarget(640, 360, .25, 4));
  const s = renderer({ failFbo: 1 });
  assert.equal(s._ensureShadowTarget(2048), null);
  assert.equal(s._ensureShadowTarget(2048), null);
  assert.ok(s._ensureShadowTarget(1024));
  assert.equal(s.log('createFramebuffer').length, 2);
});
