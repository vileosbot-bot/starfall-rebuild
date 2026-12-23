import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ATTACH_POINTS, ATTACH_FALLBACK, attachFallback, resolveAttachPoint, VfxController, PREWARM_FRAMES, PREWARM_STEPS, prewarmPlan } from '../dist/vfx.js';

const render = readFileSync(new URL('../dist/render3d.js', import.meta.url), 'utf8');
const vfx = readFileSync(new URL('../dist/vfx.js', import.meta.url), 'utf8');
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-9);

test('six semantic anchors have finite local offsets and geometric defaults', () => {
  const names = ['chest', 'handL', 'handR', 'head', 'muzzle', 'weapon'];
  assert.deepEqual(Object.keys(ATTACH_POINTS).sort(), names);
  assert.deepEqual(Object.keys(ATTACH_FALLBACK).sort(), names);
  assert.equal(ATTACH_POINTS.chest.joint, 'torso');
  assert.deepEqual(ATTACH_POINTS.head.offset, [0, .25, 0]);
  assert.deepEqual(ATTACH_POINTS.muzzle.offset, [0, 0, .9]);
  for (const { joint, offset } of Object.values(ATTACH_POINTS)) {
    assert.equal(typeof joint, 'string');
    assert.ok(Array.isArray(offset) && offset.length === 3 && offset.every(Number.isFinite));
  }
});

test('fallback rotates ground offsets and scales height independently', () => {
  const unit = { x: 10, y: 20, facing: 0, radius: .6, height: 2.8 };
  for (const [name, x, y, z] of [
    ['muzzle', 11.38, 1.4, 20], ['head', 10, 2.576, 20],
    ['handL', 10.3, 1.4, 19.65], ['unknown', 10, 1.54, 20],
  ]) {
    const pt = attachFallback(unit, name);
    near(pt.x, x); near(pt.y, y); near(pt.z, z);
  }
  const hand = attachFallback({ ...unit, facing: Math.PI / 2 }, 'handR');
  near(hand.x, 9.65); near(hand.z, 20.3);
  const pt = attachFallback({ x: NaN, y: undefined, facing: NaN, radius: 0, height: -1 }, 'muzzle');
  near(pt.x, 1.38); near(pt.y, 1.4); near(pt.z, 0);
});

test('only a known anchor with a complete finite triple overrides fallback', () => {
  const unit = { x: 10, y: 20, facing: 0 };
  assert.deepEqual(resolveAttachPoint({ muzzle: [1, 2, 3] }, unit, 'muzzle'),
    { x: 1, y: 2, z: 3, source: 'attach' });
  for (const record of [null, {}, { muzzle: [1, NaN, 3] }, { muzzle: [1, 2] }, { muzzle: [1, , 3] }]) {
    assert.deepEqual(resolveAttachPoint(record, unit, 'muzzle'), { ...attachFallback(unit, 'muzzle'), source: 'fallback' });
  }
  assert.deepEqual(resolveAttachPoint({ constructor: [1, 2, 3] }, unit, 'constructor'),
    { ...attachFallback(unit, 'chest'), source: 'fallback' });
});

test('controller counts hits and misses and keeps its resolver across reset', () => {
  const c = new VfxController();
  const fx = { unitId: 7, x: 0, y: 0, facing: 0 };
  assert.equal(c.attachPoint(fx, 'chest').source, 'fallback');
  assert.equal(c.stats.attachFallbacks, 1);
  c.attachResolver = id => id === 7 ? { chest: [5, 6, 7] } : null;
  c.reset({});
  assert.deepEqual(c.attachPoint(fx, 'chest'), { x: 5, y: 6, z: 7, source: 'attach' });
  assert.equal(c.stats.attachHits, 1);
  assert.equal(c.attachPoint({ x: 0, y: 0 }, 'chest').source, 'fallback');
});

test('renderer owns pose records and the two S1 flashes consume them', () => {
  assert.ok(render.includes('this.vfx.attachResolver = id => this.attachPoints.get(id) || null;'));
  assert.ok(render.includes('attachId: !xray && isHero && e.alive ? e.id : null,'));
  assert.ok(render.replace(/\s+/g, ' ').includes([
    'const piv = P[joint], o = spec.offset;',
    'const m = W[joint], x = piv[0] + o[0], y = piv[1] + o[1], z = piv[2] + o[2];',
    'record[name] = [',
    'm[0] * x + m[4] * y + m[8] * z + m[12],',
    'm[1] * x + m[5] * y + m[9] * z + m[13],',
    'm[2] * x + m[6] * y + m[10] * z + m[14],',
    '];',
  ].join(' ')), 'attachment record must store the inline XYZ projection of pivot + offset');
  assert.ok(render.includes('this.attachPoints.clear();'));
  for (const name of ['muzzle', 'weapon']) {
    assert.ok(vfx.includes(`this.attachPoint(fx, '${name}',`));
    assert.ok(vfx.includes(`kind: 'flash', x: ${name}.x, y: ${name}.y, z: ${name}.z`));
  }
});

test('prewarm covers two frames with both mesh modes', () => {
  assert.equal(PREWARM_FRAMES, 2);
  assert.deepEqual(PREWARM_STEPS, ['ground', 'mesh', 'meshFlat', 'hero', 'fx']);
});

test('prewarm skips lost or completed contexts and copies its steps', () => {
  const plan = prewarmPlan();
  assert.deepEqual(plan, { frames: 2, steps: ['ground', 'mesh', 'meshFlat', 'hero', 'fx'] });
  assert.equal(prewarmPlan({ lost: true }), null);
  assert.equal(prewarmPlan({ done: true }), null);
  assert.notEqual(plan.steps, PREWARM_STEPS);
  plan.steps.pop();
  assert.deepEqual(prewarmPlan().steps, PREWARM_STEPS);
});

test('renderer warms after resize and context restoration, then restores draw state', () => {
  const resize = render.indexOf('this.resize(canvas.clientWidth || 1280, canvas.clientHeight || 720, this.displayTier.dpr);');
  const warm = render.indexOf('this.prewarm();', resize);
  assert.ok(resize >= 0 && warm > resize && warm < render.indexOf('  _init() {', resize));
  const restore = render.slice(render.indexOf("canvas.addEventListener('webglcontextrestored'"), resize);
  assert.match(restore, /this\._msaaTarget = null;\s*this\.lost = false;\s*this\._syncMsaaTarget\(\);\s*this\._prewarmed = false;\s*this\.prewarm\(\);/);
  const start = render.indexOf('  prewarm() {');
  assert.ok(start >= 0);
  const body = render.slice(start, render.indexOf('  _fxBuffer(quads)', start));
  let pos = -1;
  for (const line of [
    'const plan = prewarmPlan({ lost: !!this.lost, done: !!this._prewarmed });',
    'for (let frame = 0; frame < plan.frames; frame++)',
    'this._beginBattlePass();', 'this._drawGround(0);', 'this._useMesh(0)', 'this._useMesh(1)',
    'M.translate(0, -100, 0)',
    'this._bill(this.fx.glow, 0, -100, 0, 1, BLOB, [1, 1, 1, 1]);',
    'this._flush(this.fx.glow, true);', 'finally {',
    'gl.disable(gl.BLEND); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);',
    'gl.bindVertexArray(null); gl.activeTexture(gl.TEXTURE0);',
    'gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);', 'this._prewarmed = true;',
  ]) {
    pos = body.indexOf(line, pos + 1);
    assert.ok(pos >= 0, line);
  }
});

test('culling and resolver ownership stay local to Renderer3D', () => {
  assert.ok(!render.includes('frustumCulled'));
  assert.ok(!vfx.includes('attachResolver = id'));
});
